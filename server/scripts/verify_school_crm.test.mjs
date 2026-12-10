import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { decryptCrmSecret, encryptCrmSecret } from '../utils/crmSecrets.js'
import {
  buildGrimpLead, inspectGrimpConnection, sendGrimpLead, validateGrimpConfig
} from '../utils/crm/grimp.js'
import { processSchoolCrmDeliveries } from '../utils/schoolCrm.js'

const keyA = Buffer.alloc(32, 1).toString('base64')
const keyB = Buffer.alloc(32, 2).toString('base64')

test('CRM secret encryption is authenticated and never round-trips with another key', () => {
  const ciphertext = encryptCrmSecret('grimp-fixture-token', keyA)
  assert.notEqual(ciphertext, 'grimp-fixture-token')
  assert.equal(ciphertext.startsWith('v1.'), true)
  assert.equal(decryptCrmSecret(ciphertext, keyA), 'grimp-fixture-token')
  assert.throws(() => decryptCrmSecret(ciphertext, keyB), /Secret CRM illisible/)
})

test('Grimp connection verifies leads:write and keeps only safe account metadata', async () => {
  const calls = []
  const result = await inspectGrimpConnection('a-valid-grimp-fixture-token', {
    fetchImpl: async (url, options) => {
      calls.push({ url, options })
      return new Response(JSON.stringify({
        id: 'grimp-user',
        email: 'admin@school.example',
        role: 'Admin',
        school: { id: 'grimp-school', name: 'École Exemple' },
        permissions: ['leads:write'],
        campuses: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Paris', reference: 'PAR' }],
        programs: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Bachelor', reference: 'BA', campusId: '11111111-1111-4111-8111-111111111111' }]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.grimp.io/partner/education/v1/whoami')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer a-valid-grimp-fixture-token')
  assert.equal(result.accountLabel, 'École Exemple')
  assert.deepEqual(result.campuses.map((campus) => campus.name), ['Paris'])
  assert.equal('token' in result, false)
  await assert.rejects(inspectGrimpConnection('a-valid-grimp-fixture-token', {
    fetchImpl: async () => new Response(JSON.stringify({
      id: 'user',
      email: 'admin@school.example',
      role: 'ReadOnly',
      school: { id: 'school', name: 'School' },
      permissions: ['leads:read'],
      campuses: [],
      programs: []
    }), { status: 200 })
  }), /leads:write/)
})

test('Grimp payload is minimal, stable, data-safe and explicit about historical notifications', async () => {
  const config = validateGrimpConfig({ source: 'Zélia', form: 'Demande école', notify: true })
  const lead = {
    leadKey: 'user:33333333-3333-4333-8333-333333333333',
    prenom: 'Camille',
    nom: 'Martin',
    email: 'camille@example.com',
    telephone: '0612345678',
    origin: 'sponsored',
    source: 'questionnaire',
    inscrit_le: '2026-10-01T10:00:00Z',
    age: 17,
    budget: '20000',
    note: 'Ne jamais envoyer',
    answers: [{ question_id: 1, response: 'Secret' }],
    actions: [{ source: 'ecoles_partenaires', reference: 'formation-7', title: 'Bachelor communication', campus: 'Paris' }]
  }
  const first = buildGrimpLead({ companyId: 1, lead, config })
  const replay = buildGrimpLead({ companyId: 1, lead, config })
  const historical = buildGrimpLead({ companyId: 1, lead, config, deliveryMode: 'backfill' })
  assert.equal(first.externalId, replay.externalId)
  assert.equal(first.payload.notify, true)
  assert.equal(historical.payload.notify, false)
  assert.equal(first.payload.tracking.externalId, first.externalId)
  assert.deepEqual(first.payload.data.formations, [{
    source: 'ecoles_partenaires',
    reference: 'formation-7',
    title: 'Bachelor communication',
    campus: 'Paris'
  }])
  assert.equal(JSON.stringify(first.payload).includes('Ne jamais envoyer'), false)
  assert.equal('answers' in first.payload, false)
  assert.equal('age' in first.payload, false)
  assert.equal('budget' in first.payload, false)
  await assert.rejects(sendGrimpLead({
    token: 'a-valid-grimp-fixture-token',
    payload: first.payload,
    fetchImpl: async () => new Response(JSON.stringify({ code: 'grimp' }), { status: 422 })
  }), /Grimp refuse la formation/)
  const sent = await sendGrimpLead({
    token: 'a-valid-grimp-fixture-token',
    payload: first.payload,
    fetchImpl: async (url, options) => {
      assert.equal(options.method, 'POST')
      assert.equal(url.endsWith('/leads'), true)
      assert.deepEqual(JSON.parse(options.body), first.payload)
      return new Response(JSON.stringify({ id: 'lead-grimp-1', tracking: { status: 'duplicate_ignored' } }), { status: 200 })
    }
  })
  assert.deepEqual(sent, { id: 'lead-grimp-1', status: 'duplicate_ignored' })
  await assert.rejects(sendGrimpLead({
    token: 'a-valid-grimp-fixture-token',
    payload: first.payload,
    fetchImpl: async () => new Response('{}', { status: 429, headers: { 'Retry-After': '7' } })
  }), (error) => error.retryable === true && error.retryAfter === 7 && error.status === 429)
})

test('CRM worker rechecks consent, decrypts only in flight and records an idempotent Grimp delivery', async () => {
  const connection = {
    id: 'connection-grimp',
    company_id: 1,
    provider: 'grimp',
    status: 'active',
    credential_ciphertext: encryptCrmSecret('worker-grimp-token', keyA),
    config: validateGrimpConfig({})
  }
  const delivery = {
    id: 'delivery-grimp',
    company_id: 1,
    connection_id: connection.id,
    lead_key: 'user:worker-lead',
    mode: 'live',
    attempts: 1
  }
  const lead = {
    leadKey: delivery.lead_key,
    prenom: 'Camille',
    nom: 'Martin',
    email: 'camille@example.com',
    telephone: '0612345678',
    revealed: true,
    origin: 'sponsored',
    source: 'questionnaire',
    inscrit_le: '2026-10-01T10:00:00Z',
    actions: []
  }
  const updates = []
  let remoteCalls = 0
  const builder = (table, row) => {
    let single = false
    let update = null
    const instance = {
      select() { return this },
      eq() { return this },
      maybeSingle() { single = true; return this },
      update(values) { update = values; return this },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          if (update) updates.push({ table, update })
          return { data: single ? row : (row ? [row] : []), error: null }
        }).then(resolve, reject)
      }
    }
    return instance
  }
  const db = {
    from(table) {
      if (table === 'school_crm_connections') return builder(table, connection)
      if (table === 'companies') return builder(table, { approved_at: '2026-01-01T00:00:00Z' })
      if (table === 'school_crm_deliveries') return builder(table, delivery)
      throw new Error(`Unexpected table ${table}`)
    },
    async rpc(name) {
      if (name === 'school_claim_crm_deliveries') return { data: [delivery], error: null }
      if (name === 'school_dashboard') return { data: { leads: [lead] }, error: null }
      throw new Error(`Unexpected RPC ${name}`)
    }
  }
  const result = await processSchoolCrmDeliveries(db, {
    encryptionKey: keyA,
    fetchImpl: async (url, options) => {
      remoteCalls++
      assert.equal(url.endsWith('/leads'), true)
      assert.equal(options.headers.Authorization, 'Bearer worker-grimp-token')
      const payload = JSON.parse(options.body)
      assert.match(payload.tracking.externalId, /^zelia:/)
      return new Response(JSON.stringify({ id: 'grimp-delivered', tracking: { status: 'created' } }), { status: 201 })
    }
  })
  assert.equal(result.processed, 1)
  assert.equal(remoteCalls, 1)
  assert.equal(updates.at(-1).table, 'school_crm_deliveries')
  assert.equal(updates.at(-1).update.status, 'delivered')
  assert.equal(updates.at(-1).update.remote_id, 'grimp-delivered')
  lead.revealed = false
  updates.length = 0
  remoteCalls = 0
  const withdrawn = await processSchoolCrmDeliveries(db, {
    encryptionKey: keyA,
    fetchImpl: async () => { remoteCalls++; return new Response('{}', { status: 201 }) }
  })
  assert.equal(withdrawn.processed, 1)
  assert.equal(remoteCalls, 0)
  assert.equal(updates.at(-1).update.status, 'skipped')
  assert.equal(updates.at(-1).update.last_error_code, 'LEAD_NO_LONGER_SHARED')
})

test('Grimp SQL queues only first eligible post-activation reveal and claims safely', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE public.companies(
        id bigint PRIMARY KEY,
        approved_at timestamptz
      );
      CREATE TABLE public.school_lead_reveals(
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        company_id bigint NOT NULL,
        lead_key text NOT NULL
      );
      CREATE FUNCTION public.school_dashboard_rows(p_company bigint)
      RETURNS SETOF jsonb LANGUAGE sql STABLE AS $$
        SELECT *
        FROM (
          VALUES
            (jsonb_build_object('leadKey', 'user:student-1', 'inscrit_le', '2026-10-01T12:00:00Z')),
            (jsonb_build_object('leadKey', 'user:student-2', 'inscrit_le', '2026-10-02T12:00:00Z'))
        ) AS rows(value)
        WHERE p_company = 1;
      $$;
      INSERT INTO companies(id, approved_at) VALUES(1, now()), (2, now());
    `)
    const migration = await readFile(new URL('../database/migration_school_crm_grimp.sql', import.meta.url), 'utf8')
    await db.exec(migration)
    await db.exec(migration)
    await db.exec("INSERT INTO school_lead_reveals(company_id,lead_key) VALUES(1,'user:student-1')")
    const inserted = await db.query(`
      INSERT INTO school_crm_connections(
        company_id, provider, status, credential_ciphertext, config, external_account_id, account_label
      ) VALUES(
        1, 'grimp', 'active', 'encrypted', '{}'::jsonb, 'school-grimp', 'École'
      ) RETURNING id
    `)
    const connectionId = inserted.rows[0].id
    assert.equal((await db.query('SELECT count(*)::int total FROM school_crm_deliveries')).rows[0].total, 0,
      'activation itself must not enqueue historical leads')
    await db.exec("INSERT INTO school_lead_reveals(company_id,lead_key) VALUES(1,'user:student-2')")
    await db.exec("INSERT INTO school_lead_reveals(company_id,lead_key) VALUES(1,'user:student-2')")
    assert.equal((await db.query('SELECT count(*)::int total FROM school_crm_deliveries')).rows[0].total, 1)
    const claim = (await db.query(`SELECT school_claim_crm_deliveries('fixture-worker', 10) result`)).rows[0].result
    assert.equal(claim.length, 1)
    assert.equal(claim[0].status, 'processing')
    assert.equal(claim[0].attempts, 1)
    assert.deepEqual((await db.query(`SELECT school_claim_crm_deliveries('second-worker', 10) result`)).rows[0].result, [])
    await assert.rejects(db.query(
      `SELECT school_crm_save_connection(1, 'grimp', 'new-secret', '{}'::jsonb, 'account', 'École')`,
      []
    ), /CRM_DELIVERY_IN_PROGRESS/)
    await assert.rejects(db.query(`SELECT school_crm_disconnect_connection(1, $1)`, [connectionId]), /CRM_DELIVERY_IN_PROGRESS/)
    await db.exec("UPDATE school_crm_deliveries SET status='delivered', delivered_at=now()")
    const preview = (await db.query(`SELECT school_crm_backfill_preview(1, $1, '2026-10-01', '2026-10-31') result`, [connectionId])).rows[0].result
    assert.deepEqual({ eligible: preview.eligible, newLeads: preview.newLeads, alreadyQueued: preview.alreadyQueued }, {
      eligible: 2, newLeads: 1, alreadyQueued: 1
    })
    const queued = (await db.query(`SELECT school_crm_enqueue_backfill(1, $1, '2026-10-01', '2026-10-31') result`, [connectionId])).rows[0].result
    assert.equal(queued.queued, 1, 'backfill must add only the newly eligible historical reveal')
    await db.exec('SET ROLE authenticated')
    await assert.rejects(db.query('SELECT credential_ciphertext FROM school_crm_connections'), /permission denied/)
    await db.exec('RESET ROLE')
  } finally {
    await db.close()
  }
})
