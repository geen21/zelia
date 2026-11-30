import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import express from 'express'
import { PGlite } from '@electric-sql/pglite'
import { createParentKitRouter, PARENT_KIT_DOWNLOAD_PATH, PARENT_KIT_FILE_NAME } from '../routes/parentKit.js'
import { createAdminRouter } from '../routes/admin.js'
import { createPlatformAdminGuard } from '../middleware/admin.js'

test('parent kit lead API validates fields, upserts by email, sends email, and handles missing migration', async () => {
  const rows = []
  const emails = []
  let dbError = null

  const db = {
    from(table) {
      assert.equal(table, 'parent_kit_leads')
      const state = { filters: {}, updatePayload: null, insertPayload: null }
      return {
        select() { return this },
        eq(column, value) { state.filters[column] = value; return this },
        update(payload) { state.updatePayload = payload; return this },
        insert(payload) { state.insertPayload = payload; return this },
        async maybeSingle() {
          if (dbError) return { data: null, error: dbError }
          const match = rows.find((row) => row.email === state.filters.email) || null
          return { data: match, error: null }
        },
        async single() {
          if (dbError) return { data: null, error: dbError }
          const inserted = { id: `lead-${rows.length + 1}`, ...state.insertPayload }
          rows.push(inserted)
          return { data: inserted, error: null }
        },
        then(resolve) {
          if (dbError) return Promise.resolve({ data: null, error: dbError }).then(resolve)
          if (state.updatePayload) {
            const match = rows.find((row) => row.id === state.filters.id)
            if (match) Object.assign(match, state.updatePayload)
          }
          return Promise.resolve({ data: null, error: null }).then(resolve)
        }
      }
    }
  }

  const app = express()
  app.use(express.json())
  app.use('/api/parents/kit', createParentKitRouter({
    db,
    clientUrl: 'https://zelia.io',
    sendMail: async (payload) => { emails.push(payload); return true }
  }))

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}/api/parents/kit/leads`

  try {
    for (const badPayload of [
      {},
      { firstName: 'Claire', lastName: '', email: 'claire@example.test', phone: '0612345678', consent: true },
      { firstName: 'Claire', lastName: 'Durand', email: 'not-an-email', phone: '0612345678', consent: true },
      { firstName: 'Claire', lastName: 'Durand', email: 'claire@example.test', phone: '', consent: true },
      { firstName: 'Claire', lastName: 'Durand', email: 'claire@example.test', phone: '123', consent: true },
      { firstName: 'Claire', lastName: 'Durand', email: 'claire@example.test', phone: '0612345678', consent: false }
    ]) {
      const response = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(badPayload)
      })
      assert.equal(response.status, 400)
    }

    const created = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName: ' Claire ',
        lastName: ' Durand ',
        email: ' Claire.Durand@Example.Test ',
        phone: ' 06 12 34 56 78 ',
        consent: true
      })
    })
    assert.equal(created.status, 201)
    assert.deepEqual(await created.json(), {
      ok: true,
      downloadUrl: PARENT_KIT_DOWNLOAD_PATH,
      fileName: PARENT_KIT_FILE_NAME,
      emailSent: true
    })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].email, 'claire.durand@example.test')
    assert.equal(rows[0].phone, '06 12 34 56 78')
    assert.equal(rows[0].download_count, 1)
    assert.equal(rows[0].email_sent, true)
    assert.equal(emails.length, 1)
    assert.equal(emails[0].to, 'claire.durand@example.test')
    assert.ok(emails[0].html.includes(`https://zelia.io${PARENT_KIT_DOWNLOAD_PATH}`))

    const updated = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName: 'Claire',
        lastName: 'Durand-Martin',
        email: 'claire.durand@example.test',
        phone: '+33 6 99 88 77 66',
        consent: true
      })
    })
    assert.equal(updated.status, 200)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].download_count, 2)
    assert.equal(rows[0].phone, '+33 6 99 88 77 66')

    dbError = { code: '42P01', message: 'relation "public.parent_kit_leads" does not exist' }
    const missing = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName: 'Claire',
        lastName: 'Durand',
        email: 'autre@example.test',
        phone: '0612345678',
        consent: true
      })
    })
    assert.equal(missing.status, 503)
    assert.equal((await missing.json()).error, 'PARENT_KIT_MIGRATION_REQUIRED')
  } finally {
    server.close()
    await once(server, 'close')
  }
})

test('admin parent-kit-leads list and CSV export enforce access guards and neutralize formula cells', async () => {
  const joris = { id: '11111111-1111-4111-8111-111111111111', email: 'joris.geerdes@21datas.ch' }
  const student = { id: '33333333-3333-4333-8333-333333333333', email: 'student@example.com' }
  const fixtureRows = [
    {
      id: 'lead-1',
      first_name: '=CMD|calc',
      last_name: 'Durand',
      email: 'claire@example.test',
      phone: '+33 6 12 34 56 78',
      marketing_consent: true,
      download_count: 2,
      email_sent: true,
      source: 'parents_page',
      created_at: '2026-11-30T10:00:00Z'
    }
  ]

  const db = {
    from() {
      return {
        select() { return this },
        order() { return this },
        or() { return this },
        range() { return this },
        limit() { return this },
        then(resolve) { return Promise.resolve({ data: fixtureRows, count: fixtureRows.length, error: null }).then(resolve) }
      }
    }
  }

  const tokens = { joris, student }
  const app = express()
  app.use(express.json())
  app.use('/api/admin', createAdminRouter({
    db,
    authenticateToken: (req, res, next) => {
      const user = tokens[req.headers.authorization?.replace('Bearer ', '')]
      if (!user) return res.status(401).json({ error: 'AUTH_REQUIRED' })
      req.user = user
      next()
    },
    requirePlatformAdmin: createPlatformAdminGuard(() => [joris]),
    isProtectedAdmin: (id) => id === joris.id
  }))

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}/api/admin`

  try {
    assert.equal((await fetch(`${base}/parent-kit-leads`)).status, 401)
    assert.equal((await fetch(`${base}/parent-kit-leads`, { headers: { Authorization: 'Bearer student' } })).status, 403)
    const listRes = await fetch(`${base}/parent-kit-leads`, { headers: { Authorization: 'Bearer joris' } })
    assert.equal(listRes.status, 200)
    const list = await listRes.json()
    assert.equal(list.total, 1)
    assert.equal(list.items[0].email, 'claire@example.test')

    const csvRes = await fetch(`${base}/parent-kit-leads/export.csv`, { headers: { Authorization: 'Bearer joris' } })
    assert.equal(csvRes.status, 200)
    assert.match(csvRes.headers.get('content-type') || '', /text\/csv/)
    const csvBuf = Buffer.from(await csvRes.arrayBuffer())
    assert.deepEqual([...csvBuf.subarray(0, 3)], [0xef, 0xbb, 0xbf])
    const csv = csvBuf.subarray(3).toString('utf8')
    assert.ok(csv.startsWith('prenom;nom;email;telephone;consentement;telechargements;email_envoye;source;date\n'))
    assert.ok(csv.includes("'=CMD|calc;Durand;claire@example.test;'+33 6 12 34 56 78;oui;2;oui;parents_page;"))
  } finally {
    server.close()
    await once(server, 'close')
  }
})

test('migration_parent_kit_leads.sql is idempotent, enforces unique lowercase email and private RLS', async () => {
  const db = new PGlite()
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;')
    const sql = await readFile(new URL('../database/migration_parent_kit_leads.sql', import.meta.url), 'utf8')
    await db.exec(sql)
    await db.exec(sql)
    await db.query(
      "INSERT INTO public.parent_kit_leads (first_name, last_name, email, phone, marketing_consent) VALUES ('Claire', 'Durand', 'claire@example.test', '0612345678', true)"
    )
    await assert.rejects(
      db.query(
        "INSERT INTO public.parent_kit_leads (first_name, last_name, email, phone, marketing_consent) VALUES ('Claire', 'Durand', 'CLAIRE@EXAMPLE.TEST', '0612345678', true)"
      ),
      /unique/i
    )
    await db.exec('SET ROLE authenticated')
    await assert.rejects(db.query('SELECT * FROM public.parent_kit_leads'), /permission denied/)
    await db.exec('RESET ROLE')
  } finally {
    await db.close()
  }
})
