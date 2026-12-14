import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyTurnstileToken } from '../utils/turnstile.js'

test('Turnstile verification rejects missing configuration and tokens explicitly', async () => {
  assert.deepEqual(await verifyTurnstileToken({ token: 'token', secretKey: '' }), {
    ok: false, status: 503, code: 'CAPTCHA_UNAVAILABLE'
  })
  assert.deepEqual(await verifyTurnstileToken({ token: '', secretKey: 'secret' }), {
    ok: false, status: 400, code: 'CAPTCHA_REQUIRED'
  })
})

test('Turnstile verification accepts a matching registration response', async () => {
  let request
  const result = await verifyTurnstileToken({
    token: 'captcha-token',
    remoteIp: '192.0.2.10',
    expectedAction: 'register',
    expectedHostname: 'zelia.io',
    secretKey: 'turnstile-secret',
    fetchImpl: async (url, options) => {
      request = { url, options, form: new URLSearchParams(options.body) }
      return Response.json({ success: true, action: 'register', hostname: 'zelia.io' })
    }
  })

  assert.deepEqual(result, { ok: true, hostname: 'zelia.io', action: 'register' })
  assert.equal(request.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
  assert.equal(request.options.method, 'POST')
  assert.equal(request.form.get('secret'), 'turnstile-secret')
  assert.equal(request.form.get('response'), 'captcha-token')
  assert.equal(request.form.get('remoteip'), '192.0.2.10')
})

test('Turnstile verification rejects wrong action and host, provider rejection and outages', async () => {
  const common = { token: 'token', secretKey: 'secret', expectedAction: 'register', expectedHostname: 'zelia.io' }
  assert.equal((await verifyTurnstileToken({
    ...common,
    fetchImpl: async () => Response.json({ success: true, action: 'login', hostname: 'zelia.io' })
  })).code, 'CAPTCHA_ACTION_MISMATCH')
  assert.equal((await verifyTurnstileToken({
    ...common,
    fetchImpl: async () => Response.json({ success: true, action: 'register', hostname: 'example.test' })
  })).code, 'CAPTCHA_HOST_MISMATCH')
  assert.equal((await verifyTurnstileToken({
    ...common,
    fetchImpl: async () => Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] })
  })).code, 'CAPTCHA_REJECTED')
  assert.equal((await verifyTurnstileToken({
    ...common,
    fetchImpl: async () => new Response('', { status: 502 })
  })).code, 'CAPTCHA_UNAVAILABLE')
  assert.equal((await verifyTurnstileToken({
    ...common,
    fetchImpl: async () => { throw new DOMException('timeout', 'AbortError') }
  })).code, 'CAPTCHA_UNAVAILABLE')
})
