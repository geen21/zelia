const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const DEFAULT_TIMEOUT_MS = 8000

function failure(status, code) {
  return { ok: false, status, code }
}

export async function verifyTurnstileToken({
  token,
  remoteIp = '',
  expectedAction = '',
  expectedHostname = '',
  secretKey = process.env.TURNSTILE_SECRET_KEY,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS
} = {}) {
  if (!secretKey) {
    console.error('TURNSTILE_SECRET_KEY is not configured')
    return failure(503, 'CAPTCHA_UNAVAILABLE')
  }
  if (typeof token !== 'string' || !token.trim()) return failure(400, 'CAPTCHA_REQUIRED')

  const body = new URLSearchParams({
    secret: secretKey,
    response: token.trim()
  })
  if (remoteIp) body.set('remoteip', String(remoteIp))

  let response
  try {
    response = await fetchImpl(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (error) {
    console.error('Turnstile verification request failed', error.name)
    return failure(503, 'CAPTCHA_UNAVAILABLE')
  }
  if (!response.ok) {
    console.error('Turnstile verification unavailable', response.status)
    return failure(503, 'CAPTCHA_UNAVAILABLE')
  }

  let result
  try {
    result = await response.json()
  } catch {
    console.error('Turnstile verification returned invalid JSON')
    return failure(503, 'CAPTCHA_UNAVAILABLE')
  }
  if (!result || result.success !== true) return failure(400, 'CAPTCHA_REJECTED')
  if (expectedAction && result.action !== expectedAction) return failure(400, 'CAPTCHA_ACTION_MISMATCH')
  if (expectedHostname && result.hostname !== expectedHostname) return failure(400, 'CAPTCHA_HOST_MISMATCH')

  return { ok: true, hostname: result.hostname || '', action: result.action || '' }
}
