const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function splitSender(value) {
  const text = String(value || '').trim()
  const match = text.match(/^(.*?)\s*<([^>]+)>$/)
  return match
    ? { name: match[1].trim(), email: match[2].trim() }
    : { name: '', email: text }
}

function senderFromEnvironment(environment) {
  const configured = splitSender(environment.BREVO_SENDER_EMAIL || '')
  return {
    email: String(environment.BREVO_SENDER_EMAIL && !environment.BREVO_SENDER_EMAIL.includes('<')
      ? environment.BREVO_SENDER_EMAIL
      : configured.email).trim(),
    name: String(environment.BREVO_SENDER_NAME || configured.name || 'Zélia').trim()
  }
}

export function readBrevoStatus(environment = process.env) {
  const sender = senderFromEnvironment(environment)
  const missing = []
  if (!environment.BREVO_API_KEY?.trim()) missing.push('BREVO_API_KEY')
  if (!EMAIL_RE.test(sender.email)) missing.push('BREVO_SENDER_EMAIL')
  const webhookToken = String(environment.BREVO_WEBHOOK_TOKEN || '').trim()
  if (webhookToken.length < 24 || /replace_with/i.test(webhookToken)) missing.push('BREVO_WEBHOOK_TOKEN')
  return {
    configured: missing.length === 0,
    missing,
    sender
  }
}

export function isBrevoConfigured(environment = process.env) {
  return readBrevoStatus(environment).configured
}

export class BrevoEmailError extends Error {
  constructor(message, { status = 0, code = 'BREVO_DELIVERY_FAILED', retryable = false, ambiguous = false, cause } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'BrevoEmailError'
    this.status = status
    this.code = code
    this.retryable = retryable
    this.ambiguous = ambiguous
  }
}

async function responseBody(response) {
  try {
    return await response.json()
  } catch {
    return null
  }
}

export async function sendBrevoEmail(
  { to, subject, html, text, replyTo, idempotencyKey, tags = [] },
  { fetchImpl = fetch, environment = process.env, timeoutMs = 15000 } = {}
) {
  const status = readBrevoStatus(environment)
  if (!status.configured) {
    throw new BrevoEmailError(
      `Configuration Brevo incomplète : ${status.missing.join(', ')}`,
      { code: 'BREVO_CONFIGURATION_REQUIRED' }
    )
  }
  const recipient = String(to || '').trim().toLowerCase()
  if (!EMAIL_RE.test(recipient)) {
    throw new BrevoEmailError('Adresse destinataire invalide.', { code: 'INVALID_EMAIL_RECIPIENT' })
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(BREVO_ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'api-key': environment.BREVO_API_KEY.trim()
      },
      body: JSON.stringify({
        sender: status.sender,
        to: [{ email: recipient }],
        subject: String(subject || ''),
        htmlContent: String(html || ''),
        ...(text ? { textContent: String(text) } : {}),
        ...(replyTo ? { replyTo: { email: String(replyTo).trim() } } : {}),
        ...(idempotencyKey ? { headers: { 'X-Zelia-Email-Id': idempotencyKey } } : {}),
        ...(Array.isArray(tags) && tags.length ? { tags: tags.map(String).slice(0, 10) } : {})
      }),
      signal: controller.signal
    })
    const body = await responseBody(response)
    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500
      const detail = String(body?.message || body?.code || 'Brevo a refusé l’envoi.').slice(0, 300)
      throw new BrevoEmailError(detail, {
        status: response.status,
        code: retryable ? 'BREVO_TEMPORARY_FAILURE' : `BREVO_HTTP_${response.status}`,
        retryable,
        ambiguous: response.status >= 500
      })
    }
    const messageId = String(body?.messageId || '').trim()
    if (!messageId) {
      throw new BrevoEmailError('Brevo n’a retourné aucun identifiant de message.', {
        status: response.status,
        code: 'BREVO_RESPONSE_INVALID',
        ambiguous: true
      })
    }
    return { messageId, status: response.status }
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new BrevoEmailError('Le délai d’envoi Brevo est dépassé.', {
        code: 'BREVO_TIMEOUT',
        retryable: true,
        ambiguous: true,
        cause: error
      })
    }
    if (error instanceof BrevoEmailError) throw error
    throw new BrevoEmailError('Impossible de joindre Brevo.', {
      code: 'BREVO_NETWORK_ERROR',
      retryable: true,
      ambiguous: true,
      cause: error
    })
  } finally {
    clearTimeout(timeout)
  }
}
