import {
  activeSelection,
  automationTrigger,
  candidateReference,
  nationalSchoolTargets,
  partnerRecommendations,
  selectedFormationItems,
  selectionSignature
} from './automations.js'
import {
  fetchActivePartnerFormations,
  rankPartnerFormations,
  readFormationMatchingContext
} from '../utils/partnerMatching.js'

export async function checkedResult(result) {
  const response = await result
  if (response.error) throw response.error
  return response.data
}

export async function enqueueWelcomeRun(db, userId) {
  if (!db || !userId) {
    throw Object.assign(new Error('Le service email ne peut pas enregistrer ce run.'), {
      code: 'EMAIL_QUEUE_UNAVAILABLE'
    })
  }
  return checkedResult(db.rpc('email_enqueue_welcome', { p_user: userId }))
}

export async function latestSelection(db, userId) {
  const data = await checkedResult(
    db.from('informations_complementaires')
      .select('answer_text,created_at,id')
      .eq('user_id', userId)
      .eq('question_id', 'orientation_final_selection')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()
  )
  return data?.answer_text || '[]'
}

async function studentIdentity(db, userId) {
  const [profile, accountResult] = await Promise.all([
    checkedResult(db.from('profiles').select('first_name,last_name').eq('id', userId).maybeSingle()),
    db.auth.admin.getUserById(userId)
  ])
  if (accountResult.error) throw accountResult.error
  const account = accountResult.data?.user
  return {
    email: String(account?.email || '').trim().toLowerCase(),
    firstName: String(profile?.first_name || account?.user_metadata?.first_name || '').trim()
  }
}

function deliveryRecord(run, automation, target) {
  const recipientKey = String(target.recipientKey || target.recipientEmail || run.user_id || run.id)
  return {
    run_id: run.id,
    recipient_type: target.recipientType || 'student',
    recipient_email: target.recipientEmail || null,
    recipient_key: recipientKey,
    recipient_name: target.recipientName || null,
    idempotency_key: `zelia:${automation.id}:${run.id}:${target.recipientType || 'student'}:${recipientKey}`,
    payload: target.payload || {},
    status: target.status || 'scheduled',
    due_at: run.due_at,
    completed_at: target.status === 'skipped' ? new Date().toISOString() : null,
    last_error_code: target.code || null,
    last_error_message: target.message || null
  }
}

async function insertDeliveries(db, records) {
  if (!records.length) return
  await checkedResult(
    db.from('email_deliveries')
      .upsert(records, { onConflict: 'idempotency_key', ignoreDuplicates: true })
  )
}

async function finishRun(db, runId, patch) {
  await checkedResult(
    db.from('email_runs')
      .update({
        ...patch,
        locked_at: null,
        locked_by: null,
        updated_at: new Date().toISOString()
      })
      .eq('id', runId)
  )
}

async function expandWelcome(db, run, automation) {
  const payload = run.payload && typeof run.payload === 'object' ? run.payload : {}
  await insertDeliveries(db, [deliveryRecord(run, automation, {
    recipientType: 'student',
    recipientEmail: payload.email,
    recipientName: payload.firstName,
    recipientKey: run.user_id || payload.email,
    payload
  })])
}

async function expandManual(db, run, automation) {
  const payload = run.payload && typeof run.payload === 'object' ? run.payload : {}
  await insertDeliveries(db, [deliveryRecord(run, automation, {
    recipientType: payload.recipientType === 'school' ? 'school' : 'student',
    recipientEmail: payload.email,
    recipientName: payload.firstName || payload.schoolName || payload.recipientName,
    recipientKey: payload.email || run.id,
    payload
  })])
}

async function expandSelectionRecap(db, run, automation, { clientUrl }) {
  const current = await latestSelection(db, run.user_id)
  const expectedSignature = selectionSignature(run.payload)
  const currentSignature = selectionSignature(current)
  if (!expectedSignature || expectedSignature !== currentSignature) {
    await finishRun(db, run.id, {
      status: 'skipped',
      completed_at: new Date().toISOString(),
      last_error_code: 'SELECTION_CHANGED',
      last_error_message: 'La sélection a changé avant l’envoi.'
    })
    return
  }

  const [identity, selections] = await Promise.all([
    studentIdentity(db, run.user_id),
    Promise.resolve(selectedFormationItems(run.payload, clientUrl))
  ])
  let partners = []
  let partnerWarning = null
  try {
    const context = await readFormationMatchingContext(db, run.user_id)
    const formations = await fetchActivePartnerFormations(db, {
      resultsOnly: true,
      department: context.departments
    })
    partners = partnerRecommendations(
      rankPartnerFormations(formations, context),
      run.payload,
      2,
      clientUrl
    )
  } catch (error) {
    partnerWarning = {
      code: String(error?.code || 'PARTNER_RECOMMENDATIONS_UNAVAILABLE'),
      message: String(error?.message || 'Recommandations partenaires indisponibles.')
    }
    console.warn('Email partner recommendations unavailable:', partnerWarning.code)
  }

  await insertDeliveries(db, [deliveryRecord(run, automation, {
    recipientType: 'student',
    recipientEmail: identity.email,
    recipientName: identity.firstName,
    recipientKey: run.user_id || identity.email,
    payload: {
      firstName: identity.firstName,
      selections,
      partners,
      partnerWarning,
      selectionSignature: expectedSignature
    }
  })])
}

async function expandSchoolLead(db, run, automation, { clientUrl }) {
  const current = await latestSelection(db, run.user_id)
  if (selectionSignature(run.payload) !== selectionSignature(current)) {
    await finishRun(db, run.id, {
      status: 'skipped',
      completed_at: new Date().toISOString(),
      last_error_code: 'SELECTION_CHANGED',
      last_error_message: 'La sélection a changé avant la notification école.'
    })
    return
  }

  const candidates = activeSelection(run.payload)
    .filter((candidate) => candidate.sourceTable === 'formation_france')
  const references = [...new Set(candidates.map(candidateReference).filter((reference) => /^\d+$/.test(reference)))]
  if (!references.length) {
    await finishRun(db, run.id, {
      status: 'skipped',
      completed_at: new Date().toISOString(),
      last_error_code: 'NO_NATIONAL_SELECTION',
      last_error_message: 'Aucune formation nationale retenue.'
    })
    return
  }

  const [formations, linked] = await Promise.all([
    checkedResult(
      db.from('formation_france')
        .select('id,nmc,nm,fl,etab_nom,commune,email')
        .in('id', references)
    ),
    checkedResult(
      db.from('school_catalog_links')
        .select('formation_ref')
        .eq('source', 'formation_france')
        .in('formation_ref', references)
    )
  ])
  const targets = nationalSchoolTargets(
    run.payload,
    formations || [],
    new Set((linked || []).map((row) => String(row.formation_ref)))
  )
  const records = targets.valid.map((target) => deliveryRecord(run, automation, {
    recipientType: 'school',
    recipientEmail: target.recipientEmail,
    recipientName: target.recipientName,
    recipientKey: target.recipientKey,
    payload: {
      schoolName: target.recipientName,
      formations: target.formations,
      registrationUrl: new URL('/espace-ecoles/inscription', clientUrl || 'https://zelia.io').href
    }
  }))
  records.push(...targets.skipped.map((target) => deliveryRecord(run, automation, {
    recipientType: 'school',
    recipientName: target.recipientName,
    recipientKey: target.recipientKey,
    status: 'skipped',
    code: target.code,
    message: target.message,
    payload: { schoolName: target.recipientName }
  })))

  await insertDeliveries(db, records)
}

export async function expandEmailRun(db, claimed, options = {}) {
  const { run, automation } = claimed
  const trigger = automationTrigger(automation)
  if (!run.user_id && trigger !== 'manual') {
    await finishRun(db, run.id, {
      status: 'skipped',
      completed_at: new Date().toISOString(),
      last_error_code: 'USER_UNAVAILABLE',
      last_error_message: 'Le compte utilisateur déclencheur n’existe plus.'
    })
    return
  }
  if (trigger === 'user_registered') await expandWelcome(db, run, automation)
  else if (trigger === 'selection_confirmed') await expandSelectionRecap(db, run, automation, options)
  else if (trigger === 'school_selection') await expandSchoolLead(db, run, automation, options)
  else if (trigger === 'manual') await expandManual(db, run, automation)
  else throw Object.assign(new Error('Automation email inconnue.'), { code: 'UNKNOWN_EMAIL_AUTOMATION' })

  const expanded = await checkedResult(
    db.from('email_runs')
      .select('status')
      .eq('id', run.id)
      .maybeSingle()
  )
  if (expanded?.status === 'skipped') return
  const deliveries = await checkedResult(
    db.from('email_deliveries').select('status').eq('run_id', run.id)
  ) || []
  if (deliveries.length && deliveries.every((delivery) => delivery.status === 'skipped')) {
    await finishRun(db, run.id, {
      status: 'skipped',
      completed_at: new Date().toISOString(),
      last_error_code: 'NO_DELIVERABLE_RECIPIENT',
      last_error_message: 'Aucun destinataire email exploitable pour ce run.'
    })
    return
  }
  await finishRun(db, run.id, {
    status: 'expanded',
    completed_at: null,
    last_error_code: null,
    last_error_message: null
  })
}

export async function markRunExpansionFailure(db, run, error) {
  const retryable = !['PGRST202', '42P01', '42883'].includes(error?.code)
  const delaySeconds = Math.min(15 * 60, 60 * (2 ** Math.max(0, (run.attempts || 1) - 1)))
  await finishRun(db, run.id, {
    status: retryable ? 'scheduled' : 'failed',
    due_at: new Date(Date.now() + delaySeconds * 1000).toISOString(),
    completed_at: retryable ? null : new Date().toISOString(),
    last_error_code: String(error?.code || 'EMAIL_RUN_EXPANSION_FAILED').slice(0, 120),
    last_error_message: String(error?.message || 'Impossible de préparer cet email.').slice(0, 500)
  })
}

