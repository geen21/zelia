import crypto from 'node:crypto'
import express from 'express'
import { normalizeEmail } from './automations.js'
import { escapeHtml } from '../utils/emailTemplates.js'

const EMAIL_EVENTS = new Set([
  'accepted',
  'sent',
  'delivered',
  'opened',
  'clicked',
  'link_clicked',
  'hard_bounce',
  'soft_bounce',
  'blocked',
  'spam',
  'invalid_email',
  'deferred',
  'unsubscribed'
])

function safeTargetUrl(value, clientUrl) {
  try {
    const target = new URL(String(value || ''), String(clientUrl || 'https://zelia.io'))
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) return ''
    return target.href
  } catch {
    return ''
  }
}

async function checked(result) {
  const response = await result
  if (response.error) throw response.error
  return response.data
}

async function existingTrackedLink(db, { deliveryId, purpose, label }) {
  return checked(
    db.from('email_tracked_links')
      .select('id,token,target_url')
      .eq('delivery_id', deliveryId)
      .eq('purpose', purpose)
      .eq('label', label)
      .maybeSingle()
  )
}

export async function createTrackedLink(
  db,
  { deliveryId, purpose, label, targetUrl, clientUrl = process.env.CLIENT_URL }
) {
  const safeTarget = safeTargetUrl(targetUrl, clientUrl)
  if (!safeTarget) {
    throw Object.assign(new Error('Destination email invalide.'), { code: 'INVALID_EMAIL_LINK_TARGET' })
  }
  const normalizedLabel = String(label || purpose).slice(0, 240)
  const existing = await existingTrackedLink(db, { deliveryId, purpose, label: normalizedLabel })
  const token = existing?.token || crypto.randomBytes(24).toString('base64url')
  if (!existing) {
    await checked(
      db.from('email_tracked_links')
        .insert({
          delivery_id: deliveryId,
          token,
          purpose,
          label: normalizedLabel,
          target_url: safeTarget
        })
    )
  }
  const origin = String(clientUrl || 'https://zelia.io').replace(/\/+$/, '')
  const route = purpose === 'unsubscribe' ? 'unsubscribe' : 'c'
  return `${origin}/api/email/${route}/${encodeURIComponent(token)}`
}

function tokensEqual(actual, expected) {
  const left = Buffer.from(String(actual || ''))
  const right = Buffer.from(String(expected || ''))
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right)
}

export function createEmailWebhookTokenGuard(environment = process.env) {
  return (req, res, next) => {
    if (!tokensEqual(req.params.token, environment.BREVO_WEBHOOK_TOKEN)) {
      return res.status(401).json({ error: 'INVALID_WEBHOOK_TOKEN' })
    }
    next()
  }
}

function statusPage({ title, message, success = true }) {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · Zélia</title></head>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#fbf8f3;color:#15151b;font-family:Arial,Helvetica,sans-serif;padding:24px">
<main style="width:min(520px,100%);background:#fff;border:2px solid #25252c;border-radius:20px;box-shadow:6px 6px 0 #15151b;padding:32px">
<div style="font-size:28px;font-weight:800">Zélia<span style="color:#f68fff">.</span></div>
<h1 style="margin:28px 0 12px;font-size:26px">${escapeHtml(title)}</h1>
<p style="margin:0;color:#505663;line-height:1.6">${escapeHtml(message)}</p>
${success ? '<div style="display:inline-block;margin-top:24px;padding:8px 12px;border:2px solid #15151b;border-radius:999px;background:#c1ff72;font-weight:700">C’est fait.</div>' : ''}
</main></body></html>`
}

function providerEventId(body, type) {
  return String(
    body.id
    || body.event_id
    || body.eventId
    || body.uuid
    || `${body.messageId || body['message-id'] || body.email || 'unknown'}:${type}:${body.date || body.ts || body.timestamp || Date.now()}`
  ).slice(0, 240)
}

function providerOccurredAt(value) {
  if (value == null || value === '') return new Date().toISOString()
  const number = Number(value)
  if (Number.isFinite(number) && `${value}`.trim().match(/^\d+$/)) {
    const date = new Date(number < 10_000_000_000 ? number * 1000 : number)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function normalizeProviderEvent(raw) {
  const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const rawType = String(body.event || body.type || body.name || '').trim().toLowerCase().replace(/-/g, '_')
  const aliases = {
    click: 'clicked',
    unique_click: 'clicked',
    bounce: 'hard_bounce',
    blocked_email: 'blocked',
    opened: 'opened',
    open: 'opened'
  }
  const eventType = aliases[rawType] || rawType
  return {
    body,
    eventType: EMAIL_EVENTS.has(eventType) ? eventType : '',
    messageId: String(body.messageId || body.message_id || body['message-id'] || '').trim(),
    email: normalizeEmail(body.email || body.recipient || body.to),
    providerId: providerEventId(body, eventType || rawType),
    occurredAt: providerOccurredAt(body.date || body.timestamp || body.ts || body.time)
  }
}

async function storeProviderEvent(db, raw) {
  const event = normalizeProviderEvent(raw)
  if (!event.eventType || !event.messageId) {
    return { ignored: true, reason: 'INVALID_BREVO_EVENT' }
  }
  const delivery = await checked(
    db.from('email_deliveries')
      .select('id,recipient_email,status')
      .eq('provider_message_id', event.messageId)
      .limit(1)
      .maybeSingle()
  )
  if (!delivery) return { ignored: true, reason: 'EMAIL_DELIVERY_NOT_FOUND' }

  const { error: insertError } = await db.from('email_events').insert({
    delivery_id: delivery.id,
    event_type: event.eventType,
    provider_event_id: event.providerId,
    payload: {
      event: event.eventType,
      email: event.email || undefined,
      reason: event.body.reason ? String(event.body.reason).slice(0, 500) : undefined,
      subject: event.body.subject ? String(event.body.subject).slice(0, 180) : undefined
    },
    occurred_at: event.occurredAt
  })
  if (insertError && insertError.code !== '23505') throw insertError

  const failure = ['hard_bounce', 'soft_bounce', 'blocked', 'spam', 'invalid_email'].includes(event.eventType)
  const update = {
    last_provider_event: event.eventType,
    last_provider_event_at: event.occurredAt,
    updated_at: new Date().toISOString()
  }
  if (event.eventType === 'delivered') {
    update.status = 'delivered'
    update.completed_at = event.occurredAt
  } else if (failure) {
    update.status = 'failed'
    update.completed_at = event.occurredAt
    update.last_error_code = `BREVO_${event.eventType.toUpperCase()}`
    update.last_error_message = String(event.body.reason || 'Brevo a rejeté cet email.').slice(0, 500)
  }
  await checked(db.from('email_deliveries').update(update).eq('id', delivery.id))

  const recipientEmail = normalizeEmail(delivery.recipient_email)
  if (event.eventType === 'unsubscribed' && recipientEmail) {
    await checked(
      db.from('email_preferences').upsert({
        email: recipientEmail,
        unsubscribed: true,
        unsubscribed_at: event.occurredAt,
        source: 'brevo_webhook',
        updated_at: new Date().toISOString()
      }, { onConflict: 'email' })
    )
  }
  return { deliveryId: delivery.id, eventType: event.eventType }
}

export function createEmailPublicRouter({ db, environment = process.env } = {}) {
  const router = express.Router()

  router.get('/c/:token', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (!db) return res.status(503).type('html').send(statusPage({
      title: 'Lien temporairement indisponible',
      message: 'Le service de suivi Zélia est momentanément indisponible.',
      success: false
    }))
    try {
      const result = await checked(db.rpc('email_record_tracked_click', { p_token: req.params.token }))
      if (!result?.targetUrl || !safeTargetUrl(result.targetUrl, environment.CLIENT_URL)) {
        return res.status(404).type('html').send(statusPage({
          title: 'Lien introuvable',
          message: 'Ce lien est expiré ou n’est plus disponible.',
          success: false
        }))
      }
      return res.redirect(302, safeTargetUrl(result.targetUrl, environment.CLIENT_URL))
    } catch (error) {
      console.error('Email click tracking failed:', error.code || error.message)
      return res.status(500).type('html').send(statusPage({
        title: 'Lien indisponible',
        message: 'Impossible d’ouvrir ce lien pour le moment.',
        success: false
      }))
    }
  })

  router.get('/unsubscribe/:token', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (!db) return res.status(503).type('html').send(statusPage({
      title: 'Désinscription indisponible',
      message: 'Le service est momentanément indisponible. Réessayez plus tard.',
      success: false
    }))
    try {
      const result = await checked(db.rpc('email_record_unsubscribe', { p_token: req.params.token }))
      if (!result) {
        return res.status(404).type('html').send(statusPage({
          title: 'Lien introuvable',
          message: 'Ce lien de désinscription est expiré ou invalide.',
          success: false
        }))
      }
      return res.status(200).type('html').send(statusPage({
        title: 'Désinscription confirmée',
        message: 'Vous ne recevrez plus les emails automatiques de Zélia.'
      }))
    } catch (error) {
      console.error('Email unsubscribe failed:', error.code || error.message)
      return res.status(500).type('html').send(statusPage({
        title: 'Désinscription impossible',
        message: 'Impossible de traiter votre demande pour le moment.',
        success: false
      }))
    }
  })

  router.post('/webhooks/brevo/:token', async (req, res) => {
    if (!tokensEqual(req.params.token, environment.BREVO_WEBHOOK_TOKEN)) {
      return res.status(401).json({ error: 'INVALID_WEBHOOK_TOKEN' })
    }
    if (!db) return res.status(503).json({ error: 'EMAIL_SERVICE_UNAVAILABLE' })
    try {
      const events = Array.isArray(req.body) ? req.body : [req.body]
      const results = []
      for (const event of events.slice(0, 100)) await storeProviderEvent(db, event).then((result) => results.push(result))
      return res.status(202).json({ received: results.length, ignored: results.filter((item) => item.ignored).length })
    } catch (error) {
      console.error('Brevo webhook failed:', error.code || error.message)
      return res.status(500).json({ error: 'WEBHOOK_PROCESSING_FAILED' })
    }
  })

  return router
}

export { normalizeProviderEvent, storeProviderEvent }
