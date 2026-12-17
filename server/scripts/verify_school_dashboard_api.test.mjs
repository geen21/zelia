import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { createPartnerDashboardRouter, inviteSchoolAccount, redeemSchoolInvitation } from '../routes/partnerDashboard.js'
import { publishSelectionActivity } from '../utils/selectionActivity.js'

const owner = '11111111-1111-4111-8111-111111111111'
const member = '22222222-2222-4222-8222-222222222222'
const pupil = '33333333-3333-4333-8333-333333333333'

function fixture() {
  const tables = {
    companies: [{ id: 1, name: 'School A', email: 'school@example.com', owner_id: owner, approved_at: '2026-01-01' },
      { id: 2, name: 'School B', owner_id: 'other', approved_at: '2026-01-01' }],
    school_portal_members: [{ id: 7, company_id: 1, user_id: member, role: 'member' }],
    school_portal_invitations: [], school_portal_audit: [], school_lead_reveals: [],
    school_crm_connections: [], school_crm_deliveries: [],
    profiles: [{ id: pupil, first_name: 'Camille', phone_number: '0600000000' }],
    user_responses: [{ id: 1, user_id: pupil, questionnaire_type: 'inscription', question_id: 1, response: 'Sciences', questions: { content: 'Ta matière ?' } }],
    informations_complementaires: [{ id: 1, user_id: pupil, question_id: 'orientation_school_level', question_text: 'Classe actuelle', answer_text: '1ere', created_at: '2026-10-01' }],
    user_results: []
  }
  const state = { detailed: false, missing: false, missingInvitationTokenColumn: false, tokenStorageError: null, profileReads: 0, generated: [], authError: null }
  const lead = { leadKey: `user:${pupil}`, user_id: pupil, prenom: 'Camille', nom: 'Martin', email: 'student@example.com',
    origin: 'natural', source: 'questionnaire', actions: [], inscrit_le: '2026-10-01', status: 'nouveau', note: '' }
  const db = {
    from(table) {
      if (table === 'profiles') state.profileReads++
      let operation = 'select', payload, single = false, offset = 0, end = Infinity
      const filters = []
      const filterKeys = []
      const builder = {
        select() { return this }, eq(key, value) { filterKeys.push(key); filters.push((row) => String(row[key]) === String(value)); return this },
        neq(key, value) { filters.push((row) => row[key] !== value); return this },
        in(key, values) { filters.push((row) => values.includes(row[key])); return this },
        like() { return this }, order() { return this }, limit(n) { end = n - 1; return this },
        range(a, b) { offset = a; end = b; return this }, maybeSingle() { single = true; return this },
        single() { single = true; return this },
        insert(value) { operation = 'insert'; payload = value; return this },
        upsert(value) { operation = 'upsert'; payload = value; return this },
        update(value) { operation = 'update'; payload = value; return this },
        delete() { operation = 'delete'; return this },
        then(resolve, reject) {
          return Promise.resolve().then(() => {
            if (table === 'school_portal_invitations' && (filterKeys.includes('invite_token_hash') || (payload && ('invite_token_hash' in payload || 'invite_expires_at' in payload)))) {
              if (state.tokenStorageError) return { data: null, error: state.tokenStorageError }
              if (state.missingInvitationTokenColumn) {
                return { data: null, error: { code: 'PGRST204', message: "Could not find the 'invite_token_hash' column of 'school_portal_invitations' in the schema cache" } }
              }
            }
            const rows = tables[table] || []
            const matches = rows.filter((row) => filters.every((filter) => filter(row)))
            let result = matches
            if (operation === 'insert') { rows.push({ id: rows.length + 1, ...payload }); result = [rows.at(-1)] }
            if (operation === 'upsert') {
              const previous = rows.find((row) => row.company_id === payload.company_id && (
                payload.provider ? row.provider === payload.provider
                  : payload.email ? row.email === payload.email : row.lead_key === payload.lead_key
              ))
              if (previous) Object.assign(previous, payload)
              else rows.push({ id: table === 'school_crm_connections' ? 'grimp-connection' : rows.length + 1, ...payload })
              result = [previous || rows.at(-1)]
            }
            if (operation === 'update') matches.forEach((row) => Object.assign(row, payload))
            if (operation === 'delete') tables[table] = rows.filter((row) => !matches.includes(row))
            result = result.slice(offset, end + 1)
            return { data: single ? result[0] || null : result, error: null }
          }).then(resolve, reject)
        }
      }
      return builder
    },
    async rpc(name, args) {
      if (state.missing) return { error: { code: 'PGRST202' } }
      if (name === 'school_find_auth_user') return { data: args.p_email === 'student@example.com' ? pupil : args.p_email === 'school@example.com' ? owner : null }
      if (name === 'school_claim_invitation') {
        await db.from('school_portal_invitations').upsert({ company_id: args.p_company, email: args.p_email, role: args.p_role, status: 'pending' })
        return { data: true }
      }
      if (name === 'school_attach_account') return { data: null }
      if (name === 'school_crm_save_connection') {
        const existing = tables.school_crm_connections[0]
        const row = {
          ...(existing || { id: 'grimp-connection', created_at: new Date().toISOString() }),
          company_id: args.p_company,
          provider: args.p_provider,
          status: 'ready',
          credential_ciphertext: args.p_ciphertext,
          config: args.p_config,
          external_account_id: args.p_external_account_id,
          account_label: args.p_account_label,
          last_verified_at: new Date().toISOString(),
          activated_at: null,
          updated_at: new Date().toISOString()
        }
        tables.school_crm_connections[0] = row
        return { data: row }
      }
      if (name === 'school_crm_disconnect_connection') {
        const row = tables.school_crm_connections[0]
        Object.assign(row, { status: 'disconnected', credential_ciphertext: null, activated_at: null, updated_at: new Date().toISOString() })
        return { data: row }
      }
      if (name === 'school_crm_summary') return { data: { queued: 0, delivered: 0, failed: 0, skipped: 0 } }
      if (name === 'school_crm_backfill_preview') return { data: { eligible: 2, newLeads: 2, alreadyQueued: 0, from: args.p_from, to: args.p_to } }
      if (name === 'school_crm_enqueue_backfill') return { data: { queued: 2, from: args.p_from, to: args.p_to } }
      if (name !== 'school_dashboard') throw new Error(`Unexpected RPC ${name}`)
      const items = String(args.p_company) === '1' && (!args.p_filters.leadKey || args.p_filters.leadKey === lead.leadKey)
        ? [{ ...lead, ...(state.canReveal === false && !state.directProfileAccess && !args.p_filters.unmasked && { prenom: '', nom: '' }),
          canReveal: state.canReveal, directProfileAccess: state.directProfileAccess, detailedAllowed: state.detailed,
          revealed: tables.school_lead_reveals.some((row) => row.lead_key === lead.leadKey) }] : []
      return { data: { leads: items, total: items.length, campuses: ['Paris'], byOrigin: { natural: items.length, sponsored: 0, mixed: 0, unknown: 0 } } }
    },
    auth: { admin: {
      async generateLink(input) {
        state.generated.push(input)
        if (state.authError) return { data: null, error: state.authError }
        return { data: { user: { id: owner, user_metadata: { profile_type: 'school' } }, properties: { action_link: 'https://auth.example/verify?token=fixture&type=invite', hashed_token: 'fixture-hash' } } }
      },
      async getUserById(id) { return { data: { user: { id, email: id === owner ? 'school@example.com' : 'member@example.com' } } } }
    } }
  }
  return { db, state, tables, lead }
}

test('portal HTTP: isolation, consent, read-only preview, public routes and MFA', async () => {
  const { db, state, tables, lead } = fixture()
  const app = express()
  app.use(express.json())
  const auth = (req, res, next) => {
    const token = req.headers.authorization?.slice(7)
    if (!token) return res.sendStatus(401)
    req.user = { id: token === 'member' ? member : token === 'other' ? 'other' : owner, email: 'school@example.com' }
    if (token.startsWith('header.')) req.user.factors = [{ status: 'verified' }]
    next()
  }
  app.use('/school-portal', createPartnerDashboardRouter({ db, authenticateToken: auth }))
  app.get('/school-portal/schools/search', (req, res) => res.json({ public: true }))
  app.use('/admin/schools/:companyId/dashboard', (req, res, next) => {
    if (req.headers.authorization !== 'Bearer admin') return res.sendStatus(403)
    next()
  }, createPartnerDashboardRouter({ db, authenticateToken: auth, admin: true }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (path, token = 'owner', method = 'GET', body) => fetch(`${base}${path}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  try {
    assert.equal((await call('/school-portal/leads', null)).status, 401)
    assert.equal((await call('/school-portal/leads/activity', null)).status, 401)
    const initial = await (await call('/school-portal/leads/activity')).json()
    const unrelated = await (await call('/school-portal/leads/activity', 'other')).json()
    const received = once(server, 'request')
    const waiting = fetch(`${base}/school-portal/leads/activity?after=${initial.revision}`, {
      headers: { Authorization: 'Bearer owner' }, signal: AbortSignal.timeout(3000)
    })
    const [, pending] = await received
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(pending.writableEnded, false)
    publishSelectionActivity([1])
    const responseWithChange = await waiting
    assert.equal(responseWithChange.headers.get('cache-control'), 'no-store')
    const change = await responseWithChange.json()
    assert.deepEqual(Object.keys(change), ['revision'])
    assert.notEqual(change.revision, initial.revision)
    assert.deepEqual(await (await call('/school-portal/leads/activity?company_id=1', 'other')).json(), unrelated)
    assert.deepEqual(await (await call('/admin/schools/1/dashboard/leads/activity', 'admin')).json(), change)
    assert.equal((await call('/school-portal/schools/search', null)).status, 200)
    assert.equal((await call('/school-portal/invitations/redeem', null, 'POST', { token: 'bad' })).status, 410, 'redeem is public and rejects unknown tokens')
    let response = await call('/school-portal/leads?company_id=2')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const initialLeadRow = (await response.json()).leads[0]
    assert.equal(initialLeadRow.isActiveStudent, true)
    assert.equal(initialLeadRow.email, '***@***')
    assert.equal(initialLeadRow.classe_actuelle, undefined, 'unconsented non-questionnaire leads do not hydrate extra orientation fields')
    assert.equal((await (await call('/school-portal/leads', 'other')).json()).total, 0)
    assert.equal((await call('/school-portal/lead/user:unknown')).status, 404)
    response = await call(`/school-portal/lead/${lead.leadKey}`)
    assert.equal((await response.json()).detail, null)
    assert.equal(state.profileReads, 0, 'unauthorized detail must not even be fetched')
    state.canReveal = false
    assert.equal((await call(`/school-portal/lead/${lead.leadKey}/reveal`, 'owner', 'POST')).status, 403)
    assert.equal(tables.school_lead_reveals.length, 0, 'An automatic lead cannot be revealed or sent to the CRM')
    const automaticSchool = await (await call('/school-portal/leads?unmasked=true')).json()
    assert.equal(automaticSchool.leads[0].prenom, '')
    assert.equal(automaticSchool.leads[0].email, '')
    const automaticAdminList = await (await call('/admin/schools/1/dashboard/leads', 'admin')).json()
    assert.equal(automaticAdminList.leads[0].prenom, lead.prenom)
    const automaticPreview = await (await call(`/admin/schools/1/dashboard/lead/${lead.leadKey}`, 'admin')).json()
    assert.equal(automaticPreview.lead.isActiveStudent, true)
    assert.equal(automaticPreview.lead.nom, lead.nom)
    assert.equal(automaticPreview.lead.email, '')
    assert.equal(state.profileReads, 0, 'The preview must not look up a phone on a recommendation-only lead')
    state.directProfileAccess = true
    state.detailed = true
    const shared = (await (await call(`/school-portal/lead/${lead.leadKey}`)).json())
    assert.equal(shared.lead.email, lead.email)
    assert.equal(shared.detail.profile.phone_number, '0600000000')
    assert.equal(shared.detail.answers[0].response, 'Sciences')
    assert.equal(shared.detailLocked, false)
    assert.equal(tables.school_lead_reveals.length, 0)
    state.directProfileAccess = false
    state.profileReads = 0
    state.canReveal = undefined
    state.detailed = true
    assert.equal((await (await call('/school-portal/leads')).json()).leads[0].classe_actuelle, '1ere', 'consented leads expose classe_actuelle directly on the main leads list')
    assert.equal((await (await call(`/school-portal/lead/${lead.leadKey}`)).json()).detailLocked, true)
    assert.equal(state.profileReads, 0)
    assert.equal((await call(`/school-portal/lead/${lead.leadKey}/reveal`, 'owner', 'POST')).status, 200)
    const revealedDetail = await (await call(`/school-portal/lead/${lead.leadKey}`)).json()
    assert.equal(revealedDetail.lead.telephone, '0600000000')
    assert.equal(revealedDetail.detail.profile.phone_number, '0600000000')
    state.detailed = false
    const revealedHistorical = await (await call(`/school-portal/lead/${lead.leadKey}`)).json()
    assert.equal(revealedHistorical.detail, null)
    assert.equal(revealedHistorical.lead.telephone, '0600000000', 'revealed historical contacts still include phone number when available')
    state.detailed = true
    tables.school_portal_invitations.push({ id: 1, company_id: 1, email: 'school@example.com', role: 'owner', user_id: owner, status: 'sent' })
    state.missingInvitationTokenColumn = true
    assert.equal((await call('/school-portal/activation-complete', 'owner', 'POST')).status, 200)
    assert.equal(tables.school_portal_invitations[0].status, 'accepted')
    const missingRedeem = await call('/school-portal/invitations/redeem', null, 'POST', { token: 'a'.repeat(43) })
    assert.equal(missingRedeem.status, 503)
    assert.match((await missingRedeem.json()).message, /migration_school_invitation_links\.sql/)
    state.missingInvitationTokenColumn = false
    assert.equal((await call('/school-portal/members/7', 'member', 'DELETE')).status, 403)
    assert.equal((await call('/admin/schools/1/dashboard/leads', 'owner')).status, 403)
    const revealedBefore = tables.school_lead_reveals.length
    assert.equal((await (await call(`/admin/schools/1/dashboard/lead/${lead.leadKey}`, 'admin')).json()).lead.email, lead.email)
    assert.equal(tables.school_lead_reveals.length, revealedBefore)
    assert.ok(tables.school_portal_audit.some((row) => row.action === 'view_lead'))
    assert.equal((await call('/admin/schools/1/dashboard/leads/x/status', 'admin', 'PATCH', { status: 'converti' })).status, 405)
    assert.equal((await call(`/school-portal/leads/${pupil}/reveal`, 'owner', 'POST')).status, 410)
    assert.equal((await call('/school-portal/direct-requests')).status, 410)
    const jwt = (aal) => `header.${Buffer.from(JSON.stringify({ aal })).toString('base64url')}.signature`
    assert.equal((await call('/school-portal/leads', jwt('aal1'))).status, 403)
    assert.equal((await call('/school-portal/leads', jwt('aal2'))).status, 200)
    tables.companies[0].approved_at = null
    assert.equal((await call('/school-portal/leads')).status, 403)
    assert.equal((await call('/admin/schools/1/dashboard/leads', 'admin')).status, 200)
    tables.companies[0].approved_at = '2026-01-01'
    state.missing = true
    assert.equal((await call('/school-portal/leads')).status, 503)
  } finally { await new Promise((resolve) => server.close(resolve)) }
})

test('portal CRM: Grimp is self-service, owner-only, encrypted and inactive until confirmed', async () => {
  const { db, tables } = fixture()
  const token = 'grimp-fixture-token-never-returned'
  const encryptionKey = Buffer.alloc(32, 7).toString('base64')
  const whoami = {
    id: 'grimp-owner',
    email: 'crm-admin@school.example',
    name: 'Administrateur CRM',
    role: 'Admin',
    school: { id: 'grimp-school', name: 'École Grimp' },
    permissions: ['leads:write'],
    campuses: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Paris', reference: 'PAR' }],
    programs: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Bachelor', campusId: '11111111-1111-4111-8111-111111111111', reference: 'BA' }]
  }
  const crmOptions = {
    encryptionKey,
    fetchImpl: async (url, options) => {
      assert.equal(options.headers.Authorization, `Bearer ${token}`)
      if (url.endsWith('/leads')) return new Response(JSON.stringify({ id: 'grimp-test-lead', tracking: { status: 'created' } }), { status: 201 })
      return new Response(JSON.stringify(whoami), { status: 200 })
    }
  }
  const app = express()
  app.use(express.json())
  const auth = (req, res, next) => {
    const value = req.headers.authorization?.slice(7)
    if (!value) return res.sendStatus(401)
    req.user = { id: value === 'member' ? member : owner, email: 'school@example.com' }
    next()
  }
  app.use('/school-portal', createPartnerDashboardRouter({ db, authenticateToken: auth, crmOptions }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (path, tokenValue = 'owner', method = 'GET', body) => fetch(`${base}/school-portal${path}`, {
    method,
    headers: { Authorization: `Bearer ${tokenValue}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  try {
    assert.equal((await call('/crm')).status, 200)
    assert.equal((await call('/crm', 'member')).status, 403)
    const configured = await call('/crm', 'owner', 'PUT', {
      token,
      config: {
        source: 'Zélia',
        form: 'Demande Zélia',
        locale: 'fr-FR',
        notify: true,
        campusId: whoami.campuses[0].id,
        programId: whoami.programs[0].id
      }
    })
    assert.equal(configured.status, 200)
    const configuredBody = await configured.json()
    assert.equal(configuredBody.connection.status, 'ready')
    assert.equal(configuredBody.connection.hasCredentials, true)
    assert.equal(JSON.stringify(configuredBody).includes(token), false)
    assert.notEqual(tables.school_crm_connections[0].credential_ciphertext, token)
    assert.equal((await call('/crm/activate', 'owner', 'POST')).status, 409, 'write test is mandatory before activation')
    assert.equal((await call('/crm/test-lead', 'owner', 'POST', { email: 'test@school.example' })).status, 400)
    const tested = await call('/crm/test-lead', 'owner', 'POST', { email: 'test@school.example', confirmed: true })
    assert.equal(tested.status, 200)
    assert.equal((await tested.json()).remoteId, 'grimp-test-lead')
    assert.ok(tables.school_crm_connections[0].write_tested_at)
    const activated = await call('/crm/activate', 'owner', 'POST')
    assert.equal(activated.status, 200)
    assert.equal((await activated.json()).connection.status, 'active')
    const state = await (await call('/crm')).json()
    assert.equal(state.connection.accountLabel, 'École Grimp')
    assert.equal(JSON.stringify(state).includes(token), false)
    const preview = await call('/crm/backfill/preview', 'owner', 'POST', { from: '2026-01-01', to: '2026-10-31' })
    assert.deepEqual((await preview.json()).newLeads, 2)
    assert.equal((await call('/crm/backfill', 'owner', 'POST', { from: '2026-01-01', to: '2026-10-31' })).status, 400)
    assert.equal((await call('/crm/backfill', 'owner', 'POST', { from: '2026-01-01', to: '2026-10-31', confirmed: true })).status, 200)
    assert.equal((await (await call('/crm/pause', 'owner', 'POST')).json()).connection.status, 'paused')
    assert.equal((await (await call('/crm', 'owner', 'DELETE')).json()).connection.credential_ciphertext, undefined)
    assert.equal(tables.school_crm_connections[0].credential_ciphertext, null)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('invitation: failure is visible, retry reuses identity, no plaintext password', async () => {
  const { db, state, tables } = fixture()
  const company = tables.companies[0]
  const args = { db, company, email: company.email, role: 'owner', clientUrl: 'https://client.example', actor: owner }
  await assert.rejects(inviteSchoolAccount({ ...args, deliver: async () => { throw new Error('Fixture SMTP failure') } }), /email non envoyé/)
  assert.equal(tables.school_portal_invitations[0].status, 'failed')
  assert.equal(tables.school_portal_invitations[0].user_id, owner)
  const messages = []
  assert.deepEqual(await inviteSchoolAccount({ ...args, deliver: async (mail) => messages.push(mail) }), { sent: true })
  assert.equal(state.generated.at(-1).type, 'recovery')
  assert.equal(state.generated.at(-1).options.redirectTo, 'https://client.example/espace-ecoles/activation')
  assert.equal(state.generated.at(-1).password, undefined)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].subject, 'Votre accès à l’espace écoles Zélia')
  assert.match(messages[0].html, /Activer mon accès/)
  assert.doesNotMatch(messages[0].html, /href="[^"]*&(?!amp;)/, 'action link must be HTML-escaped')
  const token = messages[0].html.match(/href="https:\/\/client\.example\/espace-ecoles\/activation\?invitation=([A-Za-z0-9_-]{43})"/)?.[1]
  assert.ok(token, 'email must link to the Zélia activation page with a durable invitation token')
  assert.doesNotMatch(messages[0].html, /auth\.example|token_hash/, 'no Supabase URL or short-lived OTP in the email')
  const invitation = tables.school_portal_invitations[0]
  assert.notEqual(invitation.invite_token_hash, token, 'token must be stored hashed')
  assert.ok(Date.parse(invitation.invite_expires_at) - Date.now() > 6.9 * 24 * 3600 * 1000)
  const redeemArgs = { db, token, clientUrl: 'https://client.example' }
  assert.deepEqual(await redeemSchoolInvitation(redeemArgs), { tokenHash: 'fixture-hash', type: 'recovery' })
  assert.deepEqual(await redeemSchoolInvitation(redeemArgs), { tokenHash: 'fixture-hash', type: 'recovery' }, 'link stays usable until activation')
  assert.equal(state.generated.at(-1).type, 'recovery')
  await assert.rejects(redeemSchoolInvitation({ ...redeemArgs, token: 'x'.repeat(43) }), /expiré/)
  invitation.invite_expires_at = new Date(Date.now() - 1000).toISOString()
  await assert.rejects(redeemSchoolInvitation(redeemArgs), /expiré/)
  invitation.invite_expires_at = new Date(Date.now() + 60000).toISOString()
  invitation.status = 'accepted'
  await assert.rejects(redeemSchoolInvitation(redeemArgs), /déjà utilisé/)
  invitation.status = 'sent'
  assert.equal(tables.school_portal_invitations[0].status, 'sent')
  await assert.rejects(inviteSchoolAccount(args), /Attendez une minute/)
  await assert.rejects(inviteSchoolAccount({ ...args, role: 'member' }), /autre rôle/)
  const generatedBefore = state.generated.length
  await assert.rejects(inviteSchoolAccount({ ...args, email: 'student@example.com', role: 'member' }), /autre compte/)
  assert.equal(state.generated.length, generatedBefore, 'an existing student identity must not be mutated by Auth')

  // Resending when migration_school_invitation_links.sql is not applied yet falls back cleanly instead of throwing 500 or leaving status='pending'.
  invitation.sent_at = new Date(Date.now() - 120000).toISOString()
  state.missingInvitationTokenColumn = true
  const fallbackMessages = []
  assert.deepEqual(await inviteSchoolAccount({ ...args, deliver: async (mail) => fallbackMessages.push(mail) }), { sent: true })
  assert.equal(invitation.status, 'sent')
  assert.equal(fallbackMessages.length, 1)
  assert.match(fallbackMessages[0].html, /href="https:\/\/client\.example\/espace-ecoles\/activation\?token_hash=fixture-hash&amp;type=recovery"/)
  assert.match(fallbackMessages[0].html, /personnel et temporaire/)
  state.missingInvitationTokenColumn = false

  // Any unexpected error after claiming the invitation marks status='failed' instead of leaving it stuck on 'pending'.
  invitation.sent_at = new Date(Date.now() - 120000).toISOString()
  state.tokenStorageError = { code: 'XX000', message: 'unexpected db error' }
  await assert.rejects(inviteSchoolAccount({ ...args, deliver: async () => {} }))
  assert.equal(invitation.status, 'failed')
  assert.equal(invitation.error, 'INVITATION_TOKEN_FAILED')
  state.tokenStorageError = null
})
