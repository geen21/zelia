import express from 'express'
import { identifier, invalid, pagination, searchText } from '../utils/adminInput.js'
import { readBrevoStatus, sendBrevoEmail } from './brevo.js'
import { renderAutomationPreview, renderAutomationEmail } from './templates/index.js'
import { checkedResult } from './queue.js'
import { templateCompatible } from './automations.js'
import { EMAIL_CONTENT_FIELDS, mergeEmailContent } from '../../client/src/lib/emailAutomationContent.js'

const AUTOMATION_FIELDS = [
  'name',
  'description',
  'enabled',
  'delay_minutes',
  'send_window_start',
  'send_window_end',
  'trigger_type',
  'template_id'
]
const TEMPLATE_FIELDS = ['name', 'description', 'renderer', 'subject', 'preheader', 'intro_text', 'cta_label', 'content']
const LEGACY_TEMPLATE_FIELDS = ['subject', 'preheader', 'intro_text', 'cta_label', 'content']
const TEMPLATE_TEXT_LIMITS = {
  subject: 180,
  preheader: 240,
  intro_text: 1200,
  cta_label: 80
}
const TRIGGER_TYPES = new Set(['user_registered', 'selection_confirmed', 'school_selection', 'manual'])
const RENDERERS = new Set(['welcome', 'selection_recap', 'school_lead_invite', 'simple'])

function automationView(row) {
  if (!row) return row
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    enabled: row.enabled,
    delayMinutes: row.delay_minutes,
    sendWindowStart: String(row.send_window_start || '').slice(0, 5),
    sendWindowEnd: String(row.send_window_end || '').slice(0, 5),
    timezone: row.timezone,
    triggerType: row.trigger_type,
    templateId: row.template_id,
    templateName: row.templateName || row.template_name || '',
    renderer: row.renderer || row.template?.renderer || '',
    isSystem: Boolean(row.is_system),
    lastTestedAt: row.last_tested_at,
    lastTestMessageId: row.last_test_message_id,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by
  }
}

function templateView(row) {
  if (!row) return row
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    renderer: row.renderer,
    subject: row.subject,
    preheader: row.preheader,
    introText: row.intro_text,
    ctaLabel: row.cta_label,
    content: mergeEmailContent(row.renderer, row.content),
    updatedAt: row.updated_at
  }
}

function validateAutomationId(value) {
  const id = String(value || '').trim()
  if (!id || id.length > 120) throw invalid('Automation email invalide.')
  return id
}

function validateUuid(value, label) {
  const id = String(value || '').trim()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw invalid(`${label} invalide.`)
  }
  return id
}

function normalizeEmailContent(renderer, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw invalid('Le contenu email doit être un objet.')
  }
  const fields = EMAIL_CONTENT_FIELDS[renderer] || []
  const allowed = new Map(fields.map((field) => [field.key, field]))
  const content = {}
  for (const [key, raw] of Object.entries(value)) {
    const field = allowed.get(key)
    if (!field) throw invalid(`Champ de contenu non modifiable : ${key}`)
    if (typeof raw !== 'string') throw invalid(`Le contenu « ${field.label} » doit être un texte.`)
    const text = raw.trim()
    if (text.length > field.maxLength) throw invalid(`Le champ « ${field.label} » dépasse ${field.maxLength} caractères.`)
    content[key] = text
  }
  if (!Object.keys(content).length) throw invalid('Aucun contenu email fourni.')
  return content
}

function normalizeAutomationPatch(body = {}) {
  const payload = body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const patch = {}
  for (const key of AUTOMATION_FIELDS) {
    if (!Object.hasOwn(payload, key)) continue
    const value = payload[key]
    if (key === 'enabled') {
      if (typeof value !== 'boolean') throw invalid('L’activation doit être un booléen.')
      patch[key] = value
    } else if (key === 'delay_minutes') {
      if (!Number.isInteger(value) || value < 0 || value > 10080) throw invalid('Le délai doit être compris entre 0 et 10080 minutes.')
      patch[key] = value
    } else if (key === 'send_window_start' || key === 'send_window_end') {
      if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw invalid('Plage horaire invalide.')
      patch[key] = value
    } else if (key === 'trigger_type') {
      if (!TRIGGER_TYPES.has(value)) throw invalid('Déclencheur email invalide.')
      patch[key] = value
    } else if (key === 'template_id') {
      patch[key] = validateUuid(value, 'Modèle')
    } else {
      const text = typeof value === 'string' ? value.trim() : ''
      const limit = key === 'name' ? 120 : 1000
      if (key === 'name' && !text) throw invalid('Le nom de l’automatisation est requis.')
      if (text.length > limit) throw invalid(`Ce champ dépasse ${limit} caractères.`)
      patch[key] = text
    }
  }
  if (!Object.keys(patch).length) throw invalid('Aucune modification email fournie.')
  const start = patch.send_window_start
  const end = patch.send_window_end
  if (start && end && start >= end) throw invalid('L’heure de début doit précéder l’heure de fin.')
  return patch
}

function normalizeTemplatePayload(body = {}, { create = false } = {}) {
  const payload = body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const patch = {}
  for (const key of TEMPLATE_FIELDS) {
    if (!Object.hasOwn(payload, key) && (!create || key !== 'description')) continue
    const value = payload[key]
    if (key === 'renderer') {
      if (!RENDERERS.has(value)) throw invalid('Type de modèle email invalide.')
      patch.renderer = value
    } else if (key === 'content') {
      patch.content = normalizeEmailContent(patch.renderer || payload.renderer, value)
    } else {
      const text = typeof value === 'string' ? value.trim() : ''
      const limit = key === 'name' ? 120 : key === 'description' ? 1000 : TEMPLATE_TEXT_LIMITS[key] || 1200
      if (['name', 'subject', 'renderer'].includes(key) && !text) throw invalid('Ce champ est requis.')
      if (text.length > limit) throw invalid(`Ce champ dépasse ${limit} caractères.`)
      patch[key] = text
    }
  }
  if (create && (!patch.name || !patch.renderer || !patch.subject || !patch.content)) {
    throw invalid('Nom, type, sujet et contenu du modèle sont requis.')
  }
  return patch
}

function legacyTemplateOverride(template, body) {
  const override = Object.fromEntries(
    LEGACY_TEMPLATE_FIELDS
      .filter((field) => Object.hasOwn(body, field))
      .map((field) => [field, body[field]])
  )
  if (Object.hasOwn(override, 'content')) {
    override.content = normalizeEmailContent(template.renderer, override.content)
  }
  return override
}

function errorResponse(error, res) {
  const code = String(error?.code || '')
  const missingMigration = ['42P01', '42703', '42883', 'PGRST202', 'PGRST205'].includes(code)
  if (missingMigration) {
    return res.status(503).json({
      error: 'EMAIL_AUTOMATION_MIGRATION_REQUIRED',
      message: 'La migration email doit être appliquée avant d’utiliser cet écran.'
    })
  }
  if (code === '42501') return res.status(403).json({ error: 'ADMIN_ACCESS_DENIED', message: 'Accès administrateur refusé.' })
  if (code === 'P0002' || code === 'PGRST116') return res.status(404).json({ error: 'EMAIL_RESOURCE_NOT_FOUND', message: 'Élément email introuvable.' })
  if (code === '23505') return res.status(409).json({ error: 'EMAIL_STATE_CONFLICT', message: 'La livraison a changé. Actualisez puis réessayez.' })
  if (error?.status === 400 || ['22007', '22008', '22023', '23514'].includes(code)) {
    return res.status(400).json({ error: 'INVALID_EMAIL_REQUEST', message: error.message || 'Paramètres email invalides.' })
  }
  if (code === 'BREVO_CONFIGURATION_REQUIRED') {
    return res.status(503).json({ error: code, message: 'Configurez Brevo côté serveur avant de tester un email.' })
  }
  if (code.startsWith('BREVO_')) {
    return res.status(502).json({ error: code, message: String(error.message || 'Brevo a refusé cet email.') })
  }
  console.error('Admin email request failed:', code || error.message)
  return res.status(500).json({ error: 'ADMIN_EMAIL_REQUEST_FAILED', message: 'Impossible de terminer cette opération email.' })
}

function asyncRoute(handler) {
  return async (req, res) => {
    try {
      await handler(req, res)
    } catch (error) {
      errorResponse(error, res)
    }
  }
}

async function readAutomation(db, id) {
  const automation = await checkedResult(db.from('email_automations').select('*').eq('id', id).is('archived_at', null).single())
  let template = automation?.template_id
    ? await checkedResult(db.from('email_templates').select('*').eq('id', automation.template_id).single())
    : null
  if (!template) {
    const renderer = automation?.id === 'welcome' ? 'welcome'
      : automation?.id === 'selection_recap' ? 'selection_recap'
        : automation?.id === 'school_lead_invite' ? 'school_lead_invite'
          : 'simple'
    template = {
      id: null,
      name: automation?.name || 'Modèle',
      renderer,
      subject: automation?.subject || 'Message Zélia',
      preheader: automation?.preheader || '',
      intro_text: automation?.intro_text || '',
      cta_label: automation?.cta_label || '',
      content: automation?.content || {}
    }
  }
  return { ...automation, template, templateName: template?.name || '', renderer: template?.renderer || '' }
}

async function readTemplate(db, id) {
  return checkedResult(
    db.from('email_templates').select('*').eq('id', id).is('archived_at', null).single()
  )
}

export function createAdminEmailRouter({
  db,
  environment = process.env,
  sendEmail = sendBrevoEmail
} = {}) {
  const router = express.Router()

  router.get('/overview', asyncRoute(async (req, res) => {
    const overview = await checkedResult(db.rpc('email_admin_overview'))
    if (!overview?.templates) return res.status(503).json({ message: 'Appliquez migration_email_studio.sql pour ouvrir le studio.' })
    const provider = readBrevoStatus(environment)
    res.json({ ...overview, provider })
  }))

  router.get('/templates', asyncRoute(async (req, res) => {
    const response = await db.from('email_templates')
      .select('*')
      .is('archived_at', null)
      .order('name')
    if (response.error) throw response.error
    res.json({ items: (response.data || []).map(templateView) })
  }))

  router.post('/templates/preview', asyncRoute(async (req, res) => {
    const normalized = normalizeTemplatePayload({ ...req.body, name: 'Aperçu' }, { create: true })
    res.json(renderAutomationPreview({
      id: normalized.renderer,
      renderer: normalized.renderer,
      subject: normalized.subject,
      preheader: normalized.preheader || '',
      intro_text: normalized.intro_text || '',
      cta_label: normalized.cta_label || '',
      content: normalized.content
    }))
  }))

  router.get('/templates/:id', asyncRoute(async (req, res) => {
    const id = validateUuid(req.params.id, 'Modèle')
    res.json({ template: templateView(await readTemplate(db, id)) })
  }))

  router.post('/templates', asyncRoute(async (req, res) => {
    const reason = String(req.body?.reason || '').trim()
    if (!reason || reason.length > 1000) throw invalid('Un motif est requis.')
    const payload = normalizeTemplatePayload(req.body, { create: true })
    const row = await checkedResult(db.rpc('email_admin_save_template', {
      p_actor: req.user.id,
      p_id: null,
      p_name: payload.name,
      p_description: payload.description || '',
      p_renderer: payload.renderer,
      p_subject: payload.subject,
      p_preheader: payload.preheader || '',
      p_intro: payload.intro_text || '',
      p_cta: payload.cta_label || '',
      p_content: payload.content,
      p_reason: reason
    }))
    res.status(201).json({ template: templateView(row) })
  }))

  router.patch('/templates/:id', asyncRoute(async (req, res) => {
    const id = validateUuid(req.params.id, 'Modèle')
    const reason = String(req.body?.reason || '').trim()
    if (!reason || reason.length > 1000) throw invalid('Un motif est requis.')
    const existing = await readTemplate(db, id)
    const normalized = normalizeTemplatePayload({ ...existing, ...req.body }, { create: false })
    const row = await checkedResult(db.rpc('email_admin_save_template', {
      p_actor: req.user.id,
      p_id: id,
      p_name: normalized.name,
      p_description: normalized.description || '',
      p_renderer: normalized.renderer,
      p_subject: normalized.subject,
      p_preheader: normalized.preheader || '',
      p_intro: normalized.intro_text || '',
      p_cta: normalized.cta_label || '',
      p_content: normalized.content,
      p_reason: reason
    }))
    res.json({ template: templateView(row) })
  }))

  router.post('/templates/:id/preview', asyncRoute(async (req, res) => {
    const id = validateUuid(req.params.id, 'Modèle')
    const existing = await readTemplate(db, id)
    const normalized = normalizeTemplatePayload({
      ...existing,
      ...req.body,
      content: req.body?.content || existing.content
    }, { create: false })
    res.json(renderAutomationPreview({
      id: normalized.renderer,
      renderer: normalized.renderer,
      subject: normalized.subject,
      preheader: normalized.preheader,
      intro_text: normalized.intro_text,
      cta_label: normalized.cta_label,
      content: normalized.content
    }))
  }))

  router.post('/templates/:id/test', asyncRoute(async (req, res) => {
    const id = validateUuid(req.params.id, 'Modèle')
    const existing = await readTemplate(db, id)
    const normalized = normalizeTemplatePayload({ ...existing, ...req.body }, { create: false })
    const preview = renderAutomationPreview({
      id: normalized.renderer,
      renderer: normalized.renderer,
      subject: normalized.subject,
      preheader: normalized.preheader,
      intro_text: normalized.intro_text,
      cta_label: normalized.cta_label,
      content: normalized.content
    })
    const response = await sendEmail({
      to: req.user.email,
      subject: `[TEST] ${preview.subject}`,
      html: preview.html,
      text: preview.text,
      idempotencyKey: `template-test:${id}:${req.user.id}:${Date.now()}`,
      tags: ['zelia', 'template-test', normalized.renderer]
    }, { environment })
    res.json({ ok: true, recipient: req.user.email, messageId: response.messageId })
  }))

  router.post('/automations', asyncRoute(async (req, res) => {
    const reason = String(req.body?.reason || '').trim()
    if (!reason || reason.length > 1000) throw invalid('Un motif est requis.')
    const name = String(req.body?.name || '').trim()
    const description = String(req.body?.description || '').trim()
    const triggerType = String(req.body?.trigger_type || '')
    if (!TRIGGER_TYPES.has(triggerType)) throw invalid('Choisis un déclencheur.')
    const delay = Number(req.body?.delay_minutes ?? 0)
    if (!Number.isInteger(delay) || delay < 0 || delay > 10080) throw invalid('Délai invalide.')
    const templateId = validateUuid(req.body?.template_id, 'Modèle')
    const template = await readTemplate(db, templateId)
    if (!templateCompatible(triggerType, template.renderer)) {
      throw invalid('Ce modèle n’est pas compatible avec le déclencheur choisi.')
    }
    const row = await checkedResult(db.rpc('email_admin_create_automation', {
      p_actor: req.user.id,
      p_name: name,
      p_description: description,
      p_trigger_type: triggerType,
      p_template: templateId,
      p_delay_minutes: delay,
      p_reason: reason
    }))
    const automation = await readAutomation(db, row.id)
    res.status(201).json({ automation: automationView(automation) })
  }))

  router.get('/automations/:id', asyncRoute(async (req, res) => {
    const id = validateAutomationId(req.params.id)
    res.json({ automation: automationView(await readAutomation(db, id)) })
  }))

  router.patch('/automations/:id', asyncRoute(async (req, res) => {
    const id = validateAutomationId(req.params.id)
    const reason = String(req.body?.reason || '').trim()
    if (!reason || reason.length > 1000) throw invalid('Un motif est requis.')
    if (Object.keys(req.body).some(key => key !== 'reason' && !AUTOMATION_FIELDS.includes(key))) {
      throw invalid('Modifiez le contenu dans Mails et les réglages dans Studio.')
    }
    const row = await checkedResult(db.rpc('email_admin_update_automation', {
      p_actor: req.user.id, p_id: id, p_patch: normalizeAutomationPatch(req.body), p_reason: reason
    }))
    res.json({ automation: automationView(row) })
  }))

  router.post('/automations/:id/preview', asyncRoute(async (req, res) => {
    const id = validateAutomationId(req.params.id)
    const row = await readAutomation(db, id)
    const patch = AUTOMATION_FIELDS.some((field) => Object.hasOwn(req.body || {}, field))
      ? normalizeAutomationPatch(req.body)
      : {}
    const template = patch.template_id && patch.template_id !== row.template_id
      ? await readTemplate(db, patch.template_id)
      : row.template
    const previewTemplate = {
      ...template,
      ...legacyTemplateOverride(template, req.body),
      id: template.renderer,
      renderer: template.renderer
    }
    if (Object.hasOwn(req.body, 'content')) previewTemplate.content = req.body.content
    const preview = renderAutomationPreview(previewTemplate)
    res.json(preview)
  }))

  router.post('/automations/:id/test', asyncRoute(async (req, res) => {
    const id = validateAutomationId(req.params.id)
    const row = await readAutomation(db, id)
    const patch = AUTOMATION_FIELDS.some((field) => Object.hasOwn(req.body || {}, field))
      ? normalizeAutomationPatch(req.body)
      : {}
    const template = patch.template_id && patch.template_id !== row.template_id
      ? await readTemplate(db, patch.template_id)
      : row.template
    const previewTemplate = {
      ...template,
      ...legacyTemplateOverride(template, req.body),
      id: template.renderer,
      renderer: template.renderer
    }
    if (Object.hasOwn(req.body, 'content')) previewTemplate.content = req.body.content
    const preview = renderAutomationPreview(previewTemplate)
    const response = await sendEmail({
      to: req.user.email,
      subject: `[TEST] ${preview.subject}`,
      html: preview.html,
      text: preview.text,
      idempotencyKey: `test:${id}:${req.user.id}:${Date.now()}`,
      tags: ['zelia', 'automation-test', id]
    }, { environment })
    const testedAt = new Date().toISOString()
    await checkedResult(db.from('email_automations').update({
      last_tested_at: testedAt,
      last_tested_by: req.user.id,
      last_test_message_id: response.messageId,
      updated_at: testedAt
    }).eq('id', id))
    await checkedResult(db.from('backoffice_audit').insert({
      actor_id: req.user.id,
      action: 'test:email_automation',
      resource_type: 'email_automation',
      resource_id: id,
      reason: 'Test envoyé depuis le back-office.',
      changed_fields: ['last_tested_at', 'last_test_message_id']
    }))
    res.json({
      ok: true,
      recipient: req.user.email,
      messageId: response.messageId,
      testedAt
    })
  }))

  router.post('/automations/:id/archive', asyncRoute(async (req, res) => {
    const id = validateAutomationId(req.params.id)
    const reason = String(req.body?.reason || '').trim()
    const automation = await checkedResult(db.rpc('email_admin_archive_automation', {
      p_actor: req.user.id,
      p_id: id,
      p_reason: reason
    }))
    res.json({ automation: automationView(automation) })
  }))

  router.post('/automations/:id/:operation(manual-preview|send)', asyncRoute(async (req, res) => {
    const id = validateAutomationId(req.params.id)
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    const message = {
      firstName: String(body.firstName || '').trim().slice(0, 120),
      body: String(body.body || '').trim().slice(0, 10000),
      actionUrl: String(body.actionUrl || '').trim().slice(0, 2000)
    }
    if (message.actionUrl && !/^https?:\/\//i.test(message.actionUrl)) throw invalid('Lien HTTP ou HTTPS requis.')
    if (req.params.operation === 'manual-preview') {
      const flow = await readAutomation(db, id)
      if (flow.trigger_type !== 'manual' || flow.template?.renderer !== 'simple') throw invalid('Flux manuel requis.')
      const origin = environment.CLIENT_URL || 'https://zelia.io'
      const preview = renderAutomationEmail('simple', {
        ...message, automation: flow.template, actionUrl: message.actionUrl || `${origin}/app/results`, unsubscribeUrl: '#'
      })
      return res.json({ ...preview, templateId: flow.template.id, version: flow.template.updated_at, enabled: flow.enabled })
    }
    if (body.confirmed !== true) throw invalid('Confirme l’envoi manuel.')
    const templateId = identifier(body.templateId, true)
    if (!Number.isFinite(Date.parse(body.version))) throw invalid('Actualisez l’aperçu du modèle.')
    const email = String(body.email || '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid('Adresse destinataire invalide.')
    const reason = String(body.reason || '').trim()
    if (!reason) throw invalid('Un motif est requis.')
    let dueAt = null
    if (body.sendAt) {
      const parsed = new Date(body.sendAt)
      if (!(parsed.getTime() > Date.now())) throw invalid('Choisissez une date future.')
      dueAt = parsed.toISOString()
    }
    const runId = await checkedResult(db.rpc('email_admin_enqueue_manual', {
      p_actor: req.user.id,
      p_automation: id,
      p_payload: {
        templateId, version: body.version,
        email,
        ...message
      },
      p_due_at: dueAt,
      p_reason: reason
    }))
    res.status(201).json({ runId })
  }))

  router.get('/scheduled', asyncRoute(async (req, res) => {
    const { limit, offset } = pagination(req.query)
    let query = db.from('email_runs')
      .select('id,due_at,recipient:payload->>email,subject:template_snapshot->>subject,email_automations(name,enabled,send_window_start,send_window_end)', { count: 'exact' })
      .eq('status', 'scheduled')
    if (req.query.automation && req.query.automation !== 'all') query = query.eq('automation_id', validateAutomationId(req.query.automation))
    const q = searchText(req.query.q)
    if (q) query = query.ilike('template_snapshot->>subject', `%${q}%`)
    const result = await query.order('due_at').order('id').range(offset, offset + limit - 1)
    if (result.error) throw result.error
    res.json({ items: result.data.map(row => ({ ...row, name: row.subject })), total: result.count })
  }))

  router.post('/scheduled/:id/:action(cancel|reschedule)', asyncRoute(async (req, res) => {
    const due = req.params.action === 'cancel' ? null : new Date(req.body?.sendAt)
    if (due && !(due.getTime() > Date.now())) throw invalid('Choisissez une date future.')
    await checkedResult(db.rpc('email_change_schedule', {
      p_actor: req.user.id, p_run: identifier(req.params.id, true),
      p_due: due?.toISOString() ?? null, p_reason: String(req.body?.reason || '').trim()
    }))
    res.sendStatus(204)
  }))

  router.get('/deliveries', asyncRoute(async (req, res) => {
    const { limit, offset } = pagination(req.query)
    const status = String(req.query.status || 'all')
    const allowedStatuses = new Set([
      'all', 'scheduled', 'processing', 'retry', 'sent', 'delivered', 'failed', 'uncertain', 'skipped', 'cancelled'
    ])
    if (!allowedStatuses.has(status)) throw invalid('Statut email invalide.')
    const automation = String(req.query.automation || 'all')
    if (automation !== 'all') validateAutomationId(automation)
    const data = await checkedResult(db.rpc('email_admin_deliveries', {
      p_query: searchText(req.query.q),
      p_status: status,
      p_automation: automation,
      p_limit: limit,
      p_offset: offset
    }))
    res.json({
      ...data,
      items: (data?.items || []).map((delivery) => ({
        ...delivery,
        email: delivery.recipient_email || null
      })),
      limit,
      offset
    })
  }))

  router.get('/deliveries/:id', asyncRoute(async (req, res) => {
    const id = identifier(req.params.id, true)
    const data = await checkedResult(db.rpc('email_admin_delivery', { p_delivery: id }))
    if (!data?.delivery) return res.status(404).json({ message: 'Livraison email introuvable.' })
    res.json(data)
  }))

  router.post('/deliveries/:id/:action(retry|cancel|resolve)', asyncRoute(async (req, res) => {
    const id = identifier(req.params.id, true)
    const reason = String(req.body?.reason || '').trim()
    if (!reason || reason.length > 1000) throw invalid('Un motif est requis.')
    const delivery = await checkedResult(db.rpc('email_admin_delivery_action', {
      p_actor: req.user.id,
      p_delivery: id,
      p_action: req.params.action,
      p_reason: reason
    }))
    res.json({ delivery })
  }))

  router.get('/preferences', asyncRoute(async (req, res) => {
    const { limit, offset } = pagination(req.query)
    let builder = db.from('email_preferences')
      .select('email,user_id,unsubscribed_at,source,updated_at', { count: 'exact' })
      .eq('unsubscribed', true)
      .order('unsubscribed_at', { ascending: false })
    const query = searchText(req.query.q)
    if (query) builder = builder.ilike('email', `%${query}%`)
    const response = await builder.range(offset, offset + limit - 1)
    if (response.error) throw response.error
    res.json({ items: response.data || [], total: response.count || 0, limit, offset })
  }))

  return router
}
