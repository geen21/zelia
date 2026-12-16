import express from 'express'
import { supabase, supabaseAdmin } from '../config/supabase.js'
import { authenticateToken } from '../middleware/auth.js'
import { checked, notifyPortalLeads, portalError, readAll, SHARING_VERSION } from '../utils/schoolDashboard.js'
import { identifier } from '../utils/adminInput.js'
import { publishSelectionActivity } from '../utils/selectionActivity.js'
import { getDepartmentCode, parseDepartmentSelection, STUDY_DEPARTMENT_QUESTION_ID } from '../../client/src/lib/departments.js'

const router = express.Router()

const FINAL_SELECTION_QUESTION_ID = 'orientation_final_selection'
const RECOMMENDATIONS_QUESTION_ID = 'orientation_recommendations'
const FORMATION_SOURCES = ['formation_france', 'ecoles_partenaires']
const EXTRA_INFO_LIMIT = 250
const MAX_ANSWER_TEXT_LENGTH = 12000

function firstTextValue(...values) {
  for (const value of values) {
    if (value == null) continue
    const text = String(value).trim()
    if (text) return text
  }
  return ''
}

function compactFinalSelectionCandidate(candidate) {
  const raw = candidate?.raw && typeof candidate.raw === 'object' ? candidate.raw : {}
  const detail = candidate?.detail && typeof candidate.detail === 'object' ? candidate.detail : {}
  const compact = {
    id: firstTextValue(candidate?.id, raw.id, raw.nm, raw.nmc),
    rawId: firstTextValue(candidate?.rawId, raw.id),
    type: firstTextValue(candidate?.type, raw.type),
    title: firstTextValue(
      detail.title,
      candidate?.title,
      candidate?.name,
      candidate?.formation_name,
      raw.nm,
      raw.nmc,
      raw.formation_name,
      raw.nom_formation
    ),
    subtitle: firstTextValue(detail.subtitle, candidate?.subtitle, candidate?.description, raw.etab_nom, raw.school_name, raw.commune),
    sourceTable: firstTextValue(candidate?.sourceTable, raw.source_table, raw.sourceTable),
    schoolName: firstTextValue(candidate?.schoolName, candidate?.school, raw.etab_nom, raw.school_name),
    city: firstTextValue(candidate?.city, raw.commune, raw.city),
    department: getDepartmentCode(candidate?.department || raw.department),
    region: firstTextValue(candidate?.region, raw.region),
    matchScore: firstTextValue(candidate?.matchScore, candidate?.match_score, raw.match_score),
    matchReason: typeof candidate?.matchReason === 'string' ? candidate.matchReason.trim().slice(0, 240) : '',
    link: firstTextValue(detail.link, candidate?.link, raw.etab_url, raw.fiche, raw.contact_urlpostulation, raw.link, candidate?.fiche, candidate?.etab_url),
    linkLabel: firstTextValue(detail.linkLabel, candidate?.linkLabel)
  }

  const cleaned = Object.fromEntries(Object.entries(compact).filter(([, value]) => value !== ''))
  if (cleaned.sourceTable === 'ecoles_partenaires' && (raw.highlight_in_results ?? candidate.highlight_in_results) === false) {
    cleaned.highlight_in_results = false
  }
  if (cleaned.sourceTable === 'ecoles_partenaires' && typeof candidate?.primaryPartnerOffer === 'boolean') {
    cleaned.primaryPartnerOffer = candidate.primaryPartnerOffer
  }
  if (typeof candidate?.attemptId === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(candidate.attemptId)) cleaned.attemptId = candidate.attemptId
  if (typeof candidate?.requestMoreInformation === 'boolean') cleaned.requestMoreInformation = candidate.requestMoreInformation
  if (candidate?.recommendationDismissed === true && cleaned.type === 'formation' && cleaned.requestMoreInformation === false
    && FORMATION_SOURCES.includes(cleaned.sourceTable)) cleaned.recommendationDismissed = true
  if (candidate?.confirmationPending === true) cleaned.confirmationPending = true
  if (candidate?.requestMoreInformation === true && candidate?.sharingVersion === SHARING_VERSION) cleaned.sharingVersion = candidate.sharingVersion
  return cleaned
}

function compactFinalSelectionAnswer(answerText) {
  const text = answerText != null ? String(answerText) : ''
  if (!text) return null

  try {
    const parsed = JSON.parse(text)
    const candidates = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.candidates)
        ? parsed.candidates
        : []

    if (candidates.length > 0) {
      return JSON.stringify(candidates.map(compactFinalSelectionCandidate))
    }
  } catch {
    // Keep legacy plain-text answers, but never let a huge blob leave this API.
  }

  return text.length > MAX_ANSWER_TEXT_LENGTH
    ? `${text.slice(0, MAX_ANSWER_TEXT_LENGTH)}...`
    : text
}

function sanitizeExtraInfoEntry(entry) {
  const questionId = String(entry?.question_id || '')
  const answerText = [FINAL_SELECTION_QUESTION_ID, RECOMMENDATIONS_QUESTION_ID].includes(questionId)
    ? compactFinalSelectionAnswer(entry?.answer_text)
    : entry?.answer_text != null && String(entry.answer_text).length > MAX_ANSWER_TEXT_LENGTH
      ? `${String(entry.answer_text).slice(0, MAX_ANSWER_TEXT_LENGTH)}...`
      : entry?.answer_text

  return {
    ...entry,
    question_id: questionId,
    answer_text: answerText
  }
}

async function fetchExtraInfoEntries(db, userId) {
  const selectColumns = 'id, user_id, question_id, question_text, answer_text, created_at'

  const { data: regularEntries, error: regularError } = await db
    .from('informations_complementaires')
    .select(selectColumns)
    .eq('user_id', userId)
    .neq('question_id', FINAL_SELECTION_QUESTION_ID)
    .neq('question_id', RECOMMENDATIONS_QUESTION_ID)
    .order('created_at', { ascending: false })
    .limit(EXTRA_INFO_LIMIT)

  if (regularError) throw regularError

  const { data: finalSelectionEntries, error: finalSelectionError } = await db
    .from('informations_complementaires')
    .select(selectColumns)
    .eq('user_id', userId)
    .eq('question_id', FINAL_SELECTION_QUESTION_ID)
    .order('created_at', { ascending: false })
    .limit(1)

  if (finalSelectionError) throw finalSelectionError

  const { data: recommendationEntries, error: recommendationError } = await db
    .from('informations_complementaires')
    .select(selectColumns)
    .eq('user_id', userId)
    .eq('question_id', RECOMMENDATIONS_QUESTION_ID)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)

  if (recommendationError) throw recommendationError

  return [...(finalSelectionEntries || []), ...(recommendationEntries || []), ...(regularEntries || [])]
    .map(sanitizeExtraInfoEntry)
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
}

// Get user profile
router.get('/profile', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id

    // Use admin client when available to satisfy RLS on server-side operations
    const db = supabaseAdmin || supabase

    const { data, error } = await db
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()

    if (error && error.code !== 'PGRST116') {
      return res.status(400).json({ error: error.message })
    }

    const profile = data ? { ...data } : data
    if (profile) {
      delete profile.gender
      delete profile.genre
    }
    res.json({ profile })
  } catch (error) {
    console.error('Profile fetch error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Update user profile
router.put('/profile', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const profileData = req.body

    // Remove sensitive fields that shouldn't be updated directly
    delete profileData.id
    delete profileData.gender
    delete profileData.genre
    delete profileData.created_at
    delete profileData.updated_at
  delete profileData.has_paid
  delete profileData.stripe_customer_id
  delete profileData.stripe_last_checkout_id
  delete profileData.stripe_last_payment_at
    // Use admin client when available; Express auth ensures the user can only modify their own row
    const db = supabaseAdmin || supabase

    const { data, error } = await db
      .from('profiles')
      .upsert({
        id: userId,
        ...profileData,
        updated_at: new Date().toISOString()
      })
      .select()
      .single()

    if (error) {
      return res.status(400).json({ error: error.message })
    }

    res.json({
      message: 'Profile updated successfully',
      profile: data
    })
  } catch (error) {
    console.error('Profile update error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get current user info
router.get('/me', authenticateToken, async (req, res) => {
  try {
    res.json({ user: req.user })
  } catch (error) {
    console.error('User info error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get current user's extra info entries
router.get('/profile/extra-info', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const db = supabaseAdmin || supabase
    const data = await fetchExtraInfoEntries(db, userId)

    res.json({ entries: data || [] })
  } catch (error) {
    console.error('Extra info fetch error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

function selectionEvents(db, userId) {
  return readAll(() => db.from('school_portal_events')
    .select('event_key,source,formation_ref,recipient_company_id,sharing_version,recommendation_only')
    .eq('user_id', userId).eq('channel', 'questionnaire').order('event_key'))
}

async function checkSelectionAttempt(db, userId, selection) {
  const attemptId = selection[0]?.attemptId
  if (!attemptId || selection.some((item) => item.attemptId !== attemptId)) {
    throw portalError('Sélection de formations invalide.')
  }
  const attempt = await checked(db.rpc('orientation_attempt_state', { p_user_id: userId, p_attempt_id: attemptId, p_claim: false }))
  if (attempt?.status !== 'saved' || attempt.id !== attemptId) throw portalError('Ce bilan n’est plus à jour. Actualise la page.', 409)
}

async function prepareLikes(db, userId, selection, previous) {
  const additions = { formation_france: [], ecoles_partenaires: [] }
  const existing = new Map(previous.filter((event) => !event.recommendation_only).map((event) => [`${event.source}:${event.formation_ref}`, event]))
  const seen = new Set()
  for (const item of selection) {
    if (typeof item.requestMoreInformation !== 'boolean') throw portalError('Sélection de formations invalide.')
    item.confirmationPending = true
    // A like uses existing permissions. Only final confirmation grants a new
    // school-specific agreement; keep any agreement on a retained choice.
    delete item.sharingVersion
    if (!item.requestMoreInformation) continue
    if (item.type !== 'formation' || !Object.hasOwn(additions, item.sourceTable)) {
      throw portalError('Sélection de formations invalide.')
    }
    const partner = item.sourceTable === 'ecoles_partenaires'
    item.rawId = identifier(item.rawId, partner).toLowerCase()
    item.id = `${partner ? 'partner' : 'formation'}-${item.rawId}`
    const key = `${item.sourceTable}:${item.rawId}`
    if (seen.has(key)) throw portalError('Formation sélectionnée plusieurs fois.')
    seen.add(key)
    const saved = existing.get(key)
    if (!saved) additions[item.sourceTable].push(item.rawId)
    else if (saved.sharing_version === SHARING_VERSION) item.sharingVersion = SHARING_VERSION
  }
  await Promise.all([
    checkSelectionAttempt(db, userId, selection),
    ...Object.entries(additions).map(async ([table, ids]) => {
      if (!ids.length) return
      let query = db.from(table).select('id').in('id', ids)
      if (table === 'ecoles_partenaires') query = query.eq('is_active', true).eq('show_in_results', true)
      if ((await checked(query)).length !== ids.length) throw portalError('Une formation n’est plus disponible. Actualise ton bilan.', 409)
    })
  ])
}

async function updateSelectionActivity(db, userId, previous, likesOnly) {
  let current, blocks
  try {
    [current, blocks] = await Promise.all([
      selectionEvents(db, userId),
      readAll(() => db.from('school_sharing_blocks').select('company_id').eq('user_id', userId).order('company_id'))
    ])
  } catch (failure) {
    // The selection is already committed. Never guess a school recipient if
    // the permissions lookup failed; the dashboards also reconcile periodically.
    console.error('School selection update failed:', failure.code || failure.name)
    publishSelectionActivity([])
    return
  }
  const blocked = new Set(blocks.map(({ company_id }) => company_id))
  const before = new Set(previous.map((event) => event.event_key))
  const after = new Set(current.map((event) => event.event_key))
  const recipients = (events) => events.map((event) => event.recipient_company_id).filter((id) => id != null && !blocked.has(id))
  const explicit = current.filter((event) => !event.recommendation_only)
  const added = recipients(explicit.filter((event) => !likesOnly || !before.has(event.event_key)))
  const removed = recipients(previous.filter((event) => !after.has(event.event_key)))
  publishSelectionActivity([...added, ...removed])
  const existingSchools = new Set(recipients(previous.filter((event) => !event.recommendation_only)))
  for (const companyId of new Set(added)) {
    if (likesOnly && existingSchools.has(companyId)) continue
    notifyPortalLeads(db, { userId, companyId }).catch((failure) => console.error('School lead notification failed:', failure.code || failure.name))
  }
}

async function saveOrientationSelection(req, res) {
  res.set('Cache-Control', 'no-store')
  const likesOnly = req.method === 'PUT'
  const { candidates } = req.body || {}
  if (!Array.isArray(candidates) || candidates.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) {
    return res.status(400).json({ error: 'Sélection de formations invalide.' })
  }
  const selection = candidates.map(compactFinalSelectionCandidate)
  const db = supabaseAdmin || supabase
  try {
    const userId = req.user.id
    const previous = await selectionEvents(db, userId)
    if (likesOnly) {
      await prepareLikes(db, userId, selection, previous)
      await checked(db.rpc('school_save_selection', {
        p_user: userId, p_text: JSON.stringify(selection), p_question: 'Formations qui m’intéressent'
      }))
    } else {
      if (candidates.some((item) => item.attemptId != null)) await checkSelectionAttempt(db, userId, selection)
      for (const item of selection) delete item.confirmationPending
      await checked(db.rpc('school_save_orientation_selection', {
        p_user: userId, p_text: JSON.stringify(selection), p_question: 'Sélection finale orientation'
      }))
    }
    await updateSelectionActivity(db, userId, previous, likesOnly)
    res.json({ message: 'Saved' })
  } catch (error) {
    if (error.status === 400 || error.status === 409) return res.status(error.status).json({ error: error.message })
    if (error.message === 'PARTNER_RECONTACT_OFFER_UNAVAILABLE') {
      return res.status(409).json({ error: 'Une formation partenaire sélectionnée n’est plus disponible. Reviens à tes choix pour la retirer.' })
    }
    console.error('Orientation selection save failed:', error.code || error.name)
    res.status(503).json({ error: 'Impossible d’enregistrer tes choix pour le moment. Réessaie.' })
  }
}

router.put('/orientation-selection', authenticateToken, saveOrientationSelection)
router.post('/orientation-selection', authenticateToken, saveOrientationSelection)

router.put('/orientation-recommendations', authenticateToken, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const { attemptId, candidates } = req.body || {}
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return res.status(400).json({ error: 'Recommandations de formations invalides.' })
  }
  try {
    const attempt = identifier(attemptId, true)
    if (candidates.some((item) => item?.type !== 'formation' || !FORMATION_SOURCES.includes(item.sourceTable))) {
      throw portalError('Recommandations de formations invalides.')
    }
    const snapshot = candidates.map((item) => {
      const partner = item.sourceTable === 'ecoles_partenaires'
      const rawId = identifier(item.rawId, partner).toLowerCase()
      if (!partner && BigInt(rawId) > 9223372036854775807n) throw portalError('Identifiant invalide.')
      return compactFinalSelectionCandidate({
        ...item, id: `${partner ? 'partner' : 'formation'}-${rawId}`, rawId, attemptId: attempt,
        requestMoreInformation: undefined, recommendationDismissed: undefined, confirmationPending: undefined
      })
    })
    if (new Set(snapshot.map(({ id }) => id)).size !== snapshot.length) throw portalError('Recommandations de formations dupliquées.')
    const db = supabaseAdmin || supabase
    const companies = await checked(db.rpc('school_record_orientation_recommendations', {
      p_user: req.user.id, p_attempt: attempt, p_candidates: snapshot
    }))
    if (companies.length) publishSelectionActivity(companies)
    res.json({ message: 'Saved' })
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message })
    if (error.message === 'ORIENTATION_RECOMMENDATIONS_SUPERSEDED') {
      return res.status(409).json({ error: 'Ce bilan n’est plus à jour. Actualise la page.' })
    }
    console.error('Orientation recommendations save failed:', error.code || error.name)
    res.status(503).json({ error: 'Impossible d’enregistrer les recommandations pour le moment.' })
  }
})

export default router

// Extra info saving endpoint
router.post('/profile/extra-info', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const { entries } = req.body || {}
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'entries must be a non-empty array' })
    }

    const rows = entries
      .filter(e => e && e.question_id && e.question_text)
      .map(e => sanitizeExtraInfoEntry({
        user_id: userId,
        question_id: String(e.question_id),
        question_text: String(e.question_text),
        answer_text: e.answer_text != null ? String(e.answer_text) : null
      }))

    if (rows.length === 0) {
      return res.status(400).json({ error: 'No valid entries' })
    }
    const studyDepartments = rows.filter((row) => row.question_id === STUDY_DEPARTMENT_QUESTION_ID)
    if (studyDepartments.length > 1 || studyDepartments.some((row) => !parseDepartmentSelection(row.answer_text).valid)) {
      return res.status(400).json({ error: 'Indique uniquement des départements d’études valides ou efface le choix.' })
    }

    const db = supabaseAdmin || supabase
    const finalSelectionRow = rows.find((row) => row.question_id === FINAL_SELECTION_QUESTION_ID)
    if (finalSelectionRow) {
      let selection
      try { selection = JSON.parse(finalSelectionRow.answer_text) } catch {
        return res.status(400).json({ error: 'La sélection doit être un tableau JSON valide.' })
      }
      if (!Array.isArray(selection)) return res.status(400).json({ error: 'La sélection doit être un tableau JSON valide.' })
      if (selection.some((item) => item?.type === 'formation' && item.sourceTable === 'ecoles_partenaires' && item.requestMoreInformation === true)) {
        return res.status(400).json({ code: 'PARTNER_SELECTION_CONFIRMATION_REQUIRED', error: 'Confirme tes choix depuis le bilan avant de les enregistrer.' })
      }
    }
    if (rows.filter((row) => row.question_id === FINAL_SELECTION_QUESTION_ID).length > 1) return res.status(400).json({ error: 'Une seule sélection finale est autorisée.' })
    const previous = finalSelectionRow && await selectionEvents(db, userId)
    if (finalSelectionRow) {
      const { error } = await db.rpc('school_save_selection', { p_user: userId, p_text: finalSelectionRow.answer_text, p_question: finalSelectionRow.question_text })
      if (error) throw error
      await updateSelectionActivity(db, userId, previous, false)
    }
    const otherRows = rows.filter((row) => row.question_id !== FINAL_SELECTION_QUESTION_ID)
    if (otherRows.length) {
      const { error } = await db.from('informations_complementaires').insert(otherRows)
      if (error) throw error
    }
    res.json({ message: 'Saved' })
  } catch (error) {
    console.error('Extra info save error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Save user grades by subject
router.post('/profile/notes', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const { notes } = req.body || {}
    if (!Array.isArray(notes) || notes.length === 0) {
      return res.status(400).json({ error: 'notes must be a non-empty array' })
    }

    const rows = notes
      .filter(n => n && n.subject && n.grade)
      .map(n => ({
        user_id: userId,
        subject: String(n.subject).trim(),
        grade: String(n.grade).trim()
      }))

    if (rows.length === 0) {
      return res.status(400).json({ error: 'No valid notes' })
    }

    const db = supabaseAdmin || supabase
    // Delete previous notes for the user, then insert new ones
    await db.from('user_notes').delete().eq('user_id', userId)
    const { error } = await db.from('user_notes').insert(rows)
    if (error) return res.status(400).json({ error: error.message })

    res.json({ message: 'Saved' })
  } catch (error) {
    console.error('Notes save error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get user grades
router.get('/profile/notes', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const db = supabaseAdmin || supabase
    const { data, error } = await db
      .from('user_notes')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })

    if (error) return res.status(400).json({ error: error.message })

    res.json({ notes: data || [] })
  } catch (error) {
    console.error('Notes fetch error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Save user selected fields/filieres
router.post('/profile/fields', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const { fields } = req.body || {}
    if (!Array.isArray(fields) || fields.length === 0) {
      return res.status(400).json({ error: 'fields must be a non-empty array' })
    }

    const rows = fields
      .filter(f => f && (f.type || f.field_type) && (f.degree || f.field_degree))
      .map(f => ({
        user_id: userId,
        field_type: String(f.type || f.field_type).trim(),
        field_degree: String(f.degree || f.field_degree).trim()
      }))

    if (rows.length === 0) {
      return res.status(400).json({ error: 'No valid fields' })
    }

    const db = supabaseAdmin || supabase
    // Delete previous fields for the user, then insert new ones
    await db.from('user_fields').delete().eq('user_id', userId)
    const { error } = await db.from('user_fields').insert(rows)
    if (error) return res.status(400).json({ error: error.message })

    res.json({ message: 'Saved' })
  } catch (error) {
    console.error('Fields save error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get user selected fields/filieres
router.get('/profile/fields', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const db = supabaseAdmin || supabase
    const { data, error } = await db
      .from('user_fields')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })

    if (error) return res.status(400).json({ error: error.message })

    res.json({ fields: data || [] })
  } catch (error) {
    console.error('Fields fetch error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Save user selected schools
router.post('/profile/schools', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const { schools, contactAccepted } = req.body || {}
    if (!Array.isArray(schools) || schools.length === 0) {
      return res.status(400).json({ error: 'schools must be a non-empty array' })
    }

    const rows = schools
      .filter(s => s && s.school_name)
      .map(s => ({
        user_id: userId,
        formation_id: s.formation_id || s.id || null,
        school_name: String(s.school_name || s.etab_nom || '').trim(),
        school_data: s.school_data || s,
        contact_accepted: !!contactAccepted
      }))

    if (rows.length === 0) {
      return res.status(400).json({ error: 'No valid schools' })
    }

    const db = supabaseAdmin || supabase
    // Delete previous schools for the user, then insert new ones
    await db.from('user_schools').delete().eq('user_id', userId)
    const { error } = await db.from('user_schools').insert(rows)
    if (error) return res.status(400).json({ error: error.message })

    res.json({ message: 'Saved' })
  } catch (error) {
    console.error('Schools save error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get user selected schools
router.get('/profile/schools', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const db = supabaseAdmin || supabase
    const { data, error } = await db
      .from('user_schools')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })

    if (error) return res.status(400).json({ error: error.message })

    res.json({ schools: data || [] })
  } catch (error) {
    console.error('Schools fetch error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})
