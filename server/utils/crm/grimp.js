import crypto from 'node:crypto'

const API_BASE_URL = 'https://api.grimp.io/partner/education/v1'
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i

function providerError(message, status = 400, code = 'GRIMP_REQUEST_FAILED', retryable = false, retryAfter = null) {
  return Object.assign(new Error(message), { status, code, retryable, retryAfter })
}

function text(value, fallback = '', maxLength = Infinity) {
  const normalized = String(value ?? '').trim()
  if (!normalized) return fallback
  return normalized.slice(0, maxLength)
}

function permissionGranted(permissions, resource) {
  if (Array.isArray(permissions)) {
    return permissions.some((item) => item === `${resource}:write`
      || (item?.resource === resource && (item.write === true || item.access === 'write' || item.access === 'read_write'
        || item.actions?.includes?.('write')))
      || (item?.name === resource && (item.write === true || item.access?.includes?.('write') || item.actions?.includes?.('write'))))
  }
  if (!permissions || typeof permissions !== 'object') return false
  const writeName = `${resource}:write`
  if (permissions[writeName] === true) return true
  if (Array.isArray(permissions[writeName])) return permissions[writeName].includes('write')
  const value = permissions[resource]
  if (value === true || value === 'write') return true
  if (Array.isArray(value)) return value.includes('write')
  if (value && typeof value === 'object') {
    if (value.write === true || value.canWrite === true || value.permission === 'write') return true
    if (Array.isArray(value.scopes) && value.scopes.includes(writeName)) return true
  }
  if (Array.isArray(permissions.scopes)) return permissions.scopes.includes(writeName)
  if (Array.isArray(permissions.items)) {
    return permissions.items.some((item) => item === writeName
      || (item?.resource === resource && (item.write === true || item.access === 'write')))
  }
  return false
}

function responseError(response, body) {
  const status = response.status
  if (status === 401) return providerError('Le jeton Grimp est invalide ou expiré. Créez un nouveau jeton dans Grimp.', 401, 'GRIMP_UNAUTHORIZED')
  if (status === 403) return providerError('Le jeton Grimp n’autorise pas cette action. Accordez le scope leads:write et les campus voulus.', 403, 'GRIMP_FORBIDDEN')
  if (status === 404) return providerError('La ressource Grimp indiquée est introuvable ou hors du périmètre du jeton.', 404, 'GRIMP_NOT_FOUND')
  if (status === 409) return providerError('Grimp a détecté un conflit d’identifiant. Aucun second lead n’est créé sans rapprochement.', 409, 'GRIMP_CONFLICT')
  if (status === 422) return providerError('Grimp refuse la formation de ce lead. Vérifiez les champs et les références de Grimp.', 422, 'GRIMP_INVALID_DATA')
  if (status === 429) {
    const retryAfter = Number(response.headers.get('retry-after'))
    return providerError('Grimp limite temporairement les appels. Une nouvelle tentative est programmée.', 429, 'GRIMP_RATE_LIMITED', true,
      Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 3600) : 1)
  }
  if (status >= 500) return providerError('Grimp est temporairement indisponible. Une nouvelle tentative est programmée.', status, 'GRIMP_UNAVAILABLE', true, 5)
  const code = text(body?.code || body?.error, '', 80)
  return providerError(`Grimp refuse cette configuration${code ? ` (${code})` : ''}. Vérifiez les valeurs et les campus autorisés.`, status, 'GRIMP_BAD_REQUEST')
}

async function grimpRequest(token, path, { method = 'GET', body, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  if (typeof fetchImpl !== 'function') throw providerError('Service HTTP indisponible.', 503, 'GRIMP_HTTP_UNAVAILABLE', true)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response
  try {
    response = await fetchImpl(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw providerError('Grimp ne répond pas dans le délai prévu. Une nouvelle tentative est programmée.', 504, 'GRIMP_TIMEOUT', true, 10)
    throw providerError('Connexion à Grimp impossible. Une nouvelle tentative est programmée.', 503, 'GRIMP_NETWORK_ERROR', true, 5)
  } finally {
    clearTimeout(timer)
  }
  const raw = await response.text()
  let parsed = null
  if (raw) {
    try { parsed = JSON.parse(raw) } catch { parsed = null }
  }
  if (!response.ok) throw responseError(response, parsed)
  return parsed
}

export function validateGrimpToken(token) {
  const value = text(token, '', 1000)
  if (value.length < 12) throw providerError('Saisissez un jeton API Grimp valide.', 400, 'GRIMP_TOKEN_REQUIRED')
  return value
}

export function validateGrimpConfig(input = {}) {
  const config = {
    source: text(input.source, 'Zélia', 100),
    form: text(input.form, 'Demande d’informations Zélia', 255),
    locale: text(input.locale, 'fr-FR', 20),
    notify: input.notify !== false,
    campusId: text(input.campusId, '', 64),
    programId: text(input.programId, '', 64),
    yearId: text(input.yearId, '', 64)
  }
  for (const key of ['campusId', 'programId', 'yearId']) {
    if (config[key] && !UUID.test(config[key])) throw providerError(`L’identifiant Grimp ${key} n’est pas valide.`, 400, 'GRIMP_CONFIG_INVALID')
  }
  return config
}

export async function inspectGrimpConnection(token, options = {}) {
  const safeToken = validateGrimpToken(token)
  const whoami = await grimpRequest(safeToken, '/whoami', options)
  if (!whoami || typeof whoami !== 'object') throw providerError('Réponse Grimp inattendue.', 502, 'GRIMP_INVALID_RESPONSE')
  if (!permissionGranted(whoami.permissions, 'leads')) {
    throw providerError('Le jeton Grimp n’accorde pas leads:write. Créez un jeton avec ce seul droit d’écriture et les campus voulus.', 403, 'GRIMP_PERMISSION_MISSING')
  }
  const campuses = (Array.isArray(whoami.campuses) ? whoami.campuses : []).map((campus) => ({
    id: text(campus?.id),
    name: text(campus?.name),
    reference: text(campus?.reference)
  })).filter((campus) => campus.id)
  const programs = (Array.isArray(whoami.programs) ? whoami.programs : []).map((program) => ({
    id: text(program?.id),
    name: text(program?.name),
    reference: text(program?.reference),
    campusId: text(program?.campusId)
  })).filter((program) => program.id)
  return {
    accountId: text(whoami.school?.id || whoami.id),
    accountLabel: text(whoami.school?.name || whoami.school?.legalName || whoami.name || whoami.email, 'Compte Grimp'),
    ownerEmail: text(whoami.email),
    role: text(whoami.role),
    campuses,
    programs
  }
}

export function assertGrimpConfigScope(config, inspection) {
  if (config.campusId && !inspection.campuses.some((campus) => campus.id === config.campusId)) {
    throw providerError('Le campus sélectionné n’est pas visible par ce jeton Grimp.', 400, 'GRIMP_CAMPUS_OUT_OF_SCOPE')
  }
  if (config.programId && !inspection.programs.some((program) => program.id === config.programId)) {
    throw providerError('La formation sélectionnée n’est pas visible par ce jeton Grimp.', 400, 'GRIMP_PROGRAM_OUT_OF_SCOPE')
  }
  if (config.programId && config.campusId) {
    const program = inspection.programs.find((item) => item.id === config.programId)
    if (program?.campusId && program.campusId !== config.campusId) {
      throw providerError('La formation sélectionnée n’appartient pas au campus choisi.', 400, 'GRIMP_PROGRAM_CAMPUS_MISMATCH')
    }
  }
}

export function buildGrimpLead({ companyId, lead, deliveryMode = 'live', config: rawConfig = {} }) {
  const config = validateGrimpConfig(rawConfig)
  const firstName = text(lead?.prenom, '', 100)
  const lastName = text(lead?.nom, '', 100)
  if (!firstName || !lastName) throw providerError('Le prénom et le nom du lead doivent être renseignés avant l’envoi à Grimp.', 422, 'GRIMP_REQUIRED_NAME')
  const email = text(lead?.email, '', 254)
  const phone = text(lead?.telephone, '', 50)
  if (!email && !phone) throw providerError('Ce lead ne contient ni e-mail ni téléphone exploitable pour Grimp.', 422, 'GRIMP_REQUIRED_CONTACT')
  const leadKey = text(lead?.leadKey, '', 160)
  if (!leadKey) throw providerError('Identifiant Zélia du lead manquant.', 422, 'GRIMP_LEAD_KEY_REQUIRED')
  const externalId = `zelia:${crypto.createHash('sha256').update(`grimp:${companyId}:${leadKey}`).digest('base64url').slice(0, 32)}`
  const actions = (Array.isArray(lead?.actions) ? lead.actions : []).map((action) => ({
    source: text(action?.source, '', 32),
    reference: text(action?.reference, '', 80),
    title: text(action?.title, '', 255),
    campus: text(action?.campus, '', 160)
  })).filter((action) => action.source && action.reference)
  const payload = {
    firstName,
    lastName,
    source: config.source,
    form: config.form,
    locale: config.locale,
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(config.campusId ? { campus: config.campusId } : {}),
    ...(config.programId ? { programId: config.programId } : {}),
    ...(config.yearId ? { yearId: config.yearId } : {}),
    notify: deliveryMode === 'backfill' ? false : config.notify,
    data: {
      integration: 'Zelia',
      leadKey,
      origin: text(lead?.origin, '', 32),
      source: text(lead?.source, '', 32),
      formations: actions
    },
    tracking: {
      externalId,
      channel: 'Zélia',
      occurredAt: lead?.inscrit_le || new Date().toISOString(),
      utmSource: 'zelia',
      utmMedium: 'referral'
    }
  }
  return { payload, externalId }
}

export async function sendGrimpLead({ token, payload, ...options }) {
  const result = await grimpRequest(validateGrimpToken(token), '/leads', {
    ...options,
    method: 'POST',
    body: payload
  })
  if (!result?.id && !result?.leadId) throw providerError('Grimp n’a pas renvoyé d’identifiant de lead exploitable.', 502, 'GRIMP_INVALID_RESPONSE')
  return {
    id: result.id || result.leadId,
    status: text(result.tracking?.status, 'created')
  }
}

export const grimpProvider = Object.freeze({
  id: 'grimp',
  label: 'Grimp',
  baseUrl: API_BASE_URL
})
