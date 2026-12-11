import express from 'express'
import { supabase, supabaseAdmin } from '../config/supabase.js'
import { authenticateToken, optionalAuth } from '../middleware/auth.js'

const router = express.Router()

// Get questionnaire questions
router.get('/questions', optionalAuth, async (req, res) => {
  try {
    const db = supabaseAdmin || supabase
    const qType = (req.query.type || req.query.questionnaire_type || 'inscription').toString()
    const requestedLimit = Number.parseInt(req.query.limit || '50', 10)
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(1, Math.min(requestedLimit, 50))
      : 50
    // Fetch inscription questions from DB, with a compact limit for the new orientation flow
    // Try selecting expected columns; if it fails due to column mismatch, fall back to selecting all
    let data, error
    {
      const res = await db
        .from('questions')
        .select('id, content, category, questionnaire_type, options')
        .eq('questionnaire_type', qType)
        .order('id', { ascending: true })
        .limit(limit)
      data = res.data; error = res.error
    }
    if (error && /column .* does not exist/i.test(error.message || '')) {
      const res2 = await db
        .from('questions')
        .select('*')
        .order('id', { ascending: true })
        .limit(limit)
      data = res2.data; error = res2.error
    }

    if (error) {
      console.error('Questions fetch error:', error)
      return res.status(500).json({
        error: 'Failed to fetch questions',
        ...(process.env.NODE_ENV !== 'production' && { details: error.message || String(error) })
      })
    }

    // Shape to match client expectations: { id, contenu, category, options }
    const questions = (data || []).map((q) => ({
      id: q.id,
      contenu: q.content ?? q.contenu ?? q.question ?? q.text,
      category: q.category ?? null,
      options: Array.isArray(q.options) ? q.options : null
    }))
    return res.json(questions)
  } catch (error) {
    console.error('Questions fetch error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Submit questionnaire responses
router.post('/submit', authenticateToken, async (req, res) => {
  try {
    const db = supabaseAdmin || supabase
    const userId = req.user.id
    const questionnaireType = (req.query.type || req.query.questionnaire_type || req.body?.questionnaireType || 'inscription').toString()
    const payloadResponses = Array.isArray(req.body?.responses)
      ? req.body.responses
      : Array.isArray(req.body?.answers)
        ? req.body.answers
        : null

    if (!payloadResponses) {
      return res.status(400).json({ error: 'An array of answers/responses is required' })
    }

    // Normalize to { question_id, answer }
    const normalized = payloadResponses
      .map((r) => ({
        question_id: Number(r.question_id),
        answer: typeof r.answer === 'string' ? r.answer : String(r.answer)
      }))
      .filter((r) => Number.isFinite(r.question_id) && r.answer)

    if (normalized.length === 0) {
      return res.status(400).json({ error: 'No valid answers provided' })
    }

    const attemptId = req.body?.attemptId
    if (attemptId !== undefined || questionnaireType === 'inscription') {
      if (req.body?.expectedUserId && req.body.expectedUserId !== userId) return res.status(403).json({ error: 'Le compte a changé.' })
      if (attemptId !== undefined && (questionnaireType !== 'inscription' || typeof attemptId !== 'string' ||
          !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(attemptId) ||
          normalized.length !== 20 || new Set(normalized.map(({ question_id }) => question_id)).size !== 20)) {
        return res.status(400).json({ error: 'Passage ou réponses invalides.' })
      }
      const { data: status, error } = await db.rpc('submit_orientation_attempt', {
        p_user_id: userId, p_attempt_id: attemptId ?? null, p_answers: normalized
      })
      if (error) {
        console.error('ORIENTATION_SUBMIT_FAILED', { attemptId, code: error.code })
        return res.status(503).json({ error: 'Impossible d’enregistrer tes réponses.' })
      }
      if (status === 'superseded') return res.status(409).json({ code: 'ORIENTATION_ATTEMPT_SUPERSEDED' })
      console.info('ORIENTATION_ANSWERS_STORED', { attemptId, status })
      return res.status(200).json({ attemptId, status, count: normalized.length })
    }

    // Replace existing responses for this user and questionnaire_type
    const { error: delError } = await db
      .from('user_responses')
      .delete()
      .eq('user_id', userId)
      .eq('questionnaire_type', questionnaireType)

    if (delError) {
      console.error('Delete previous responses error:', delError)
      return res.status(500).json({ error: 'Failed to reset previous responses' })
    }

    const rows = normalized.map((r) => ({
      user_id: userId,
      question_id: r.question_id,
      response: r.answer,
      questionnaire_type: questionnaireType
    }))

    const { data, error } = await db
      .from('user_responses')
      .insert(rows)
      .select()

    if (error) {
      console.error('Insert responses error:', error)
      return res.status(400).json({ error: error.message })
    }

    return res.status(201).json({
      message: 'Questionnaire submitted successfully',
      count: data?.length || 0
    })
  } catch (error) {
    console.error('Questionnaire submission error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Submit questionnaire responses (temporary storage for pre-registration)
router.post('/submit/temp', async (req, res) => {
  try {
    const payloadResponses = Array.isArray(req.body?.responses)
      ? req.body.responses
      : Array.isArray(req.body?.answers)
        ? req.body.answers
        : null

    if (!payloadResponses) {
      return res.status(400).json({ error: 'An array of answers/responses is required' })
    }

    // Normalize responses
    const normalized = payloadResponses
      .map((r) => ({
        question_id: Number(r.question_id),
        answer: typeof r.answer === 'string' ? r.answer : String(r.answer)
      }))
      .filter((r) => Number.isFinite(r.question_id) && r.answer)

    if (normalized.length === 0) {
      return res.status(400).json({ error: 'No valid answers provided' })
    }

    // For now, just acknowledge the responses - they'll be stored during registration
    res.status(201).json({
      message: 'Questionnaire responses received for pre-registration',
      count: normalized.length,
      responses: normalized
    })
  } catch (error) {
    console.error('Temp questionnaire submission error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
