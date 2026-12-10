import crypto from 'node:crypto'
import { crmEncryptionKey, decryptCrmSecret, encryptCrmSecret } from './crmSecrets.js'
import {
  assertGrimpConfigScope,
  buildGrimpLead,
  grimpProvider,
  inspectGrimpConnection,
  sendGrimpLead,
  validateGrimpConfig,
  validateGrimpToken
} from './crm/grimp.js'
import { checked, dashboard, portalError } from './schoolDashboard.js'

const RECENT_DELIVERIES = 30

function crmOwner(school) {
  if (!school?.isOwner) throw portalError('La connexion CRM est réservée au propriétaire de l’établissement.', 403)
}

function connectionView(row) {
  if (!row) return null
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    accountLabel: row.account_label || '',
    externalAccountId: row.external_account_id || '',
    hasCredentials: Boolean(row.credential_ciphertext),
    config: {
      source: row.config?.source || '',
      form: row.config?.form || '',
      locale: row.config?.locale || 'fr-FR',
      notify: row.config?.notify !== false,
      campusId: row.config?.campusId || '',
      programId: row.config?.programId || '',
      yearId: row.config?.yearId || ''
    },
    catalog: {
      campuses: Array.isArray(row.config?.catalog?.campuses) ? row.config.catalog.campuses : [],
      programs: Array.isArray(row.config?.catalog?.programs) ? row.config.catalog.programs : []
    },
    lastVerifiedAt: row.last_verified_at,
    lastWriteTestAt: row.write_tested_at,
    activatedAt: row.activated_at,
    updatedAt: row.updated_at
  }
}

function deliveryView(row) {
  return {
    id: row.id,
    leadKey: row.lead_key,
    mode: row.mode,
    status: row.status,
    attempts: row.attempts,
    remoteId: row.remote_id || '',
    errorCode: row.last_error_code || '',
    errorMessage: row.last_error_message || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deliveredAt: row.delivered_at
  }
}

async function connectionFor(db, companyId) {
  return checked(db.from('school_crm_connections')
    .select('*')
    .eq('company_id', companyId)
    .eq('provider', grimpProvider.id)
    .maybeSingle())
}

function validDate(value, label) {
  const normalized = String(value || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized) || Number.isNaN(Date.parse(normalized))
    || new Date(normalized).toISOString().slice(0, 10) !== normalized) {
    throw portalError(`${label} invalide.`, 400)
  }
  return normalized
}

export function publicCrmProviders() {
  return [{
    id: grimpProvider.id,
    label: grimpProvider.label,
    available: true,
    setup: 'token',
    description: 'Envoyez vos leads révélés dans le module admissions de Grimp.',
    requiredScope: 'leads:write'
  }]
}

export async function readSchoolCrmState(db, school) {
  crmOwner(school)
  const connection = await connectionFor(db, school.id)
  if (!connection) return {
    providers: publicCrmProviders(),
    connection: null,
    summary: { queued: 0, delivered: 0, failed: 0, skipped: 0 },
    deliveries: []
  }
  const [summary, deliveries] = await Promise.all([
    checked(db.rpc('school_crm_summary', { p_company: school.id, p_connection: connection.id })),
    checked(db.from('school_crm_deliveries')
      .select('id,lead_key,mode,status,attempts,remote_id,last_error_code,last_error_message,created_at,updated_at,delivered_at')
      .eq('company_id', school.id)
      .eq('connection_id', connection.id)
      .order('created_at', { ascending: false })
      .limit(RECENT_DELIVERIES))
  ])
  return {
    providers: publicCrmProviders(),
    connection: connectionView(connection),
    summary: summary || { queued: 0, delivered: 0, failed: 0, skipped: 0 },
    deliveries: deliveries.map(deliveryView)
  }
}

export async function configureSchoolGrimp(db, school, input = {}, options = {}) {
  crmOwner(school)
  crmEncryptionKey(options.encryptionKey)
  const existing = await connectionFor(db, school.id)
  const suppliedToken = typeof input.token === 'string' ? input.token.trim() : ''
  const token = suppliedToken || (existing?.credential_ciphertext ? decryptCrmSecret(existing.credential_ciphertext, options.encryptionKey) : '')
  const safeToken = validateGrimpToken(token)
  const config = validateGrimpConfig(input.config)
  const inspection = await inspectGrimpConnection(safeToken, { fetchImpl: options.fetchImpl })
  assertGrimpConfigScope(config, inspection)
  const ciphertext = suppliedToken
    ? encryptCrmSecret(safeToken, options.encryptionKey)
    : existing.credential_ciphertext
  const rows = await checked(db.rpc('school_crm_save_connection', {
    p_company: school.id,
    p_provider: grimpProvider.id,
    p_ciphertext: ciphertext,
    p_external_account_id: inspection.accountId,
    p_account_label: inspection.accountLabel,
    p_config: {
      ...config,
      catalog: { campuses: inspection.campuses, programs: inspection.programs }
    }
  }))
  return {
    connection: connectionView(rows),
    account: inspection,
    requiresActivation: true
  }
}

export async function verifySchoolGrimp(db, school, options = {}) {
  crmOwner(school)
  const connection = await connectionFor(db, school.id)
  if (!connection?.credential_ciphertext) throw portalError('Aucune connexion Grimp enregistrée.', 404)
  const token = decryptCrmSecret(connection.credential_ciphertext, options.encryptionKey)
  const inspection = await inspectGrimpConnection(token, { fetchImpl: options.fetchImpl })
  assertGrimpConfigScope(validateGrimpConfig(connection.config), inspection)
  const now = new Date().toISOString()
  const rows = await checked(db.from('school_crm_connections')
    .update({
      external_account_id: inspection.accountId,
      account_label: inspection.accountLabel,
      last_verified_at: now,
      updated_at: now,
      status: connection.status === 'disconnected' ? 'ready' : connection.status,
      config: {
        ...validateGrimpConfig(connection.config),
        catalog: { campuses: inspection.campuses, programs: inspection.programs }
      }
    })
    .eq('id', connection.id)
    .select('*')
    .single())
  return { connection: connectionView(rows), account: inspection }
}

export async function activateSchoolGrimp(db, school, options = {}) {
  const verification = await verifySchoolGrimp(db, school, options)
  if (!verification.connection.lastWriteTestAt) {
    throw portalError('Envoyez d’abord un lead fictif à Grimp avec le bouton de test d’écriture.', 409)
  }
  const now = new Date().toISOString()
  const rows = await checked(db.from('school_crm_connections')
    .update({ status: 'active', activated_at: now, updated_at: now })
    .eq('id', verification.connection.id)
    .eq('company_id', school.id)
    .select('*')
    .single())
  return { connection: connectionView(rows), account: verification.account }
}

export async function testSchoolGrimpWrite(db, school, input = {}, options = {}) {
  crmOwner(school)
  if (input.confirmed !== true) throw portalError('Confirmez la création d’un lead fictif dans Grimp.', 400)
  const email = String(input.email || '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw portalError('Saisissez une adresse de test valide.', 400)
  }
  const connection = await connectionFor(db, school.id)
  if (!connection?.credential_ciphertext || connection.status === 'disconnected') {
    throw portalError('Enregistrez d’abord la connexion Grimp.', 404)
  }
  const token = decryptCrmSecret(connection.credential_ciphertext, options.encryptionKey)
  const inspection = await inspectGrimpConnection(token, { fetchImpl: options.fetchImpl })
  const config = validateGrimpConfig(connection.config)
  assertGrimpConfigScope(config, inspection)
  const now = new Date().toISOString()
  const { payload } = buildGrimpLead({
    companyId: school.id,
    lead: {
      leadKey: `test:${crypto.randomBytes(16).toString('hex')}`,
      prenom: 'Test',
      nom: 'Zélia à supprimer',
      email,
      origin: 'test',
      source: 'test',
      inscrit_le: now,
      actions: []
    },
    deliveryMode: 'backfill',
    config: { ...config, form: `${config.form} — TEST À SUPPRIMER`, notify: false }
  })
  const sent = await sendGrimpLead({ token, payload, fetchImpl: options.fetchImpl })
  const rows = await checked(db.from('school_crm_connections')
    .update({ write_tested_at: now, last_verified_at: now, updated_at: now })
    .eq('id', connection.id)
    .select('*')
    .single())
  return {
    connection: connectionView(rows),
    remoteId: sent.id,
    deleteHint: 'Supprimez ce lead de test dans Grimp après validation.'
  }
}

export async function pauseSchoolGrimp(db, school) {
  crmOwner(school)
  const connection = await connectionFor(db, school.id)
  if (!connection) throw portalError('Aucune connexion Grimp enregistrée.', 404)
  const rows = await checked(db.from('school_crm_connections')
    .update({ status: 'paused', updated_at: new Date().toISOString() })
    .eq('id', connection.id)
    .select('*')
    .single())
  return { connection: connectionView(rows) }
}

export async function disconnectSchoolGrimp(db, school) {
  crmOwner(school)
  const connection = await connectionFor(db, school.id)
  if (!connection) throw portalError('Aucune connexion Grimp enregistrée.', 404)
  const rows = await checked(db.rpc('school_crm_disconnect_connection', {
    p_company: school.id,
    p_connection: connection.id
  }))
  return { connection: connectionView(rows) }
}

export async function previewSchoolGrimpBackfill(db, school, input = {}) {
  crmOwner(school)
  const connection = await connectionFor(db, school.id)
  if (!connection) throw portalError('Connectez Grimp avant de préparer un historique.', 404)
  const from = validDate(input.from, 'Date de début')
  const to = validDate(input.to, 'Date de fin')
  if (from > to) throw portalError('La date de début doit précéder la date de fin.', 400)
  return checked(db.rpc('school_crm_backfill_preview', {
    p_company: school.id,
    p_connection: connection.id,
    p_from: from,
    p_to: to
  }))
}

export async function enqueueSchoolGrimpBackfill(db, school, input = {}) {
  crmOwner(school)
  if (input.confirmed !== true) throw portalError('Confirmez l’import de l’historique avant l’envoi.', 400)
  const connection = await connectionFor(db, school.id)
  if (!connection || connection.status !== 'active') throw portalError('Activez Grimp avant d’importer un historique.', 409)
  const from = validDate(input.from, 'Date de début')
  const to = validDate(input.to, 'Date de fin')
  if (from > to) throw portalError('La date de début doit précéder la date de fin.', 400)
  return checked(db.rpc('school_crm_enqueue_backfill', {
    p_company: school.id,
    p_connection: connection.id,
    p_from: from,
    p_to: to
  }))
}

export async function retrySchoolCrmDelivery(db, school, id) {
  crmOwner(school)
  const [delivery] = await checked(db.from('school_crm_deliveries')
    .select('id,status,connection_id')
    .eq('id', id)
    .eq('company_id', school.id)
    .limit(1))
  if (!delivery) throw portalError('Envoi CRM introuvable.', 404)
  if (!['failed', 'skipped', 'cancelled'].includes(delivery.status)) throw portalError('Cet envoi ne peut pas être relancé dans son état actuel.', 409)
  const connection = await connectionFor(db, school.id)
  if (!connection || connection.id !== delivery.connection_id || connection.status !== 'active') {
    throw portalError('Activez à nouveau Grimp avant de relancer cet envoi.', 409)
  }
  await checked(db.from('school_crm_deliveries')
    .update({ status: 'queued', next_attempt_at: new Date().toISOString(), last_error_code: null, last_error_message: null, locked_at: null, locked_by: null })
    .eq('id', delivery.id))
  return { queued: true }
}

function retryDelay(error, attempts) {
  if (!error?.retryable) return null
  if (attempts >= 8) return null
  const serverDelay = Number(error.retryAfter)
  const exponential = 2 ** Math.min(attempts, 5)
  return Math.min(3600, Math.max(Number.isFinite(serverDelay) ? serverDelay : 0, exponential))
}

async function finishDelivery(db, delivery, values) {
  await checked(db.from('school_crm_deliveries').update({
    ...values,
    locked_at: null,
    locked_by: null,
    updated_at: new Date().toISOString()
  }).eq('id', delivery.id).eq('status', 'processing'))
}

async function processDelivery(db, delivery, { fetchImpl, encryptionKey }) {
  try {
    const connection = await checked(db.from('school_crm_connections')
      .select('*')
      .eq('id', delivery.connection_id)
      .eq('company_id', delivery.company_id)
      .maybeSingle())
    if (!connection || connection.status !== 'active' || !connection.credential_ciphertext) {
      await finishDelivery(db, delivery, {
        status: 'cancelled',
        last_error_code: 'CONNECTION_INACTIVE',
        last_error_message: 'Envoi annulé parce que la connexion Grimp n’est pas active.'
      })
      return
    }
    const company = await checked(db.from('companies').select('approved_at').eq('id', delivery.company_id).maybeSingle())
    if (!company?.approved_at) {
      await finishDelivery(db, delivery, {
        status: 'skipped',
        last_error_code: 'SCHOOL_NOT_APPROVED',
        last_error_message: 'L’établissement n’est plus autorisé à envoyer des leads.'
      })
      return
    }
    const { leads } = await dashboard(db, delivery.company_id, { leadKey: delivery.lead_key }, 1)
    const lead = leads?.[0]
    if (!lead?.revealed) {
      await finishDelivery(db, delivery, {
        status: 'skipped',
        last_error_code: 'LEAD_NO_LONGER_SHARED',
        last_error_message: 'Le lead n’est plus partagé avec cet établissement.'
      })
      return
    }
    const token = decryptCrmSecret(connection.credential_ciphertext, encryptionKey)
    const { payload } = buildGrimpLead({
      companyId: delivery.company_id,
      lead,
      deliveryMode: delivery.mode,
      config: connection.config
    })
    const sent = await sendGrimpLead({ token, payload, fetchImpl })
    await finishDelivery(db, delivery, {
      status: 'delivered',
      remote_id: sent.id,
      delivered_at: new Date().toISOString(),
      last_error_code: null,
      last_error_message: null
    })
  } catch (error) {
    const delaySeconds = retryDelay(error, delivery.attempts)
    await finishDelivery(db, delivery, {
      status: delaySeconds ? 'retry' : 'failed',
      next_attempt_at: new Date(Date.now() + (delaySeconds || 0) * 1000).toISOString(),
      last_error_code: String(error.code || 'GRIMP_DELIVERY_FAILED').slice(0, 80),
      last_error_message: String(error.status ? error.message : 'Erreur interne du connecteur Grimp.').slice(0, 500)
    })
    if (!delaySeconds && !error.status) throw error
  }
}

export async function processSchoolCrmDeliveries(db, options = {}) {
  const worker = options.workerId || `crm-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  const claimed = await checked(db.rpc('school_claim_crm_deliveries', {
    p_worker: worker,
    p_limit: options.limit || 5
  }))
  for (const delivery of Array.isArray(claimed) ? claimed : []) {
    await processDelivery(db, delivery, options)
  }
  return { processed: Array.isArray(claimed) ? claimed.length : 0 }
}

export function startSchoolCrmWorker(db, options = {}) {
  if (!db) return { stop() {}, started: false }
  const intervalMs = options.intervalMs || 5000
  let running = false
  let stopped = false
  const timer = setInterval(async () => {
    if (stopped || running) return
    running = true
    try {
      await processSchoolCrmDeliveries(db, options)
    } catch (error) {
      if (['PGRST202', '42P01', '42883'].includes(error.code)) {
        stopped = true
        clearInterval(timer)
        console.error('CRM connector worker disabled: apply migration_school_crm_grimp.sql before restarting the server.')
      } else if (error.code !== 'CRM_CONNECTOR_CONFIG_REQUIRED') {
        console.error('CRM connector worker failed:', error.code || error.message)
      }
    } finally {
      running = false
    }
  }, intervalMs)
  timer.unref?.()
  return {
    started: true,
    stop() {
      stopped = true
      clearInterval(timer)
    }
  }
}
