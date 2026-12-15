import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'
import { createAdminRouter } from '../routes/admin.js'
import { createPlatformAdminGuard } from '../middleware/admin.js'
import { assertAccountActive } from '../utils/accountStatus.js'
import { createEmailWebhookTokenGuard } from '../email/tracking.js'

const admin = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'joris.geerdes@21datas.ch'
}
const student = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'student@example.com'
}
const automation = {
  id: 'welcome',
  name: 'Bienvenue après inscription',
  description: 'Remercie chaque nouvel utilisateur.',
  enabled: false,
  delay_minutes: 30,
  send_window_start: '08:00:00',
  send_window_end: '20:00:00',
  timezone: 'Europe/Paris',
  subject: 'Bienvenue sur Zélia',
  preheader: 'Ton espace est prêt.',
  intro_text: 'Merci de nous avoir rejoint.',
  cta_label: 'Découvrir mon espace',
  last_tested_at: null,
  last_test_message_id: null
}
const template = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Bienvenue Zélia',
  description: 'Modèle test',
  renderer: 'welcome',
  subject: automation.subject,
  preheader: automation.preheader,
  intro_text: automation.intro_text,
  cta_label: automation.cta_label,
  content: {
    badge: 'Mon espace Zélia',
    headline: 'Bienvenue sur Zélia.',
    cardText: 'Ton espace est prêt.',
    closingText: '',
    unsubscribeText: 'Se désinscrire ?',
    footerNote: 'Email Zélia.'
  }
}
const simpleTemplate = {
  ...template,
  updated_at: '2026-12-01T08:00:00Z',
  id: '10000000-0000-4000-8000-000000000004',
  name: 'Message simple',
  renderer: 'simple',
  subject: 'Message de Zélia',
  content: {
    badge: 'Message Zélia',
    headline: 'Un message pour toi',
    body: 'Corps du mail.',
    closingText: 'À bientôt.',
    unsubscribeText: 'Se désinscrire ?',
    footerNote: 'Email Zélia.'
  }
}

function tableBuilder(table, writes) {
  const state = { action: 'select', filters: [], payload: null, count: false }
  const builder = {
    select() { state.action = 'select'; return builder },
    update(payload) { state.action = 'update'; state.payload = payload; return builder },
    insert(payload) { state.action = 'insert'; state.payload = payload; writes.push({ table, action: state.action, payload }); return builder },
    upsert(payload) { state.action = 'upsert'; state.payload = payload; return builder },
    eq(column, value) { state.filters.push([column, value]); return builder },
    neq() { return builder },
    in() { return builder },
    ilike() { return builder },
    not() { return builder },
    is() { return builder },
    order() { return builder },
    limit() { return builder },
    range() { return builder },
    single() {
      if (table === 'email_automations') {
        const id = state.filters.find(([column]) => column === 'id')?.[1]
        const row = id === 'custom-automation' ? { ...automation, id, trigger_type: 'manual', template_id: simpleTemplate.id } : automation
        return Promise.resolve({ data: row, error: null })
      }
      if (table === 'email_templates') {
        const id = state.filters.find(([column]) => column === 'id')?.[1]
        return Promise.resolve({ data: { ...(id === simpleTemplate.id ? simpleTemplate : template) }, error: null })
      }
      return Promise.resolve({ data: null, error: null })
    },
    maybeSingle() {
      if (table === 'backoffice_account_suspensions') return Promise.resolve({ data: null, error: null })
      return Promise.resolve({ data: null, error: null })
    },
    then(resolve, reject) {
      let response = { data: [], count: 0, error: null }
      if (state.action === 'update') {
        writes.push({ table, action: state.action, payload: state.payload, filters: state.filters })
        response = { data: { ...state.payload }, error: null }
      } else if (state.action === 'insert' || state.action === 'upsert') {
        response = { data: null, error: null }
      }
      return Promise.resolve(response).then(resolve, reject)
    }
  }
  return builder
}

async function fixture() {
  const rpcCalls = []
  const writes = []
  const sent = []
  const db = {
    from(table) {
      return tableBuilder(table, writes)
    },
    async rpc(name, args) {
      rpcCalls.push({ name, args })
      if (name === 'email_admin_overview') {
        return {
          data: {
            automations: [{
              ...automation,
              delayMinutes: automation.delay_minutes,
              sendWindowStart: '08:00',
              sendWindowEnd: '20:00',
              introText: automation.intro_text,
              ctaLabel: automation.cta_label,
              scheduled: 0,
              sent: 0,
              failed: 0,
              skipped: 0
            }],
            metrics: { scheduled: 0, sent: 0, failed: 0, clicked: 0, unsubscribed: 0 },
            templates: [template]
          },
          error: null
        }
      }
      if (name === 'email_admin_update_automation') {
        return { data: { ...automation, ...args.p_patch }, error: null }
      }
      if (name === 'email_admin_save_template') {
        return { data: { ...template, ...args }, error: null }
      }
      if (name === 'email_admin_create_automation') {
        return {
          data: {
            ...automation,
            id: 'custom-automation',
            name: args.p_name,
            trigger_type: args.p_trigger_type,
            template_id: args.p_template
          },
          error: null
        }
      }
      if (name === 'email_admin_enqueue_manual') {
        return { data: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', error: null }
      }
      if (name === 'email_admin_deliveries') {
        return { data: { items: [], total: 0 }, error: null }
      }
      if (name === 'email_admin_delivery_action') {
        return {
          data: {
            id: args.p_delivery,
            status: args.p_action === 'retry' ? 'scheduled' : 'cancelled'
          },
          error: null
        }
      }
      return { data: {}, error: null }
    },
    auth: { admin: {} }
  }
  const authenticateToken = async (req, res, next) => {
    const token = req.headers.authorization?.replace('Bearer ', '')
    const user = token === 'admin' ? admin : token === 'student' ? student : null
    if (!user) return res.status(401).json({ error: 'AUTH_REQUIRED' })
    await assertAccountActive(db, user.id)
    req.user = user
    next()
  }
  const app = express()
  app.use(express.json())
  app.use('/api/admin', createAdminRouter({
    db,
    authenticateToken,
    requirePlatformAdmin: createPlatformAdminGuard(() => [admin]),
    isProtectedAdmin: () => false,
    emailOptions: {
      environment: {
        BREVO_API_KEY: 'fixture-key',
        BREVO_SENDER_EMAIL: 'no-reply@example.com',
        BREVO_SENDER_NAME: 'Zélia',
        BREVO_WEBHOOK_TOKEN: 'fixture-webhook-token-1234567890'
      },
      sendEmail: async (payload) => {
        sent.push(payload)
        return { messageId: 'fixture-message' }
      }
    }
  }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}/api/admin/email`
  return {
    base,
    rpcCalls,
    writes,
    sent,
    close: () => new Promise((resolve) => server.close(resolve))
  }
}

function request(base, path, token = 'admin', method = 'GET', body) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json'
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
}

test('email admin routes stay private, validate settings and keep the key server-side', async () => {
  const instance = await fixture()
  try {
    assert.equal((await request(instance.base, '/overview', null)).status, 401)
    assert.equal((await request(instance.base, '/overview', 'student')).status, 403)
    const overview = await request(instance.base, '/overview')
    assert.equal(overview.status, 200)
    const overviewBody = await overview.json()
    assert.equal(overviewBody.provider.configured, true)
    assert.equal(Object.hasOwn(overviewBody.provider, 'apiKey'), false)
    assert.equal(JSON.stringify(overviewBody).includes('fixture-key'), false)

    const preview = await request(instance.base, '/automations/welcome/preview', 'admin', 'POST', {
      enabled: false,
      delay_minutes: 45,
      send_window_start: '09:00',
      send_window_end: '20:00',
      subject: 'Bienvenue chez Zélia',
      preheader: 'Ton espace est prêt.',
      intro_text: 'Merci de nous rejoindre.',
      cta_label: 'Ouvrir Zélia',
      content: {
        badge: 'Mon espace',
        headline: 'Bienvenue, futur explorateur.',
        cardText: 'Tout est prêt.',
        closingText: '',
        unsubscribeText: 'Se désinscrire ?',
        footerNote: 'Email Zélia.'
      }
    })
    assert.equal(preview.status, 200)
    const previewBody = await preview.json()
    assert.equal(previewBody.subject, 'Bienvenue chez Zélia')
    assert.match(previewBody.html, /Bienvenue, futur explorateur/u)
    assert.match(previewBody.html, /Tout est prêt/u)

    const invalidContent = await request(instance.base, '/automations/welcome/preview', 'admin', 'POST', {
      enabled: false,
      delay_minutes: 30,
      send_window_start: '08:00',
      send_window_end: '20:00',
      subject: 'Bienvenue',
      preheader: '',
      intro_text: '',
      cta_label: 'Entrer',
      content: { arbitraryHtml: '<img onerror=alert(1)>' }
    })
    assert.equal(invalidContent.status, 400)

    assert.equal((await request(instance.base, '/automations/welcome', 'admin', 'PATCH', {
      delay_minutes: -1,
      reason: 'Réglage invalide'
    })).status, 400)
    const patch = await request(instance.base, '/automations/welcome', 'admin', 'PATCH', {
      delay_minutes: 45,
      content: { headline: 'Bienvenue depuis l’admin.' },
      reason: 'Réglage du délai'
    })
    assert.equal(patch.status, 400)
    assert.equal(instance.rpcCalls.some(call => call.name === 'email_admin_save_template'), false)
    assert.equal((await request(instance.base, '/automations/welcome', 'admin', 'PATCH', {
      delay_minutes: 45, reason: 'Délai'
    })).status, 200)
    assert.equal(instance.rpcCalls.find((call) => call.name === 'email_admin_update_automation').args.p_delay, undefined)
    assert.equal(instance.rpcCalls.find((call) => call.name === 'email_admin_update_automation').args.p_patch.delay_minutes, 45)
  } finally {
    await instance.close()
  }
})

test('email admin can send a test only to the connected admin and control deliveries', async () => {
  const instance = await fixture()
  try {
    const result = await request(instance.base, '/automations/welcome/test', 'admin', 'POST', {
      email: student.email
    })
    assert.equal(result.status, 200)
    assert.equal(instance.sent.length, 1)
    assert.equal(instance.sent[0].to, admin.email)
    assert.ok(instance.writes.some((entry) => entry.table === 'email_automations' && entry.action === 'update'))
    assert.ok(instance.writes.some((entry) => entry.table === 'backoffice_audit' && entry.action === 'insert'))

    const list = await request(instance.base, '/deliveries?status=failed&automation=welcome')
    assert.equal(list.status, 200)
    assert.equal(instance.rpcCalls.find((call) => call.name === 'email_admin_deliveries').args.p_status, 'failed')

    const retry = await request(
      instance.base,
      '/deliveries/11111111-1111-4111-8111-111111111111/retry',
      'admin',
      'POST',
      { reason: 'Relance après vérification' }
    )
    assert.equal(retry.status, 200)
    assert.equal((await retry.json()).delivery.status, 'scheduled')
  } finally {
    await instance.close()
  }
})

test('email studio can create and preview reusable templates, workflows and manual sends', async () => {
  const instance = await fixture()
  try {
    const draft = await request(instance.base, '/templates/preview', 'admin', 'POST', {
      renderer: 'simple', subject: 'Sujet sans nom', content: { body: 'Sans envoi' }
    })
    assert.match((await draft.json()).html, /Sans envoi/)
    assert.equal(instance.sent.length, 0)
    const createdTemplate = await request(instance.base, '/templates', 'admin', 'POST', {
      name: 'Campagne portes ouvertes',
      description: 'Message éditable',
      renderer: 'simple',
      subject: 'Portes ouvertes Zélia',
      preheader: 'Découvre les prochaines dates.',
      intro_text: 'Bonjour,',
      cta_label: 'Voir les dates',
      content: {
        badge: 'Événement',
        headline: 'Les portes ouvertes arrivent',
        body: 'Choisis la date qui te convient.',
        closingText: 'À bientôt.',
        unsubscribeText: 'Se désinscrire ?',
        footerNote: 'Email Zélia.'
      },
      reason: 'Création depuis le studio'
    })
    assert.equal(createdTemplate.status, 201)
    const preview = await request(
      instance.base,
      `/templates/${template.id}/preview`,
      'admin',
      'POST',
      { ...template, intro_text: 'Bonjour Camille,', content: { ...template.content, headline: 'Titre personnalisé' } }
    )
    assert.equal(preview.status, 200)
    assert.match((await preview.json()).html, /Titre personnalisé/u)

    const workflow = await request(instance.base, '/automations', 'admin', 'POST', {
      name: 'Mail manuel portes ouvertes',
      description: 'Flux créé dans le studio',
      trigger_type: 'manual',
      template_id: simpleTemplate.id,
      delay_minutes: 0,
      reason: 'Création du flux'
    })
    assert.equal(workflow.status, 201)

    const invalidSend = await request(instance.base, '/automations/custom-automation/send', 'admin', 'POST', {
      email: 'student@example.com',
      confirmed: false,
      reason: 'Tentative non confirmée'
    })
    assert.equal(invalidSend.status, 400)
    const draftResponse = await request(instance.base, '/automations/custom-automation/manual-preview', 'admin', 'POST', {
      firstName: 'Camille', body: 'Message personnalisé.'
    })
    const manualPreview = await draftResponse.json()
    assert.match(manualPreview.html, /Message personnalisé\./)
    assert.equal(manualPreview.subject, simpleTemplate.subject)
    assert.equal(instance.rpcCalls.some(call => call.name === 'email_admin_enqueue_manual'), false)
    const manual = await request(instance.base, '/automations/custom-automation/send', 'admin', 'POST', {
      email: 'student@example.com',
      firstName: 'Camille',
      body: 'Message personnalisé.',
      templateId: manualPreview.templateId, version: manualPreview.version,
      confirmed: true,
      reason: 'Envoi confirmé'
    })
    assert.equal(manual.status, 201)
    assert.equal(instance.rpcCalls.find((call) => call.name === 'email_admin_enqueue_manual').args.p_payload.email, 'student@example.com')
  } finally {
    await instance.close()
  }
})

test('Brevo webhook tokens are checked before the route body is processed', () => {
  const guard = createEmailWebhookTokenGuard({
    BREVO_WEBHOOK_TOKEN: 'fixture-webhook-token-1234567890'
  })
  const invalid = {
    code: 200,
    status(value) { this.code = value; return this },
    json(body) { this.body = body; return this }
  }
  let called = false
  guard({ params: { token: 'invalid' } }, invalid, () => { called = true })
  assert.equal(invalid.code, 401)
  assert.equal(called, false)

  guard({ params: { token: 'fixture-webhook-token-1234567890' } }, invalid, () => { called = true })
  assert.equal(called, true)
})
