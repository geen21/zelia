import express from 'express'
import { supabase, supabaseAdmin } from '../config/supabase.js'
import { authenticateToken } from '../middleware/auth.js'
import { notifyPortalLeads, SHARING_VERSION } from '../utils/schoolDashboard.js'
import { getDepartmentCode, STUDY_DEPARTMENT_QUESTION_ID } from '../../client/src/lib/departments.js'
import { isValidPhoneNumber, normalizePhoneNumber } from '../utils/userRegistration.js'

const router = express.Router()

const FINAL_SELECTION_QUESTION_ID = 'orientation_final_selection'
const RECOMMENDATIONS_QUESTION_ID = 'orientation_recommendations'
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
  const raw = candidate && typeof candidate.raw === 'object' ? candidate.raw : {}
  const detail = candidate && typeof candidate.detail === 'object' ? candidate.detail : {}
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
  if (typeof candidate?.attemptId === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(candidate.attemptId)) cleaned.attemptId = candidate.attemptId
  if (typeof candidate?.requestMoreInformation === 'boolean') cleaned.requestMoreInformation = candidate.requestMoreInformation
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

router.post('/orientation-selection', authenticateToken, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const { candidates, partnerPhone } = req.body || {}
  if (!Array.isArray(candidates) || candidates.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
    || (partnerPhone != null && typeof partnerPhone !== 'string')) {
    return res.status(400).json({ error: 'Sélection de formations invalide.' })
  }
  const selection = candidates.map(compactFinalSelectionCandidate)
  const needsPhone = selection.some((item) => item.type === 'formation' && item.sourceTable === 'ecoles_partenaires' && item.requestMoreInformation === true)
  const phone = partnerPhone == null ? '' : normalizePhoneNumber(partnerPhone)
  if (needsPhone && !isValidPhoneNumber(phone)) {
    return res.status(400).json({ code: 'PARTNER_RECONTACT_PHONE_REQUIRED', error: 'Indique un numéro de téléphone valide.' })
  }
  if (!needsPhone && partnerPhone != null) {
    return res.status(400).json({ error: 'Le numéro est réservé aux demandes adressées aux écoles partenaires.' })
  }
  const db = supabaseAdmin || supabase
  try {
    const { error } = await db.rpc('school_save_orientation_selection', {
      p_user: req.user.id, p_text: JSON.stringify(selection), p_question: 'Sélection finale orientation', p_phone: phone || null
    })
    if (error) throw error
    notifyPortalLeads(db, { userId: req.user.id }).catch((failure) => console.error('School lead notification failed:', failure.code || failure.name))
    res.json({ message: 'Saved' })
  } catch (error) {
    if (error.message === 'PARTNER_RECONTACT_OFFER_UNAVAILABLE') {
      return res.status(409).json({ error: 'Une formation partenaire sélectionnée n’est plus disponible. Reviens à tes choix pour la retirer.' })
    }
    if (error.message === 'PARTNER_RECONTACT_PHONE_REQUIRED') {
      return res.status(400).json({ code: error.message, error: 'Indique un numéro de téléphone valide.' })
    }
    console.error('Orientation selection save failed:', error.code || error.name)
    res.status(503).json({ error: 'Impossible d’enregistrer tes choix pour le moment. Réessaie.' })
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
    if (studyDepartments.length > 1 || studyDepartments.some((row) => row.answer_text && !getDepartmentCode(row.answer_text))) {
      return res.status(400).json({ error: 'Indique un département d’études valide ou efface le choix.' })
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
        return res.status(400).json({ code: 'PARTNER_RECONTACT_PHONE_REQUIRED', error: 'Confirme ton numéro pour les écoles partenaires sélectionnées.' })
      }
    }
    if (rows.filter((row) => row.question_id === FINAL_SELECTION_QUESTION_ID).length > 1) return res.status(400).json({ error: 'Une seule sélection finale est autorisée.' })
    if (finalSelectionRow) {
      const { error } = await db.rpc('school_save_selection', { p_user: userId, p_text: finalSelectionRow.answer_text, p_question: finalSelectionRow.question_text })
      if (error) throw error
    }
    const otherRows = rows.filter((row) => row.question_id !== FINAL_SELECTION_QUESTION_ID)
    if (otherRows.length) {
      const { error } = await db.from('informations_complementaires').insert(otherRows)
      if (error) throw error
    }
    if (finalSelectionRow?.answer_text) {
      notifyPortalLeads(db, { userId }).catch((error) => console.error('School lead notification failed:', error.code || error.message))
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
