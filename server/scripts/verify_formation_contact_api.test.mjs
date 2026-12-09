import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { createFormationRequestRouter } from '../routes/formationRequests.js'

test('contact API handles native forms, verifies payloads and only notifies a confirmed recipient', async (t) => {
  const calls = []
  const notifications = []
  let conflict = ''
  const db = { async rpc(name, args) {
    calls.push({ name, args })
    if (name === 'formation_request_recipient') return { data: { id: '12', name: 'École exemple' } }
    return conflict ? { error: { code:'23505',message:conflict } }
      : { data: { id:'1',recipient:args.p_recipient } }
  } }
  const app = express()
  app.use(express.json(), express.urlencoded({ extended:false }))
  const options = { db, notify: async (_, notification) => notifications.push(notification) }
  app.use('/formations/:id/request-info', createFormationRequestRouter({ ...options, source:'formation_france' }))
  app.use('/partners/:id/request-info', createFormationRequestRouter({ ...options, source:'ecoles_partenaires' }))
  const server = app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}`
  const fields = { firstName:'Alex',lastName:'Exemple',email:'ALEX@EXAMPLE.COM',message:'Mon message' }
  const json = (path,body) => fetch(`${base}${path}`, { method:'POST',headers:{ 'Content-Type':'application/json' },body:JSON.stringify(body) })
  const national = '/formations/123/request-info'
  const partner = '/partners/99000000-0000-4000-8000-000000000012/request-info'
  const native = await fetch(`${base}${national}`, { method:'POST',body:new URLSearchParams(fields) })
  assert.equal(native.status, 201)
  assert.equal(native.headers.get('cache-control'), 'no-store')
  assert.match(await native.text(), /Demande enregistrée chez Zélia/)
  assert.equal(calls[0].args.p_recipient, null)
  assert.equal(calls[0].args.p_email, 'alex@example.com')
  assert.equal(notifications.length, 0)
  assert.equal((await json(national, { ...fields,email:'invalide' })).status, 400)
  assert.equal((await json(partner, { ...fields,shareWithSchool:true })).status, 400)
  const response = await fetch(`${base}${partner}`)
  assert.deepEqual((await response.json()).schoolRecipient, { id:'12',name:'École exemple' })
  assert.equal((await json(partner, { ...fields,shareWithSchool:true,schoolRecipientId:'12',sharingVersion:'orientation-dossier-v1' })).status, 201)
  assert.deepEqual(notifications, [{ companyId:'12',requestId:'1' }])
  assert.ok(!Object.keys(calls.at(-1).args).some((key) => key.includes('version')))
  for (const code of ['FORMATION_CONTACT_DUPLICATE','FORMATION_RECIPIENT_CHANGED']) {
    conflict = code
    const rejected = await json(national, fields)
    assert.equal(rejected.status, 409)
    assert.equal((await rejected.json()).code, code)
  }
  assert.equal(notifications.length, 1)
})
