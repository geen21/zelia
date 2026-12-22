import express from 'express'
import { supabaseAdmin } from '../config/supabase.js'
import { authenticateToken } from '../middleware/auth.js'
import { fetchActivePartnerDirectory, fetchActivePartnerFormations, rankPartnerFormations, readFormationMatchingContext } from '../utils/partnerMatching.js'
import { notifyPortalLeads, SHARING_VERSION } from '../utils/schoolDashboard.js'
import { createFormationRequestRouter } from './formationRequests.js'

const router = express.Router()

router.use('/partenaires/:id/request-info', authenticateToken, createFormationRequestRouter({ db: supabaseAdmin, source: 'ecoles_partenaires' }))

// GET /api/ecoles/liste-partenaires - Public list of active partners for the noindex page /legal/partenaires
router.get('/liste-partenaires', async (req, res) => {
  res.set('X-Robots-Tag', 'noindex')
  try {
    res.json({ partners: await fetchActivePartnerDirectory(supabaseAdmin) })
  } catch (e) {
    console.error('GET /ecoles/liste-partenaires error:', e)
    res.status(500).json({ error: 'Failed to fetch partners' })
  }
})

// GET /api/ecoles/partenaires - List all partner school formations
router.get('/partenaires', authenticateToken, async (req, res) => {
  try {
    const formations = await fetchActivePartnerFormations(supabaseAdmin)
    res.json({ formations })
  } catch (e) {
    console.error('GET /ecoles/partenaires error:', e)
    res.status(500).json({ error: 'Failed to fetch formations' })
  }
})

// GET /api/ecoles/partenaires/:id - Get a single formation by id
router.get('/partenaires/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params
    const { data, error } = await supabaseAdmin
      .from('ecoles_partenaires')
      .select('*')
      .eq('id', id)
      .single()

    if (error) {
      if (error.code === 'PGRST116') return res.status(404).json({ error: 'Formation not found' })
      throw error
    }
    res.json({ formation: data })
  } catch (e) {
    console.error('GET /ecoles/partenaires/:id error:', e)
    res.status(500).json({ error: 'Failed to fetch formation' })
  }
})

// GET /api/ecoles/matched - Get formations matched to user profile
router.get('/matched', authenticateToken, async (req, res) => {
  res.set('Cache-Control', 'private, no-store')
  try {
    const context = await readFormationMatchingContext(supabaseAdmin, req.user.id)
    const { departments, userCity } = context
    const formations = await fetchActivePartnerFormations(supabaseAdmin, { resultsOnly: true, department: departments })
    const matched = rankPartnerFormations(formations, context)
    res.json({ matched, userCity: userCity || null, userDepartment: departments[0] || null, userDepartments: departments })
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ error: e.message })
    console.error('GET /ecoles/matched error:', e)
    if (['42703', 'PGRST204'].includes(e.code) && String(e.message).includes('department')) {
      return res.status(503).json({ error: 'La recherche par département nécessite la migration migration_partner_departments.sql.' })
    }
    res.status(500).json({ error: 'Failed to fetch matched formations' })
  }
})

// POST /api/ecoles/submit - Submit application to a formation
router.post('/submit', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id
    const { formation_id } = req.body

    if (!formation_id) {
      return res.status(400).json({ error: 'formation_id is required' })
    }

    // Check for duplicate submission
    const { data: existing } = await supabaseAdmin
      .from('contact_submitted')
      .select('id')
      .eq('user_id', userId)
      .eq('formation_id', formation_id)
      .limit(1)

    if (existing && existing.length > 0) {
      return res.status(409).json({ error: 'Already submitted' })
    }

    const { error } = await supabaseAdmin.rpc('school_submit_partner', {
      p_user: userId,
      p_formation: formation_id,
      p_version: req.body.sharingVersion === SHARING_VERSION ? SHARING_VERSION : null
    })

    if (error?.code === 'P0002') return res.status(404).json({ error: 'Cette formation n\'est plus disponible.' })
    if (error) throw error
    notifyPortalLeads(supabaseAdmin, { userId }).catch((failure) => console.error('School lead notification failed:', failure.code || failure.message))
    res.json({ success: true })
  } catch (e) {
    console.error('POST /ecoles/submit error:', e)
    res.status(500).json({ error: 'Failed to submit application' })
  }
})

// GET /api/ecoles/my-submissions - Get user's past submissions
router.get('/my-submissions', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id

    const { data, error } = await supabaseAdmin
      .from('contact_submitted')
      .select('id, formation_id, submitted_at')
      .eq('user_id', userId)
      .order('submitted_at', { ascending: false })

    if (error) throw error
    res.json({ submissions: data || [] })
  } catch (e) {
    console.error('GET /ecoles/my-submissions error:', e)
    res.status(500).json({ error: 'Failed to fetch submissions' })
  }
})

export default router
