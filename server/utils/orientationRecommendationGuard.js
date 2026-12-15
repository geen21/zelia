import { formationDegree } from '../../client/src/lib/orientationEvidence.js'
import { studyTerms } from '../../client/src/lib/formationRelevance.js'

export const MIN_ORIENTATION_PROPOSALS = 4
export const MIN_ORIENTATION_RECOMMENDATIONS = 3

export const JOB_TITLE_GUIDELINES = `Utilise uniquement des métiers bien établis et reconnus en France, avec leur intitulé usuel en français, compréhensible par un collégien.
Privilégie des noms courts et simples, sans jargon, anglicisme évitable, acronyme non expliqué ni accumulation de spécialités.
N'invente jamais de métier, de titre valorisant ou de rôle hybride pour coller au profil. Ne combine pas plusieurs métiers dans un même intitulé.
Si une spécialisation est trop complexe ou si tu n'es pas certain qu'un intitulé existe, choisis le métier courant correspondant. Garde les précisions techniques dans les compétences, pas dans le titre.
Avant de répondre, vérifie que chaque intitulé désigne un métier réel et identifiable, et pas une compétence, une mission ou un domaine d'études.`

export const JOB_SELECTION_GUIDELINES = `Choisis librement les métiers les plus pertinents à partir de l'ensemble des réponses et des préférences exprimées.
N'impose ni quota par environnement de travail, ni priorité ou exclusion sectorielle prédéfinie.
Le persona décrit des tendances générales, pas des domaines professionnels imposés. Évite les variantes d'un même métier.`

const FORMATION_PREFERENCE_PATTERNS = {
  bts: /^(?:bts|btsa|btsm)\b/i,
  but: /\bbut\b/i,
  licence: /^(?:double )?licence\b/i,
  bachelor: /\bbachelor\b/i,
  master: /^(?:diplome national de )?master\b|\bgrade (?:de )?master\b/i,
  doctorat: /^(?:diplome national de )?(?:doctorat(?! d exercice)|phd)\b/i,
  'ecole specialisee': /\b(e|é)cole\b/i,
  alternance: /\balternance\b|\bapprentissage\b/i,
  prepa: /\bpr[eé]pa\b|\bclasse pr[eé]paratoire\b/i,
  'cap ou bac pro': /\bcap\b|\bbac\s*pro(?:fessionnel)?\b/i
}

function normalizedText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeJob(job) {
  if (typeof job === 'string') return { title: job.trim(), skills: [] }
  if (!job || typeof job !== 'object') return null
  const title = String(job.title || job.name || job.label || '').trim()
  if (!title) return null
  return {
    ...job,
    title,
    skills: Array.isArray(job.skills) ? job.skills.filter(Boolean) : []
  }
}

function normalizeStudy(study) {
  if (typeof study === 'string') return { degree: study.trim(), type: '' }
  if (!study || typeof study !== 'object') return null
  const degree = String(study.degree || study.title || study.name || '').trim()
  if (!degree) return null
  return { ...study, degree, type: String(study.type || study.description || '').trim() }
}

function uniqueByTitle(items, getTitle) {
  const seen = new Set()
  return items.filter((item) => {
    const value = normalizedText(getTitle(item))
    if (!value || seen.has(value)) return false
    seen.add(value)
    return true
  })
}

function prioritizeStudiesByFormationPreferences(studies, formationPreferences) {
  const patterns = (Array.isArray(formationPreferences) ? formationPreferences : [])
    .map((preference) => FORMATION_PREFERENCE_PATTERNS[normalizedText(preference)])
    .filter(Boolean)

  if (!patterns.length) return studies

  const preferredStudies = patterns.flatMap((pattern) => studies.filter((study) => {
    const text = normalizedText(study?.degree)
    return pattern.test(text)
  }))

  return preferredStudies.length
    ? uniqueByTitle([...preferredStudies, ...studies], (study) => study.degree)
    : studies
}

function validReferences(ids, signals) {
  return Array.isArray(ids) && ids.length <= 3 && new Set(ids).size === ids.length
    && ids.every((id) => typeof id === 'string' && Object.hasOwn(signals, id))
}

export function readOrientationProposals(items, signals) {
  if (!Array.isArray(items)) return []
  const proposals = []
  for (const item of items) {
    if (!validReferences(item?.signalIds, signals) || !item.signalIds.length) continue
    const { title, skills } = item
    const degree = typeof item.degree === 'string' ? formationDegree(item.degree) : ''
    if (typeof title !== 'string' || !title.trim() || !studyTerms(degree).length) continue
    if (!Array.isArray(skills) || skills.length < 3 || skills.length > 4
      || !skills.every((skill) => typeof skill === 'string' && skill.trim())) continue
    proposals.push({
      id: `p${proposals.length + 1}`, title: title.trim(), degree,
      skills: skills.map((skill) => skill.trim()), signalIds: item.signalIds
    })
    if (proposals.length === 6) break
  }
  return proposals
}

export function reviewOrientationProposals(proposals, checks, { signals, support }, formationPreferences, previous = []) {
  if (!Array.isArray(checks) || checks.length !== proposals.length) return null
  // A new check for the same job supersedes its earlier verdict, even on rejection.
  const reviewedTitles = new Set(proposals.map(({ title }) => normalizedText(title)))
  const approved = previous.filter(({ job }) => !reviewedTitles.has(normalizedText(job.title)))
  for (const proposal of proposals) {
    const check = checks.find((item) => item?.id === proposal.id)
    if (typeof check?.fitsAnswers !== 'boolean' || typeof check.leadsToJob !== 'boolean'
      || !validReferences(check.signalIds, signals)) return null
    if (!check.fitsAnswers || !check.leadsToJob) continue
    // The reviewer never sees the proposed references. Only keep independently identified choices.
    const signalIds = Object.keys(signals).filter((id) => proposal.signalIds.includes(id) && check.signalIds.includes(id))
    const [signalId] = signalIds
    if (!signalId || typeof check.reason !== 'string' || !check.reason.trim()) continue
    const evidence = { signalId, signalLabel: signals[signalId], signalIds }
    approved.push({
      job: { title: proposal.title, skills: proposal.skills, training: proposal.degree, ...evidence },
      study: { degree: proposal.degree, type: check.reason.trim(), jobTitle: proposal.title, ...evidence },
      support: signalIds.reduce((sum, id) => sum + (support[id] || 0), 0)
    })
  }
  approved.sort((a, b) => Number(b.job.signalId === 'projet') - Number(a.job.signalId === 'projet')
    || b.job.signalIds.length - a.job.signalIds.length || b.support - a.support)
  const approvedPairs = uniqueByTitle(approved, ({ job }) => job.title).slice(0, 6)
  if (signals.projet && approvedPairs[0]?.job.signalId !== 'projet') {
    return { approvedPairs, jobRecommendations: [], studyRecommendations: [] }
  }
  const studies = uniqueByTitle(approvedPairs, ({ study }) => study.degree).map(({ study }) => study)
  return {
    approvedPairs,
    jobRecommendations: approvedPairs.map(({ job }) => job),
    studyRecommendations: prioritizeStudiesByFormationPreferences(studies, formationPreferences)
  }
}

export function enforceOrientationRecommendationQuality({ jobRecommendations, studyRecommendations, formationPreferences } = {}) {
  const jobs = (Array.isArray(jobRecommendations) ? jobRecommendations : []).map(normalizeJob).filter(Boolean)
  const studies = (Array.isArray(studyRecommendations) ? studyRecommendations : []).map(normalizeStudy).filter(Boolean)
  return {
    jobRecommendations: uniqueByTitle(jobs, (job) => job.title).slice(0, 6),
    studyRecommendations: prioritizeStudiesByFormationPreferences(uniqueByTitle(studies, (study) => study.degree), formationPreferences).slice(0, 6)
  }
}
