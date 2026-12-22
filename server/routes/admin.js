import express from 'express'
import { identifier, pagination, searchText, validatePatch, mutationReason, invalid } from '../utils/adminInput.js'
import { withFormationDisplayFields } from '../utils/slug.js'
import { canonicalFormationColumns } from '../utils/formationCanonical.js'
import { createPartnerDashboardRouter, createPartnerManagementRouter } from './partnerDashboard.js'
import { partnerPortalMessages } from '../utils/schoolDashboard.js'
import { waitForSelectionActivity } from '../utils/selectionActivity.js'
import { getDepartmentCode } from '../../client/src/lib/departments.js'
import { createAdminEmailRouter } from '../email/routes.js'

const profileFields = ['first_name','last_name','age','department','school','phone_number']
const schoolFields = ['name','email','contact_first_name','contact_last_name']
const customFields = ['company_id','title','description','diploma_level','city','domain','image_url','link','contact_email','is_published']
const partnerFields = ['school_name','formation_name','city','department','domain','diploma_level','description','link','contact_email','is_active','show_in_results','highlight_in_results','results_priority']

function csvSafeCell(value) {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  if (/[",\r\n;]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

function parseStatsFilters(query = {}) {
  const activity = query.activity || 'all'
  if (!['all', 'active', 'inactive'].includes(activity)) throw invalid('Filtre d’activité invalide.')
  const rawDepartment = String(query.department || '').trim()
  let department = ''
  if (rawDepartment) {
    department = getDepartmentCode(rawDepartment)
    if (!department) throw invalid('Département invalide.')
  }
  return { department, activity }
}

function validatePartnerPatch(body, required = []) {
  const patch = validatePatch(body, partnerFields, required)
  if (Object.hasOwn(patch, 'city') && !Object.hasOwn(patch, 'department')) throw invalid('Renseigne le département du campus avec sa ville.')
  if (Object.hasOwn(patch, 'department')) {
    const code = getDepartmentCode(patch.department)
    if (!code) throw invalid('Département du campus invalide.')
    patch.department = code
  }
  return patch
}

export function createAdminRouter({ db, authenticateToken, requirePlatformAdmin, isProtectedAdmin, emailOptions }) {
  const router = express.Router()
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.use(authenticateToken, requirePlatformAdmin)
  router.use((req, res, next) => {
    if (!db) return res.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE', message: 'Service administrateur indisponible.' })
    next()
  })
  router.use('/email', createAdminEmailRouter({ db, ...emailOptions }))
  router.use('/schools/:companyId/dashboard', createPartnerDashboardRouter({ db, authenticateToken, admin: true }))
  router.use('/portal', createPartnerManagementRouter({ db, clientUrl: process.env.CLIENT_URL }))

  const run = (handler) => async (req, res) => {
    try { await handler(req, res) } catch (error) {
      const code = error.code || ''
      const missingCampusMigration = code === 'BACKOFFICE_PARTNER_CAMPUSES_MIGRATION_REQUIRED'
      const missingPartnerMigration = code === 'BACKOFFICE_PARTNER_RESULTS_MIGRATION_REQUIRED'
      const missingUserStatsMigration = code === 'BACKOFFICE_USER_STATS_MIGRATION_REQUIRED'
      const missingDepartmentMigration = code === 'PARTNER_DEPARTMENTS_MIGRATION_REQUIRED' || (['42703','PGRST204'].includes(code) && String(error.message).includes('department'))
      const missingAutoSpaces = ['42703','PGRST204'].includes(code) && String(error.message).includes('portal_company_id')
      const missingMigration = missingCampusMigration || missingPartnerMigration || missingUserStatsMigration || missingDepartmentMigration || missingAutoSpaces || ['42P01','42703','42883','PGRST202','PGRST205'].includes(code)
      const status = error.status || (missingMigration ? 503 : ['P0002','PGRST116'].includes(code) ? 404
        : code === '42501' ? 403 : ['23505','40001'].includes(code) ? 409
          : ['22023','22P02','23503','23502','23514'].includes(code) ? 400 : 500)
      const message = partnerPortalMessages[error.message] || (error.status === 400 ? error.message : error.message === 'PARTNER_DEPARTMENT_REQUIRED'
        ? 'Renseigne un département valide pour le campus.' : missingAutoSpaces
        ? 'Les dashboards automatiques nécessitent la migration migration_partner_dashboards_auto_spaces.sql dans Supabase.' : missingUserStatsMigration
        ? 'Les filtres de statistiques utilisateurs nécessitent la migration migration_backoffice_user_stats_filters.sql dans Supabase.' : missingDepartmentMigration
        ? 'Les départements partenaires nécessitent la migration migration_partner_departments.sql dans Supabase.' : missingCampusMigration
        ? 'La creation multi-campus necessite la migration migration_backoffice_partner_campuses.sql dans Supabase.' : missingPartnerMigration
        ? 'Les reglages partenaires necessitent la migration migration_backoffice_partner_results.sql dans Supabase.' : missingMigration
        ? 'La migration SQL du back-office doit etre appliquee.' : status === 404 ? 'Element introuvable.'
          : code === '23505' && error.message === 'PARTNER_CAMPUS_EXISTS'
            ? 'Cette formation existe deja pour un des campus saisis. Aucun campus n\'a ete ajoute.'
          : status === 409 ? 'Modification concurrente ou doublon. Actualisez puis reessayez.'
            : status === 403 ? 'Cette action est interdite.' : 'Impossible de terminer cette operation.')
      if (status >= 500) console.error('Back-office request failed:', code || error.message)
      res.status(status).json({ error: missingMigration ? 'BACKOFFICE_MIGRATION_REQUIRED' : 'ADMIN_REQUEST_FAILED', message })
    }
  }
  const query = async (builder) => {
    let response = await builder
    if (response.error?.code === '57014') response = await builder
    if (response.error) throw response.error
    return response
  }
  const rpc = async (name, args = {}) => (await query(db.rpc(name, args))).data
  const change = async (req, kind, id, patch) => {
    try {
      return await rpc('backoffice_change', {
        p_actor: req.user.id, p_kind: kind, p_id: id, p_patch: patch, p_reason: mutationReason(req.body)
      })
    } catch (error) {
      if (kind === 'partner' && error.code === '22023' && error.message === 'INVALID_FIELD' && Object.hasOwn(patch, 'department')) {
        throw Object.assign(new Error('PARTNER_DEPARTMENTS_MIGRATION_REQUIRED'), { code: 'PARTNER_DEPARTMENTS_MIGRATION_REQUIRED' })
      }
      if (kind === 'partner' && error.code === '22023' && error.message === 'INVALID_FIELD'
        && ['show_in_results','highlight_in_results','results_priority'].some((field) => Object.hasOwn(patch,field))) {
        throw Object.assign(new Error('BACKOFFICE_PARTNER_RESULTS_MIGRATION_REQUIRED'),{ code:'BACKOFFICE_PARTNER_RESULTS_MIGRATION_REQUIRED' })
      }
      throw error
    }
  }
  const list = async (builder, req, res, map = (row) => row, enrich = async (rows) => rows) => {
    const { limit, offset } = pagination(req.query)
    if (req.query.from) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.query.from)) throw invalid('Date invalide.')
      builder = builder.gte('created_at', `${req.query.from}T00:00:00Z`)
    }
    if (req.query.to) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.query.to)) throw invalid('Date invalide.')
      builder = builder.lte('created_at', `${req.query.to}T23:59:59.999Z`)
    }
    const { data, count } = await query(builder.range(offset, offset + limit - 1))
    res.json({ items: await enrich((data || []).map(map)), total: count || 0, limit, offset })
  }
  // A booked slot only stores user_id: names come from the profile, the email from the Auth account.
  const withCallbackStudents = async (rows) => {
    const ids = [...new Set(rows.map((row) => row.user_id).filter(Boolean))]
    if (!ids.length) return rows
    const [profiles, accounts] = await Promise.all([
      query(db.from('profiles').select('id,first_name,last_name').in('id', ids)),
      Promise.all(ids.map(async (id) => {
        const { data, error } = await db.auth.admin.getUserById(id)
        if (error) throw Object.assign(new Error('CALLBACK_STUDENT_LOOKUP_FAILED'), { code: 'CALLBACK_STUDENT_LOOKUP_FAILED' })
        return [id, data?.user?.email || null]
      }))
    ])
    const names = new Map((profiles.data || []).map((profile) => [profile.id, profile]))
    const emails = new Map(accounts)
    return rows.map((row) => row.user_id ? {
      ...row,
      first_name: names.get(row.user_id)?.first_name || null,
      last_name: names.get(row.user_id)?.last_name || null,
      email: emails.get(row.user_id)
    } : row)
  }

  router.get('/me', run(async (req, res) => res.json({ user: { id: req.user.id, email: req.user.email } })))
  const contactFields = 'id,created_at,formation_source,formation_ref,formation_title,school_name,email,first_name,last_name,from_form,recipient_company_id,sharing_withdrawn_at,status,companies(name)'
  router.get('/formation-requests', run(async (req, res) => {
    const { status, source } = req.query
    let builder = db.from('formation_info_requests').select(contactFields, { count: 'exact' })
    if (status && status !== 'all') {
      if (!['new','in_progress','completed'].includes(status)) throw invalid('Statut de demande invalide.')
      builder = builder.eq('status', status)
    }
    if (source && source !== 'all') {
      if (!['formation_france','ecoles_partenaires'].includes(source)) throw invalid('Source de demande invalide.')
      builder = builder.eq('formation_source', source)
    }
    const text = searchText(req.query.q)
    if (text) builder = builder.or(`email.ilike.%${text}%,school_name.ilike.%${text}%,formation_title.ilike.%${text}%`)
    await list(builder.order('created_at', { ascending: false }).order('id', { ascending: false }), req, res)
  }))
  router.get('/formation-requests/:id', run(async (req, res) => {
    const { data } = await query(db.from('formation_info_requests').select(`${contactFields},message`)
      .eq('id', identifier(req.params.id)).maybeSingle())
    if (!data) return res.status(404).json({ message: 'Demande introuvable.' })
    res.json({ item: data })
  }))
  router.patch('/formation-requests/:id', run(async (req, res) => {
    const { status } = req.body || {}
    if (!['new','in_progress','completed'].includes(status)) throw invalid('Statut de demande invalide.')
    await rpc('backoffice_change_formation_request', {
      p_actor: req.user.id, p_id: identifier(req.params.id), p_status: status, p_reason: mutationReason(req.body, true)
    })
    res.json({ status })
  }))
  router.get('/orientation-callbacks', run(async (req, res) => {
    const { status, q } = req.query
    let builder = db.from('orientation_callback_slots').select('id,starts_at,status,user_id,phone,booked_at,created_at', { count: 'exact' })
    if (status && status !== 'all') {
      if (!['open','booked','completed','cancelled'].includes(status)) throw invalid('Statut de rendez-vous invalide.')
      builder = builder.eq('status', status)
      if (status === 'open') builder = builder.gt('starts_at', new Date().toISOString())
    }
    const phone = searchText(q)
    if (phone) builder = builder.ilike('phone', `%${phone}%`)
    await list(builder.order('starts_at', { ascending: status === 'open' || status === 'booked' }).order('id'), req, res, (row) => row, withCallbackStudents)
  }))
  router.post('/orientation-callbacks', run(async (req, res) => {
    const { date, time } = req.body || {}
    if (typeof date !== 'string' || typeof time !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw invalid('Indique une date et une heure valides.')
    try {
      const id = await rpc('backoffice_publish_callback', { p_actor: req.user.id, p_local: `${date}T${time}:00` })
      res.status(201).json({ id })
    } catch (error) {
      if (['22007','22008','22023'].includes(error.code)) throw invalid('Choisis une date et une heure futures et non ambiguës en heure de Paris.')
      if (error.code === '23505') return res.status(409).json({ message: 'Ce créneau chevauche un rendez-vous déjà publié.' })
      throw error
    }
  }))
  router.patch('/orientation-callbacks/:id', run(async (req, res) => {
    const { status, expectedStatus } = req.body || {}
    if (!['completed','cancelled'].includes(status) || !['open','booked'].includes(expectedStatus)) throw invalid('Statut de rendez-vous invalide.')
    await rpc('backoffice_change_callback', {
      p_actor: req.user.id, p_id: identifier(req.params.id, true), p_expected_status: expectedStatus, p_status: status, p_reason: mutationReason(req.body, true)
    })
    res.json({ status })
  }))
  router.get('/overview', run(async (req, res) => res.json(await rpc('backoffice_overview'))))
  router.get('/selection-activity', (req, res) => waitForSelectionActivity(req, res, 'admin'))
  router.get('/student-growth', run(async (req, res) => {
    const days = Number(req.query.days ?? 30)
    if (![30,90,365].includes(days)) throw invalid('Periode invalide.')
    const { department, activity } = parseStatsFilters(req.query)
    try {
      res.json(await rpc('backoffice_student_growth', { p_days: days, p_department: department, p_activity: activity }))
    } catch (error) {
      if (['42883', 'PGRST202'].includes(error.code)) {
        throw Object.assign(new Error('BACKOFFICE_USER_STATS_MIGRATION_REQUIRED'), { code: 'BACKOFFICE_USER_STATS_MIGRATION_REQUIRED' })
      }
      throw error
    }
  }))
  router.get('/users', run(async (req, res) => {
    const { limit, offset } = pagination(req.query)
    const status = req.query.status || 'all'
    const type = req.query.type || 'all'
    if (!['all','active','suspended'].includes(status) || !['all','school','student'].includes(type)) throw invalid('Filtre invalide.')
    const { department, activity } = parseStatsFilters(req.query)
    try {
      res.json({ ...await rpc('backoffice_users', { p_query: searchText(req.query.q), p_status: status, p_type: type, p_limit: limit, p_offset: offset, p_department: department, p_activity: activity }), limit, offset })
    } catch (error) {
      if (['42883', 'PGRST202'].includes(error.code)) {
        throw Object.assign(new Error('BACKOFFICE_USER_STATS_MIGRATION_REQUIRED'), { code: 'BACKOFFICE_USER_STATS_MIGRATION_REQUIRED' })
      }
      throw error
    }
  }))
  router.get('/users/:id', run(async (req, res) => {
    const id = identifier(req.params.id, true)
    const users = await rpc('backoffice_users', { p_user_id: id })
    if (!users.items.length) return res.status(404).json({ message: 'Compte introuvable.' })
    const [profile, extraInfo, schools, memberships, orientationResponses, orientationAnalysis, recommendations, recommendationConsent] = await Promise.all([
      query(db.from('profiles').select('id,first_name,last_name,age,department,school,phone_number,contact_preference,created_at').eq('id', id).maybeSingle()),
      query(db.from('informations_complementaires').select('question_id,answer_text,created_at').eq('user_id', id).like('question_id', 'orientation_%').neq('question_id','orientation_recommendations').order('created_at',{ ascending:false }).order('id',{ ascending:false })),
      query(db.from('companies').select('id,name,approved_at').eq('owner_id', id)),
      query(db.from('school_portal_members').select('id,company_id,role').eq('user_id', id)),
      query(db.from('user_responses').select('id,question_id,response,created_at,questions(content)').eq('user_id', id).eq('questionnaire_type', 'inscription').order('question_id').order('id')),
      query(db.from('user_results').select('id,job_recommendations,updated_at').eq('user_id', id).eq('questionnaire_type', 'inscription').order('updated_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle()),
      query(db.from('informations_complementaires').select('question_id,answer_text').eq('user_id',id).eq('question_id','orientation_recommendations').order('created_at',{ ascending:false }).order('id',{ ascending:false }).limit(1)),
      query(db.from('school_recommendation_consents').select('granted_at,revoked_at').eq('user_id', id).maybeSingle())
    ])
    const consent = recommendationConsent.data
    res.json({ user: users.items[0], profile: profile.data, recommendationSharing: Boolean(consent?.granted_at && !consent.revoked_at), extraInfo: [...(recommendations.data || []),...(extraInfo.data || [])], schools: schools.data || [], memberships: memberships.data || [], orientationResponses: orientationResponses.data || [], orientationAnalysis: orientationAnalysis.data, protectedAdmin: isProtectedAdmin(id) })
  }))
  router.patch('/users/:id', run(async (req, res) => {
    const id = identifier(req.params.id, true)
    res.json({ item: await change(req, 'profile', id, validatePatch(req.body, profileFields)) })
  }))
  router.post('/users/:id/:action(suspend|reactivate)', run(async (req, res) => {
    const id = identifier(req.params.id, true)
    if (isProtectedAdmin(id)) return res.status(403).json({ message: 'Les comptes administrateurs sont proteges.' })
    const reason = mutationReason(req.body, true)
    const suspended = req.params.action === 'suspend'
    const args = { p_actor: req.user.id, p_user_id: id, p_suspended: suspended, p_reason: reason }
    const pending = await rpc('backoffice_account_change', args)
    const { error } = await db.auth.admin.updateUserById(id, { ban_duration: suspended ? '876000h' : 'none' })
    if (error) return res.status(502).json({ error: 'AUTH_SYNC_PENDING', message: 'Le compte reste bloque. La synchronisation Auth a echoue ; reessayez cette action.' })
    res.json({ item: await rpc('backoffice_account_change', { ...args, p_revision: pending.revision }) })
  }))

  router.get('/school-options', run(async (req, res) => res.json({ items: await rpc('search_partner_schools', { p_query: searchText(req.query.q),p_limit: 20 }) })))
  router.get('/school-registrations', run(async (req, res) => {
    let builder = db.from('school_registration_requests')
      .select('id,school_name,email,contact_first_name,contact_last_name,created_at,company_id', { count: 'exact' })
      .order('created_at', { ascending: false }).order('id')
    const search = searchText(req.query.q)
    if (search) builder = builder.or(`school_name.ilike.%${search}%,email.ilike.%${search}%,contact_first_name.ilike.%${search}%,contact_last_name.ilike.%${search}%`)
    await list(builder, req, res)
  }))
  router.get('/parent-kit-leads', run(async (req, res) => {
    let builder = db.from('parent_kit_leads')
      .select('id,first_name,last_name,email,phone,marketing_consent,source,download_count,email_sent,created_at,updated_at', { count: 'exact' })
      .order('created_at', { ascending: false }).order('id')
    const search = searchText(req.query.q)
    if (search) builder = builder.or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`)
    await list(builder, req, res)
  }))
  router.get('/parent-kit-leads/export.csv', run(async (req, res) => {
    let builder = db.from('parent_kit_leads')
      .select('first_name,last_name,email,phone,marketing_consent,download_count,email_sent,source,created_at')
      .order('created_at', { ascending: false }).order('id')
      .limit(5000)
    const search = searchText(req.query.q)
    if (search) builder = builder.or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`)
    const { data } = await query(builder)
    const header = ['prenom', 'nom', 'email', 'telephone', 'consentement', 'telechargements', 'email_envoye', 'source', 'date']
    const rows = (data || []).map((row) => [
      row.first_name,
      row.last_name,
      row.email,
      row.phone,
      row.marketing_consent ? 'oui' : 'non',
      row.download_count ?? 1,
      row.email_sent ? 'oui' : 'non',
      row.source || 'parents_page',
      row.created_at || ''
    ].map(csvSafeCell).join(';'))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="kit-parents-leads.csv"')
    res.send(`\uFEFF${[header.join(';'), ...rows].join('\n')}`)
  }))
  router.get('/schools', run(async (req, res) => {
    let builder = db.from('companies').select('id,name,email,owner_id,contact_first_name,contact_last_name,approved_at,created_at', { count: 'exact' }).order('created_at', { ascending: false }).order('id')
    const search = searchText(req.query.q)
    if (search) builder = builder.or(`name.ilike.%${search}%,email.ilike.%${search}%`)
    if (req.query.status === 'active') builder = builder.not('approved_at', 'is', null)
    else if (req.query.status === 'inactive') builder = builder.is('approved_at', null)
    else if (req.query.status && req.query.status !== 'all') throw invalid('Statut invalide.')
    await list(builder, req, res)
  }))
  router.get('/schools/:id', run(async (req, res) => {
    const id = identifier(req.params.id)
    const company = await query(db.from('companies').select('id,name,email,owner_id,contact_first_name,contact_last_name,approved_at,created_at').eq('id', id).single())
    const members = await query(db.from('school_portal_members').select('id,user_id,role,created_at').eq('company_id', id))
    const identities = await Promise.all([company.data.owner_id, ...(members.data || []).map((member) => member.user_id)].filter(Boolean).map(async (userId) => {
      const data = await rpc('backoffice_users', { p_user_id: userId })
      return data.items[0]
    }))
    res.json({ item: company.data, members: members.data || [], accounts: identities.filter(Boolean) })
  }))
  router.patch('/schools/:id', run(async (req, res) => res.json({ item: await change(req,'school',identifier(req.params.id),validatePatch(req.body,schoolFields)) })))
  router.post('/schools/:id/:action(approve|revoke)', run(async (req, res) => {
    mutationReason(req.body, true)
    res.json({ item: await change(req,`school_${req.params.action}`,identifier(req.params.id),{}) })
  }))

  router.get('/formations', run(async (req, res) => {
    const source = req.query.source || 'national'
    const search = searchText(req.query.q)
    let builder
    if (source === 'national') {
      builder = db.from('formation_france').select(canonicalFormationColumns('id,nm,fl,nmc,etab_nom,commune,departement,region,fiche,etab_url'), { count: 'exact' }).order('id')
      if (search) builder = builder.or(`nmc.ilike.%${search}%,etab_nom.ilike.%${search}%,commune.ilike.%${search}%`)
    } else if (source === 'custom') {
      builder = db.from('custom_school_formations').select('*', { count: 'exact' }).order('created_at', { ascending: false }).order('id')
      if (search) builder = builder.or(`title.ilike.%${search}%,city.ilike.%${search}%`)
      if (req.query.company_id) builder = builder.eq('company_id',identifier(req.query.company_id))
    } else throw invalid('Source invalide.')
    await list(builder, req, res, source === 'national' ? withFormationDisplayFields : (row) => row)
  }))
  router.post('/formations/custom', run(async (req, res) => res.status(201).json({ item: await change(req,'custom',null,validatePatch(req.body,customFields,['company_id','title'])) })))
  router.patch('/formations/custom/:id', run(async (req, res) => res.json({ item: await change(req,'custom',identifier(req.params.id),validatePatch(req.body,customFields.filter((field) => field !== 'company_id'))) })))

  router.get('/partners/group-count', run(async (req, res) => {
    const { school_name, city, department } = validatePatch(req.query,['school_name','city','department'],['school_name','city'])
    let builder = db.from('ecoles_partenaires').select('id', { count: 'exact', head: true }).eq('school_name', school_name).eq('city', city)
    if (department !== undefined) {
      const code = getDepartmentCode(department)
      if (!code) throw invalid('Département du campus invalide.')
      builder = builder.eq('department',code)
    }
    const response = await query(builder)
    res.json({ total: response.count })
  }))
  router.post('/partners/group-status', run(async (req, res) => {
    mutationReason(req.body, true)
    const patch = validatePatch(req.body,['school_name','city','department','is_active'],['school_name','city'])
    if (patch.department !== undefined) {
      const code = getDepartmentCode(patch.department)
      if (!code) throw invalid('Département du campus invalide.')
      patch.department = code
    }
    if (typeof patch.is_active !== 'boolean') throw invalid('Statut requis.')
    res.json({ item: await change(req,'partner_group',null,patch) })
  }))
  router.get('/partners', run(async (req, res) => {
    let builder = db.from('ecoles_partenaires').select('*,portal_company_id', { count: 'exact' }).order('school_name').order('city').order('id')
    const search = searchText(req.query.q)
    if (search) builder = builder.or(`school_name.ilike.%${search}%,formation_name.ilike.%${search}%,city.ilike.%${search}%`)
    if (['active','inactive'].includes(req.query.status)) builder = builder.eq('is_active',req.query.status === 'active')
    else if (req.query.status && req.query.status !== 'all') throw invalid('Statut invalide.')
    await list(builder, req, res)
  }))
  router.get('/partners/:id', run(async (req, res) => res.json({ item: (await query(db.from('ecoles_partenaires').select('*').eq('id',identifier(req.params.id,true)).single())).data })))
  router.post('/partners', run(async (req, res) => res.status(201).json({ item: await change(req,'partner',null,validatePartnerPatch(req.body,['school_name','formation_name','city','department'])) })))
  router.post('/partners/campuses', run(async (req, res) => {
    const { campuses, ...body } = req.body || {}
    if (!Array.isArray(campuses) || campuses.length < 1 || campuses.length > 20) throw invalid('Saisissez de 1 à 20 campus avec leur ville et leur département.')
    const normalizedCampuses = campuses.map((campus) => {
      const location = validatePatch(campus, ['city','department'], ['city','department'])
      const department = getDepartmentCode(location.department)
      if (!department) throw invalid('Département du campus invalide.')
      return { city: location.city.replace(/\s+/g,' '), department }
    })
    if (new Set(normalizedCampuses.map(({city,department}) => `${city.toLowerCase()}|${department}`)).size !== normalizedCampuses.length) {
      throw invalid('Chaque campus doit être saisi une seule fois.')
    }
    const patch = validatePatch(body,partnerFields.filter((field) => !['city','department'].includes(field)),['school_name','formation_name'])
    try {
      res.status(201).json(await rpc('backoffice_create_partner_campuses_with_departments',{
        p_actor:req.user.id,p_patch:patch,p_campuses:normalizedCampuses,p_reason:mutationReason(req.body)
      }))
    } catch (error) {
      if (['42883','PGRST202'].includes(error.code)) {
        throw Object.assign(new Error('PARTNER_DEPARTMENTS_MIGRATION_REQUIRED'),{ code:'PARTNER_DEPARTMENTS_MIGRATION_REQUIRED' })
      }
      throw error
    }
  }))
  router.patch('/partners/:id', run(async (req, res) => res.json({ item: await change(req,'partner',identifier(req.params.id,true),validatePartnerPatch(req.body)) })))

  router.get('/selections', run(async (req, res) => {
    const { limit,offset } = pagination(req.query)
    const source = req.query.source || 'all'
    if (!['all','orientation','partner'].includes(source)) throw invalid('Origine invalide.')
    res.json({ ...await rpc('backoffice_selections',{ p_query:searchText(req.query.q),p_source:source,p_user_id:req.query.user_id ? identifier(req.query.user_id,true) : null,p_limit:limit,p_offset:offset }),limit,offset })
  }))
  router.get('/recommendations', run(async (req, res) => {
    const { limit,offset } = pagination(req.query)
    const source = req.query.source || 'all'
    if (!['all','national','partner'].includes(source)) throw invalid('Origine invalide.')
    res.json({ ...await rpc('backoffice_recommendations',{ p_query:searchText(req.query.q),p_source:source,p_user_id:req.query.user_id ? identifier(req.query.user_id,true) : null,p_limit:limit,p_offset:offset }),limit,offset })
  }))
  router.get('/results', run(async (req, res) => {
    const { limit, offset } = pagination(req.query)
    res.json({ ...await rpc('backoffice_results', { p_query: searchText(req.query.q), p_type: searchText(req.query.type), p_user_id: req.query.user_id ? identifier(req.query.user_id,true) : null, p_limit: limit, p_offset: offset }), limit, offset })
  }))
  router.get('/results/:id', run(async (req, res) => {
    const result = (await query(db.from('user_results').select('*').eq('id',identifier(req.params.id)).single())).data
    const [users, selection, recommendation] = await Promise.all([
      rpc('backoffice_users',{ p_user_id: result.user_id }),
      query(db.from('informations_complementaires').select('answer_text,created_at').eq('user_id',result.user_id).eq('question_id','orientation_final_selection').order('created_at',{ ascending: false }).order('id',{ ascending:false }).limit(1)),
      query(db.from('informations_complementaires').select('answer_text,created_at').eq('user_id',result.user_id).eq('question_id','orientation_recommendations').order('created_at',{ ascending: false }).order('id',{ ascending:false }).limit(1))
    ])
    let selections = []
    try {
      const raw = selection.data?.[0]?.answer_text
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      selections = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.candidates) ? parsed.candidates : []
    } catch { selections = [] }
    selections = selections.filter((candidate) => typeof candidate === 'string' || (candidate && typeof candidate === 'object' && !Array.isArray(candidate)))
    let recommendations = selections
    if (recommendation.data?.length) {
      try {
        const raw = recommendation.data[0].answer_text
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
        recommendations = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.candidates) ? parsed.candidates : []
      } catch {
        throw Object.assign(new Error('Invalid saved recommendations'),{ code:'INVALID_RECOMMENDATIONS' })
      }
    }
    res.json({ item: result, user: users.items[0], selections, selectionRecorded: Boolean(selection.data?.length),recommendations,recommendationsRecorded:Boolean(recommendation.data?.length || selection.data?.length) })
  }))
  router.get('/audit', run(async (req, res) => {
    let builder = db.from('backoffice_audit').select('*', { count: 'exact' }).order('created_at', { ascending: false }).order('id', { ascending: false })
    const search = searchText(req.query.q)
    if (search) builder = builder.or(`action.ilike.%${search}%,resource_id.ilike.%${search}%`)
    if (req.query.actor_id) builder = builder.eq('actor_id',identifier(req.query.actor_id,true))
    await list(builder, req, res)
  }))
  return router
}