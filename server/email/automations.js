import { formationHref, isPartnerFormation } from '../../client/src/lib/adminSelections.js'
import { normalizeExternalHttpUrl, withZeliaUtm } from '../../client/src/lib/outboundUrl.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function automationTrigger(automation) {
  return automation?.trigger_type || automation?.triggerType || ({
    welcome: 'user_registered',
    selection_recap: 'selection_confirmed',
    school_lead_invite: 'school_selection'
  })[automation?.id] || 'manual'
}

export function templateCompatible(trigger, renderer) {
  if (renderer === 'simple') return true
  return (
    (trigger === 'user_registered' && renderer === 'welcome')
    || (trigger === 'selection_confirmed' && renderer === 'selection_recap')
    || (trigger === 'school_selection' && renderer === 'school_lead_invite')
  )
}

export function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase()
  return EMAIL_RE.test(email) && email.length <= 254 ? email : ''
}

export function parseSelection(value) {
  let parsed = value
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed)
    } catch {
      return []
    }
  }
  const candidates = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.candidates)
      ? parsed.candidates
      : Array.isArray(parsed?.selection)
        ? parsed.selection
        : []
  return candidates.filter((candidate) => candidate && typeof candidate === 'object' && !Array.isArray(candidate))
}

export function activeSelection(value) {
  return parseSelection(value).filter((candidate) => (
    candidate.type === 'formation'
    && candidate.requestMoreInformation === true
  ))
}

export function candidateReference(candidate) {
  const rawId = String(candidate?.rawId || '').trim()
  if (rawId) return rawId
  return String(candidate?.id || '')
    .trim()
    .replace(/^(?:formation|partner)-/, '')
    .split(':')
    .at(-1) || ''
}

export function selectionSignature(value) {
  return activeSelection(value).map((candidate) => {
    const source = String(candidate.sourceTable || (isPartnerFormation(candidate) ? 'ecoles_partenaires' : 'formation_france'))
    return `${source}:${candidateReference(candidate)}`
  }).filter((key) => !key.endsWith(':')).sort().join('|')
}

export function candidateTitle(candidate) {
  return String(
    candidate?.title
    || candidate?.detail?.title
    || candidate?.raw?.nmc
    || candidate?.raw?.formation_name
    || (Array.isArray(candidate?.raw?.nm) ? candidate.raw.nm[0] : candidate?.raw?.nm)
    || 'Formation Zélia'
  ).trim()
}

export function candidateSchool(candidate) {
  return String(
    candidate?.schoolName
    || candidate?.subtitle
    || candidate?.detail?.subtitle
    || candidate?.raw?.etab_nom
    || candidate?.raw?.school_name
    || ''
  ).trim()
}

export function candidateCity(candidate) {
  return String(candidate?.city || candidate?.raw?.commune || candidate?.raw?.city || '').trim()
}

export function candidateTargetUrl(candidate, clientUrl) {
  const external = normalizeExternalHttpUrl(formationHref(candidate))
  if (external) return withZeliaUtm(external)
  const reference = candidateReference(candidate)
  const origin = String(clientUrl || process.env.CLIENT_URL || 'https://zelia.io').replace(/\/+$/, '')
  if (!reference) return `${origin}/app/results`
  if (candidate?.sourceTable === 'ecoles_partenaires' || isPartnerFormation(candidate)) {
    return `${origin}/app/ecoles-partenaires/${encodeURIComponent(reference)}`
  }
  return `${origin}/formations/${encodeURIComponent(reference)}`
}

export function selectedFormationItems(value, clientUrl) {
  return activeSelection(value).map((candidate, index) => ({
    id: `${candidateReference(candidate) || index}`,
    sourceTable: String(candidate.sourceTable || ''),
    title: candidateTitle(candidate),
    schoolName: candidateSchool(candidate),
    city: candidateCity(candidate),
    targetUrl: candidateTargetUrl(candidate, clientUrl)
  }))
}

export function partnerRecommendations(ranked, selected, limit = 2, clientUrl = process.env.CLIENT_URL) {
  const retainedPartnerIds = new Set(
    activeSelection(selected)
      .filter((candidate) => isPartnerFormation(candidate))
      .map(candidateReference)
      .filter(Boolean)
  )
  const schools = new Set(
    activeSelection(selected)
      .filter((candidate) => isPartnerFormation(candidate))
      .map(candidateSchool)
      .filter(Boolean)
      .map((school) => school.trim().toLocaleLowerCase('fr'))
  )
  const recommendations = []
  for (const partner of ranked || []) {
    const id = String(partner?.id || '').trim()
    if (!id || retainedPartnerIds.has(id)) continue
    const school = String(partner?.school_name || '').trim().toLocaleLowerCase('fr')
    if (!school || schools.has(school)) continue
    const normalizedUrl = normalizeExternalHttpUrl(partner?.link || '')
    recommendations.push({
      id,
      title: String(partner?.formation_name || partner?.title || 'Formation partenaire').trim(),
      schoolName: String(partner?.school_name || '').trim(),
      city: String(partner?.city || '').trim(),
      targetUrl: normalizedUrl
        ? withZeliaUtm(normalizedUrl)
        : new URL(`/app/ecoles-partenaires/${encodeURIComponent(id)}`, clientUrl || 'https://zelia.io').href
    })
    schools.add(school)
    if (recommendations.length >= limit) break
  }
  return recommendations
}

export function nationalSchoolTargets(selection, rows, linkedReferences = new Set()) {
  const candidates = activeSelection(selection)
    .filter((candidate) => candidate.sourceTable === 'formation_france')
  const candidatesByReference = new Map(candidates.map((candidate) => [candidateReference(candidate), candidate]))
  const targets = new Map()
  const skipped = []
  const seenLinked = new Set(linkedReferences)
  const foundReferences = new Set()

  for (const row of rows || []) {
    const reference = String(row.id)
    const candidate = candidatesByReference.get(reference)
    if (!candidate) continue
    foundReferences.add(reference)
    const schoolName = String(row.etab_nom || candidateSchool(candidate) || 'Établissement').trim()
    const title = String(
      row.nmc
      || (Array.isArray(row.nm) ? row.nm[0] : row.nm)
      || (Array.isArray(row.fl) ? row.fl[0] : row.fl)
      || candidateTitle(candidate)
    ).trim()
    if (seenLinked.has(reference)) {
      skipped.push({
        recipientKey: `linked:${reference}`,
        recipientName: schoolName,
        status: 'skipped',
        code: 'SCHOOL_ALREADY_LINKED',
        message: 'L’établissement dispose déjà d’un espace lié ; la notification portail est utilisée.'
      })
      continue
    }
    const email = normalizeEmail(row.email)
    if (!email) {
      skipped.push({
        recipientKey: `missing:${schoolName.toLocaleLowerCase('fr')}:${reference}`,
        recipientName: schoolName,
        status: 'skipped',
        code: 'SCHOOL_EMAIL_MISSING',
        message: 'Aucun email établissement valide dans formation_france.'
      })
      continue
    }
    if (!targets.has(email)) {
      targets.set(email, {
        recipientEmail: email,
        recipientKey: email,
        recipientName: schoolName,
        schoolNames: new Set(),
        formations: []
      })
    }
    const target = targets.get(email)
    target.schoolNames.add(schoolName)
    target.formations.push({
      reference,
      title,
      city: String(row.commune || candidateCity(candidate) || '').trim()
    })
  }

  for (const candidate of candidates) {
    const reference = candidateReference(candidate)
    if (!reference || foundReferences.has(reference)) continue
    const schoolName = candidateSchool(candidate) || 'Établissement indisponible'
    skipped.push({
      recipientKey: `missing-formation:${reference}`,
      recipientName: schoolName,
      status: 'skipped',
      code: 'SCHOOL_FORMATION_NOT_FOUND',
      message: 'La formation sélectionnée n’est plus présente dans formation_france.'
    })
  }

  const valid = [...targets.values()].map((target) => ({
    recipientEmail: target.recipientEmail,
    recipientKey: target.recipientKey,
    recipientName: [...target.schoolNames].join(' / '),
    formations: [...new Map(target.formations.map((item) => [item.reference, item])).values()]
  }))
  return { valid, skipped }
}
