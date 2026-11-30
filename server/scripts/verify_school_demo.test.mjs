import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import express from 'express'
import { PGlite } from '@electric-sql/pglite'
import { createSchoolDemoHandler } from '../routes/schoolDemo.js'

test('POST /api/school-portal/demo validates input, emails Nicolas with replyTo, and survives missing optional table', async () => {
  const sent = []
  let dbError = { code: '42P01', message: 'relation "public.school_demo_requests" does not exist' }
  const db = {
    from() {
      return {
        async insert() {
          return { error: dbError }
        }
      }
    }
  }

  const app = express()
  app.use(express.json())
  app.post('/api/school-portal/demo', createSchoolDemoHandler({
    db,
    notifyEmail: 'nicolas.wiegele@zelia.io',
    sendMail: async (payload) => { sent.push(payload); return true }
  }))

  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = `http://127.0.0.1:${server.address().port}/api/school-portal/demo`

  try {
    for (const bad of [
      {},
      { schoolName: 'ECV', firstName: 'Camille', lastName: '', email: 'c@ecv.fr' },
      { schoolName: 'ECV', firstName: 'Camille', lastName: 'Martin', email: 'bad-email' },
      { schoolName: 'ECV', firstName: 'Camille', lastName: 'Martin', email: 'c@ecv.fr', phone: '12' }
    ]) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bad)
      })
      assert.equal(res.status, 400)
    }

    const okRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolName: 'École Numérique',
        firstName: 'Camille',
        lastName: 'Martin',
        email: 'Camille@Ecole.fr',
        phone: '06 12 34 56 78',
        message: 'Démo 3 campus'
      })
    })
    assert.equal(okRes.status, 201)
    const body = await okRes.json()
    assert.equal(body.ok, true)
    assert.equal(body.emailSent, true)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].to, 'nicolas.wiegele@zelia.io')
    assert.equal(sent[0].replyTo, 'camille@ecole.fr')
    assert.match(sent[0].subject, /École Numérique/)
    assert.match(sent[0].html, /Camille Martin/)
    assert.match(sent[0].html, /Démo 3 campus/)
  } finally {
    server.close()
    await once(server, 'close')
  }
})

test('migration_school_demo_requests.sql is idempotent and enforces private RLS', async () => {
  const db = new PGlite()
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;')
    const sql = await readFile(new URL('../database/migration_school_demo_requests.sql', import.meta.url), 'utf8')
    await db.exec(sql)
    await db.exec(sql)
    await db.query(
      "INSERT INTO public.school_demo_requests (school_name, contact_first_name, contact_last_name, email) VALUES ('ECV', 'Camille', 'Martin', 'c@ecv.fr')"
    )
    await db.exec('SET ROLE authenticated')
    await assert.rejects(db.query('SELECT * FROM public.school_demo_requests'), /permission denied/)
    await db.exec('RESET ROLE')
  } finally {
    await db.close()
  }
})
