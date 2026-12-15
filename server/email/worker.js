import crypto from 'node:crypto'
import { sendBrevoEmail, readBrevoStatus } from './brevo.js'
import { automationTrigger, normalizeEmail, selectionSignature, templateCompatible } from './automations.js'
import { expandEmailRun, latestSelection, markRunExpansionFailure, checkedResult } from './queue.js'
import { createTrackedLink } from './tracking.js'
import { renderAutomationEmail } from './templates/index.js'

const DEFAULT_MAX_ATTEMPTS = 4
const RETRY_SECONDS = [60, 300, 900]

function retryDelay(attempts) {
  return attempts < RETRY_SECONDS.length
    ? RETRY_SECONDS[Math.max(0, attempts - 1)]
    : RETRY_SECONDS.at(-1)
}

async function recordEvent(db, deliveryId, eventType, payload = {}) {
  await checkedResult(
    db.from('email_events').insert({
      delivery_id: deliveryId,
      event_type: eventType,
      payload,
      occurred_at: new Date().toISOString()
    })
  )
}

async function updateDelivery(db, deliveryId, patch) {
  await checkedResult(
    db.from('email_deliveries')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', deliveryId)
  )
}

async function skipDelivery(db, delivery, code, message) {
  const now = new Date().toISOString()
  await updateDelivery(db, delivery.id, {
    status: 'skipped',
    locked_at: null,
    locked_by: null,
    completed_at: now,
    last_error_code: code,
    last_error_message: message
  })
  await recordEvent(db, delivery.id, 'skipped', { code, message })
}

async function isUnsubscribed(db, email) {
  const preference = await checkedResult(
    db.from('email_preferences')
      .select('unsubscribed')
      .eq('email', email)
      .maybeSingle()
  )
  return preference?.unsubscribed === true
}

async function selectionStillCurrent(db, run) {
  if (!['selection_confirmed', 'school_selection'].includes(run?.automationTrigger) || !run?.user_id) return true
  const current = await latestSelection(db, run.user_id)
  const expected = selectionSignature(run.payload)
  return Boolean(expected) && expected === selectionSignature(current)
}

async function trackedSelectionItems(db, delivery, items, purpose, clientUrl) {
  const origin = clientUrl || process.env.CLIENT_URL || 'https://zelia.io'
  return Promise.all((items || []).map(async (item, index) => ({
    ...item,
    url: await createTrackedLink(db, {
      deliveryId: delivery.id,
      purpose,
      label: `${item.id || 'item'}:${index}`,
      targetUrl: item.targetUrl || item.target_url || `${origin}/app/results`,
      clientUrl: origin
    })
  })))
}

async function buildEmailMessage(db, delivery, run, automation, { clientUrl } = {}) {
  const origin = String(clientUrl || process.env.CLIENT_URL || 'https://zelia.io').replace(/\/+$/, '')
  const payload = delivery.payload && typeof delivery.payload === 'object' ? delivery.payload : {}
  const template = automation.template
  const trigger = automationTrigger(automation)
  const renderer = template.renderer
  const unsubscribeUrl = await createTrackedLink(db, {
    deliveryId: delivery.id,
    purpose: 'unsubscribe',
    label: 'global-unsubscribe',
    targetUrl: `${origin}/legal/conditions`,
    clientUrl: origin
  })
  const actionTarget = trigger === 'school_selection'
    ? payload.registrationUrl || `${origin}/espace-ecoles/inscription`
    : trigger === 'user_registered'
      ? `${origin}/app`
      : payload.actionUrl || `${origin}/app/results`
  const actionUrl = await createTrackedLink(db, {
    deliveryId: delivery.id,
    purpose: `${automation.id}:primary`,
    label: 'primary-action',
    targetUrl: actionTarget,
    clientUrl: origin
  })

  if (renderer === 'welcome') {
    return renderAutomationEmail(renderer, {
      automation: template,
      firstName: payload.firstName || '',
      actionUrl,
      unsubscribeUrl
    })
  }
  if (renderer === 'selection_recap') {
    const selections = await trackedSelectionItems(
      db,
      delivery,
      payload.selections || [],
      'selection_recap:selection',
      origin
    )
    const partners = await trackedSelectionItems(
      db,
      delivery,
      payload.partners || [],
      'selection_recap:partner',
      origin
    )
    return renderAutomationEmail(renderer, {
      automation: template,
      firstName: payload.firstName || '',
      selections,
      partners,
      actionUrl,
      unsubscribeUrl
    })
  }
  if (renderer === 'school_lead_invite') {
    return renderAutomationEmail(renderer, {
      automation: template,
      schoolName: payload.schoolName || delivery.recipient_name || '',
      formations: payload.formations || [],
      actionUrl,
      unsubscribeUrl
    })
  }
  return renderAutomationEmail('simple', {
    automation: template,
    firstName: payload.firstName || '',
    body: payload.body || '',
    actionUrl,
    unsubscribeUrl
  })
}

async function finishRunWhenSettled(db, runId) {
  const deliveries = await checkedResult(
    db.from('email_deliveries').select('status').eq('run_id', runId)
  ) || []
  if (!deliveries.length || deliveries.some((item) => ['scheduled', 'processing', 'retry'].includes(item.status))) {
    return
  }
  const status = deliveries.some((item) => item.status === 'failed')
    || deliveries.some((item) => item.status === 'uncertain')
    ? 'failed'
    : deliveries.some((item) => ['sent', 'delivered'].includes(item.status))
      ? 'completed'
      : 'skipped'
  await checkedResult(
    db.from('email_runs').update({
      status,
      locked_at: null,
      locked_by: null,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }).eq('id', runId)
  )
}

async function processDelivery(db, claimed, options) {
  const { delivery, run, automation } = claimed
  const sendEmail = options.sendEmail || sendBrevoEmail
  let providerMessageId = ''
  const trigger = automationTrigger(automation)
  if (!run.user_id && trigger !== 'manual') {
    await skipDelivery(db, delivery, 'USER_UNAVAILABLE', 'Le compte utilisateur déclencheur n’existe plus.')
    await finishRunWhenSettled(db, run.id)
    return { status: 'skipped' }
  }
  const recipient = normalizeEmail(delivery.recipient_email)
  if (!recipient) {
    await skipDelivery(db, delivery, delivery.last_error_code || 'INVALID_EMAIL_RECIPIENT', delivery.last_error_message || 'Adresse destinataire invalide.')
    await finishRunWhenSettled(db, run.id)
    return { status: 'skipped' }
  }
  if (await isUnsubscribed(db, recipient)) {
    await skipDelivery(db, delivery, 'RECIPIENT_UNSUBSCRIBED', 'Le destinataire s’est désinscrit des emails automatiques.')
    await finishRunWhenSettled(db, run.id)
    return { status: 'skipped' }
  }
  if (!(await selectionStillCurrent(db, { ...run, automationTrigger: trigger }))) {
    await skipDelivery(db, delivery, 'SELECTION_CHANGED', 'La sélection utilisateur a changé avant l’envoi.')
    await finishRunWhenSettled(db, run.id)
    return { status: 'skipped' }
  }

  try {
    if (!templateCompatible(trigger, automation.template?.renderer)) {
      await skipDelivery(db, delivery, 'TEMPLATE_TRIGGER_MISMATCH', 'Le modèle choisi est incompatible avec ce déclencheur.')
      await finishRunWhenSettled(db, run.id)
      return { status: 'skipped' }
    }
    const payload = delivery.payload && typeof delivery.payload === 'object' ? delivery.payload : {}
    if (payload.partnerWarning) {
      await recordEvent(db, delivery.id, 'partner_recommendations_unavailable', payload.partnerWarning)
    }
    const message = await buildEmailMessage(db, delivery, run, automation, options)
    const authorized = await checkedResult(db.rpc('email_begin_dispatch', {
      p_delivery: delivery.id, p_worker: delivery.locked_by
    }))
    if (!authorized) return { status: 'deferred' }
    const response = await sendEmail({
      to: recipient,
      subject: message.subject,
      html: message.html,
      text: message.text,
      idempotencyKey: delivery.idempotency_key,
      tags: ['zelia', `automation:${automation.id}`]
    }, options)
    providerMessageId = response.messageId
    const sentAt = new Date().toISOString()
    await updateDelivery(db, delivery.id, {
      status: 'sent',
      provider_message_id: response.messageId,
      sent_at: sentAt,
      locked_at: null,
      locked_by: null,
      last_error_code: null,
      last_error_message: null
    })
    await recordEvent(db, delivery.id, 'accepted', {
      providerMessageId: response.messageId,
      automationId: automation.id
    })
    await finishRunWhenSettled(db, run.id)
    return { status: 'sent', messageId: response.messageId }
  } catch (error) {
    const ambiguous = Boolean(error?.ambiguous || providerMessageId)
    const canRetry = !ambiguous && Boolean(error?.retryable) && delivery.attempts < (options.maxAttempts || DEFAULT_MAX_ATTEMPTS)
    const now = new Date()
    await updateDelivery(db, delivery.id, {
      status: ambiguous ? 'uncertain' : canRetry ? 'retry' : 'failed',
      due_at: canRetry ? new Date(now.getTime() + retryDelay(delivery.attempts) * 1000).toISOString() : delivery.due_at,
      locked_at: null,
      locked_by: null,
      completed_at: canRetry ? null : now.toISOString(),
      last_error_code: String(error?.code || 'EMAIL_DELIVERY_FAILED').slice(0, 120),
      last_error_message: String(error?.message || 'Échec de l’envoi email.').slice(0, 500)
    })
    await recordEvent(db, delivery.id, ambiguous ? 'uncertain' : canRetry ? 'retry_scheduled' : 'failed', {
      code: String(error?.code || 'EMAIL_DELIVERY_FAILED'),
      message: String(error?.message || '').slice(0, 500)
    })
    await finishRunWhenSettled(db, run.id)
    if (!canRetry) console.error('Email automation delivery failed:', error.code || error.message)
    return { status: ambiguous ? 'uncertain' : canRetry ? 'retry' : 'failed' }
  }
}

export async function processEmailAutomationRuns(db, options = {}) {
  if (!db) return { processed: 0 }
  await checkedResult(db.rpc('email_reschedule_outside_window'))
  await checkedResult(db.rpc('email_reconcile_welcome'))
  const worker = options.workerId || `email-runs-${process.pid}-${crypto.randomBytes(3).toString('hex')}`
  const runs = await checkedResult(db.rpc('email_claim_runs', {
    p_worker: worker,
    p_limit: options.runLimit || 8
  })) || []
  for (const claimed of runs) {
    try {
      await expandEmailRun(db, claimed, options)
    } catch (error) {
      await markRunExpansionFailure(db, claimed.run, error)
      console.error('Email automation run expansion failed:', error.code || error.message)
    }
  }
  return { processed: runs.length }
}

export async function processEmailAutomationDeliveries(db, options = {}) {
  if (!db) return { processed: 0 }
  const worker = options.workerId || `email-deliveries-${process.pid}-${crypto.randomBytes(3).toString('hex')}`
  const deliveries = await checkedResult(db.rpc('email_claim_deliveries', {
    p_worker: worker,
    p_limit: options.deliveryLimit || 6
  })) || []
  for (const claimed of deliveries) await processDelivery(db, claimed, options)
  return { processed: deliveries.length }
}

export function startEmailAutomationWorker(db, options = {}) {
  const environment = options.environment || process.env
  const provider = readBrevoStatus(environment)
  if (!db) return { started: false, stop() {}, reason: 'EMAIL_DATABASE_UNAVAILABLE' }
  if (!provider.configured) return { started: false, stop() {}, reason: 'BREVO_CONFIGURATION_REQUIRED', missing: provider.missing }
  const intervalMs = Number(options.intervalMs || process.env.EMAIL_AUTOMATION_POLL_MS || 5000)
  let running = false
  let stopped = false
  let studioReady = false
  const timer = setInterval(async () => {
    if (stopped || running) return
    running = true
    try {
      if (!studioReady) {
        await checkedResult(db.from('email_runs').select('template_snapshot', { head: true }).limit(1))
        studioReady = true
      }
      await processEmailAutomationRuns(db, { ...options, environment })
      await processEmailAutomationDeliveries(db, { ...options, environment })
    } catch (error) {
      if (['PGRST202', 'PGRST205', '42P01', '42703', '42883'].includes(error.code)) {
        stopped = true
        clearInterval(timer)
        console.error('Email automation worker disabled: apply migration_email_automations.sql then migration_email_studio.sql.')
      } else {
        console.error('Email automation worker failed:', error.code || error.message)
      }
    } finally {
      running = false
    }
  }, intervalMs)
  timer.unref?.()
  return {
    started: true,
    stop() {
      stopped = true
      clearInterval(timer)
    }
  }
}

export { buildEmailMessage, processDelivery }
