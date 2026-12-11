import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import express from 'express'
import { PGlite } from '@electric-sql/pglite'
import { renderCallbackCalendar, createOrientationCallbacksRouter } from '../routes/orientationCallbacks.js'
import { createAdminRouter } from '../routes/admin.js'

const first = '00000000-0000-4000-8000-000000000001'
const second = '00000000-0000-4000-8000-000000000002'

test('callback seats, DST, admin transitions, and access are enforced in PostgreSQL', async (t) => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    INSERT INTO auth.users VALUES('${first}'),('${second}');
    CREATE TABLE public.user_results(user_id uuid,questionnaire_type text);
    CREATE TABLE public.backoffice_audit(actor_id uuid,action text,resource_type text,resource_id text,reason text,changed_fields text[]);
    INSERT INTO user_results VALUES('${first}','inscription'),('${second}','inscription');
  `)
  const migration = await readFile(new URL('../database/migration_orientation_callbacks.sql', import.meta.url), 'utf8')
  await db.exec(migration)
  await db.exec(migration)
  const year = new Date().getUTCFullYear() + 1
  const publish = async (local) => (await db.query('SELECT backoffice_publish_callback($1,$2) id', [first, `${year}-${local}`])).rows[0].id
  const slot = await publish('06-10T10:30')
  await assert.rejects(publish('06-10T10:45'), /CALLBACK_SLOT_OVERLAP/)
  const otherSlot = await publish('06-10T10:50')
  const march = 31 - new Date(Date.UTC(year, 2, 31)).getUTCDay()
  const october = 31 - new Date(Date.UTC(year, 9, 31)).getUTCDay()
  await assert.rejects(publish(`03-${march}T02:30`), /INVALID_CALLBACK_LOCAL_TIME/)
  await assert.rejects(publish(`10-${october}T02:30`), /INVALID_CALLBACK_LOCAL_TIME/)

  const book = async (user, chosen) => (await db.query("SELECT orientation_book_callback($1,$2,'0612345678') item", [user, chosen])).rows[0].item
  const result = await Promise.allSettled([book(first, slot), book(second, slot)])
  assert.equal(result.filter(({ status }) => status === 'fulfilled').length, 1)
  assert.match(result.find(({ status }) => status === 'rejected').reason.message, /CALLBACK_SLOT_UNAVAILABLE/)
  const winner = result[0].status === 'fulfilled' ? first : second
  assert.equal((await book(winner, slot)).id, slot, 'Retrying the same confirmation is idempotent')
  assert.equal(new Date((await book(winner, slot)).starts_at).toISOString(), `${year}-06-10T08:30:00.000Z`)
  await assert.rejects(book(winner, otherSlot), /CALLBACK_ALREADY_BOOKED/)
  await assert.rejects(db.query("SELECT backoffice_change_callback($1,$2,'open','cancelled','Fixture annulation')", [first, slot]), /CALLBACK_STATUS_CONFLICT/)
  await db.query("SELECT backoffice_change_callback($1,$2,'booked','cancelled','Fixture annulation')", [first, slot])
  assert.equal((await book(winner, otherSlot)).id, otherSlot)
  assert.equal((await db.query("SELECT count(*)::int count FROM backoffice_audit WHERE resource_type='orientation_callback'")).rows[0].count, 3)
  await db.exec('SET ROLE authenticated')
  await assert.rejects(db.query('SELECT phone FROM orientation_callback_slots'), /permission denied/)
  await assert.rejects(book(first, slot), /permission denied/)
  await db.exec('RESET ROLE')
})

test('only the booking owner can download an ICS with a reminder and no contact data', async (t) => {
  const starts = '2099-06-10T08:30:00Z'
  const slot = '00000000-0000-4000-8000-000000000010'
  const db = {
    from() {
      const conditions = {}
      return {
        select(fields) { assert.equal(fields, 'id,starts_at'); return this },
        gt() { return this },
        eq(key, value) { conditions[key] = value; return this },
        maybeSingle: async () => ({ data: conditions.user_id === first && conditions.id === slot ? { id: slot, starts_at: starts } : null })
      }
    }
  }
  const app = express()
  app.use(createOrientationCallbacksRouter({
    db, authenticateToken(req, res, next) { req.user = { id: req.get('x-fixture-user') }; next() }
  }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const url = `http://127.0.0.1:${server.address().port}/${slot}/calendar.ics`
  assert.equal((await fetch(url, { headers: { 'x-fixture-user': second } })).status, 404)
  const response = await fetch(url, { headers: { 'x-fixture-user': first } })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /text\/calendar/)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.match(await response.text(), /DTSTART:20990610T083000Z\r\nDTEND:20990610T085000Z[\s\S]*BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15M/)
  assert.doesNotMatch(renderCallbackCalendar({ id: slot, starts_at: starts, phone: '0612345678' }), /0612345678/)
})

test('the advisor can use a private booking number or reuse the partner number without exposing it', async (t) => {
  const phone = '06 11 22 33 44'
  const slot = { id: '00000000-0000-4000-8000-000000000010', starts_at: '2099-06-10T08:30:00Z' }
  const saved = []
  const app = express()
  app.use(express.json())
  app.use(createOrientationCallbacksRouter({
    db: {
      from() {
        return {
          select() { return this }, gt() { return this }, eq() { return this }, order() { return this },
          limit() { return this }, maybeSingle: async () => ({ data: null }),
          then(resolve) { return Promise.resolve({ data: [slot] }).then(resolve) }
        }
      },
      async rpc(name, args) {
        if (name === 'school_orientation_recontact_phone') return { data: args.p_user === first ? phone : null }
        assert.equal(name, 'orientation_book_callback')
        saved.push(args)
        return { data: slot }
      }
    },
    authenticateToken(req, res, next) { req.user = { id: req.get('x-fixture-user') }; next() }
  }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }))
  const request = (user, body) => fetch(`http://127.0.0.1:${server.address().port}`, {
    method: body ? 'POST' : 'GET', headers: { 'x-fixture-user': user, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  const response = await request(first)
  assert.deepEqual(await response.json(), { slots: [slot], booking: null, canReusePhone: true })
  assert.deepEqual(await (await request(second)).json(), { slots: [slot], booking: null, canReusePhone: false })
  const missing = await request(second, { slotId: slot.id })
  assert.equal(missing.status, 400)
  assert.equal((await missing.json()).code, 'CALLBACK_PHONE_REQUIRED')
  for (const invalid of ['abc', '', null, 612345678]) {
    assert.equal((await request(second, { slotId: slot.id, phone: invalid })).status, 400)
  }
  assert.deepEqual(saved, [], 'Invalid numbers do not reserve a slot.')
  const privateNumber = await request(second, { slotId: slot.id, phone: ' 07 11  22 33 44 ' })
  assert.equal(privateNumber.status, 201)
  assert.deepEqual(await privateNumber.json(), { booking: slot })
  assert.equal((await request(first, { slotId: slot.id })).status, 201)
  assert.deepEqual(saved, [
    { p_user: second, p_slot: slot.id, p_phone: '07 11 22 33 44' },
    { p_user: first, p_slot: slot.id, p_phone: phone }
  ], 'Only the booking RPC receives the number; no school selection or profile is written.')
})

test('the back-office slot list names each student so the advisor knows who to invite', async (t) => {
  const slot = (suffix, status, user, startsAt) => ({
    id: `00000000-0000-4000-8000-0000000000${suffix}`, starts_at: startsAt, status, user_id: user,
    phone: user ? '+33688715250' : null, booked_at: user ? '2099-12-10T12:58:00Z' : null, created_at: '2099-12-01T09:00:00Z'
  })
  const rows = [
    slot('21', 'booked', first, '2099-12-15T13:00:00Z'), slot('22', 'cancelled', first, '2099-12-14T13:00:00Z'),
    slot('23', 'completed', second, '2099-12-13T13:00:00Z'), slot('24', 'open', null, '2099-12-16T13:00:00Z')
  ]
  const reads = []
  const lookups = []
  let lookupError = null
  const db = {
    from(table) {
      const read = { table, filters: [] }
      reads.push(read)
      return {
        select(fields) { read.fields = fields; return this },
        in(field, values) { read.filters.push([field, values]); return this },
        gt() { return this }, eq() { return this }, ilike() { return this }, order() { return this }, range() { return this },
        then: (resolve) => Promise.resolve(table === 'profiles'
          ? { data: [{ id: first, first_name: 'Camille', last_name: 'Martin' }], error: null }
          : { data: rows, count: rows.length, error: null }).then(resolve)
      }
    },
    auth: {
      admin: {
        async getUserById(id) {
          lookups.push(id)
          return lookupError ? { data: { user: null }, error: lookupError }
            : { data: { user: { id, email: id === first ? 'camille@example.com' : 'eleve@example.com' } }, error: null }
        }
      }
    }
  }
  const app = express()
  app.use(createAdminRouter({
    db, authenticateToken(req, res, next) { req.user = { id: first }; next() },
    requirePlatformAdmin(req, res, next) { next() }, isProtectedAdmin: () => false
  }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }))
  const list = () => fetch(`http://127.0.0.1:${server.address().port}/orientation-callbacks?status=all`)

  const response = await list()
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).items, [
    { ...rows[0], first_name: 'Camille', last_name: 'Martin', email: 'camille@example.com' },
    { ...rows[1], first_name: 'Camille', last_name: 'Martin', email: 'camille@example.com' },
    { ...rows[2], first_name: null, last_name: null, email: 'eleve@example.com' },
    rows[3]
  ], 'Booked slots carry the student identity; a student without a profile still has an email; open slots stay anonymous.')
  assert.deepEqual(lookups, [first, second], 'One Auth lookup per student, not per slot.')
  assert.deepEqual(reads.filter(({ table }) => table === 'profiles').map(({ fields, filters }) => ({ fields, filters })),
    [{ fields: 'id,first_name,last_name', filters: [['id', [first, second]]] }], 'Only names are read from profiles.')

  t.mock.method(console, 'error', () => {})
  lookupError = { status: 404, message: 'User not found' }
  const failed = await list()
  assert.equal(failed.status, 500, 'A failed lookup never returns a list missing its student or a misleading 404.')
})
