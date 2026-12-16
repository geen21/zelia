import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { createAdminRouter } from '../routes/admin.js'
import { createPlatformAdminGuard } from '../middleware/admin.js'
import { DEPARTMENTS } from '../../client/src/lib/departments.js'

process.env.SUPABASE_URL = 'https://example.invalid'
process.env.SUPABASE_ANON_KEY = 'fixture-anon-key'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-service-key'
for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD']) process.env[key] = ''

const originalFetch = globalThis.fetch
globalThis.fetch = (input, options) => {
  assert.equal(new URL(typeof input === 'string' ? input : input.url).hostname, '127.0.0.1', 'Tests must not contact remote services')
  return originalFetch(input, options)
}

const { supabase, supabaseAdmin } = await import('../config/supabase.js')
const { authenticateToken } = await import('../middleware/auth.js')
const { default: ecolesRouter } = await import('../routes/ecoles.js')
const { default: usersRouter } = await import('../routes/users.js')
const admin = { id: '11111111-1111-4111-8111-111111111111', email: 'admin@example.com' }
const student = { id: '33333333-3333-4333-8333-333333333333', email: 'student@example.com' }
const newPartnerId = '99999999-9999-4999-8999-999999999999'
const partnerTemplate = {
  school_name: 'Ecole Exemple', formation_name: 'Bachelor Informatique Web',
  domain: 'Informatique', diploma_level: 'Bac+3', city: 'Bordeaux', department: '33',
  is_active: true, show_in_results: true, results_priority: 0
}
let partners = Array.from({ length: 24 }, (_, index) => ({
  ...partnerTemplate, id: `44444444-4444-4444-8444-${String(index).padStart(12, '0')}`
}))
partners.push(
  { ...partnerTemplate, id: 'hidden', show_in_results: false },
  { ...partnerTemplate, id: 'inactive', is_active: false },
  { ...partnerTemplate, id: 'unrelated', formation_name: 'Licence Histoire', domain: 'Histoire', results_priority: 100 }
)
let entries = [{ user_id: student.id, question_id: 'orientation_career_domains', answer_text: '["technologie numerique"]' }]
let profile = { id: student.id, department: '75' }
let analysis = { id: '1', user_id: student.id, questionnaire_type: 'inscription', job_recommendations: [{ title: 'Developpeur Web' }] }
let partnerErrorOffset = null
let companyLookups = 0
const attemptId = '55555555-5555-4555-8555-555555555555'
const notificationClaims = []
let selectionEvents = []
let sharingBlocks = []
const partnerRanges = []

function rowsFor(table) {
  switch (table) {
    case 'ecoles_partenaires': return partners
    case 'informations_complementaires': return entries
    case 'profiles': return profile ? [profile] : []
    case 'user_results': return analysis ? [analysis] : []
    case 'backoffice_account_suspensions': return []
    case 'companies': companyLookups += 1; return [{ id: 1, email: 'school@example.com', approved_at: '2026-10-01' }]
    case 'formation_france': return [{ id: '42' }, { id: '43' }]
    case 'school_portal_events': return selectionEvents
    case 'school_sharing_blocks': return sharingBlocks
    case 'school_catalog_links': return []
    default: throw new Error(`Unexpected table: ${table}`)
  }
}

const db = {
  from(table) {
    const filters = []
    const orders = []
    let range
    let limit
    let selectedColumns
    let deleting = false
    const matches = (row) => filters.every(([key, value, equals]) => {
      if (Array.isArray(value)) return value.includes(row[key])
      return (key === 'id' ? String(row[key]) === String(value) : row[key] === value) === equals
    })
    const result = () => {
      if (table === 'school_sharing_blocks' && !sharingBlocks) return { error: { code: 'BLOCKS_UNAVAILABLE' } }
      if (table === 'ecoles_partenaires' && range) {
        partnerRanges.push(range)
        if (range[0] === partnerErrorOffset) return { data: null, error: { message: 'Fixture partner page failure' } }
      }
      if (deleting) {
        assert.equal(table, 'informations_complementaires')
        entries = entries.filter((row) => !matches(row))
        return { data: null, error: null }
      }
      let rows = rowsFor(table).filter(matches)
      rows.sort((left, right) => {
        for (const [key, options] of orders) {
          const comparison = String(left[key] || '').localeCompare(String(right[key] || ''))
          if (comparison) return options?.ascending === false ? -comparison : comparison
        }
        return 0
      })
      if (range) rows = rows.slice(range[0], range[1] + 1)
      if (limit) rows = rows.slice(0, limit)
      if (table === 'user_results' && selectedColumns && selectedColumns !== '*') {
        rows = rows.map((row) => Object.fromEntries(selectedColumns.split(',').map((column) => {
          const key = column.trim()
          return [key, row[key]]
        })))
      }
      return { data: rows, error: null }
    }
    return {
      select(columns) { selectedColumns = columns; return this },
      eq(key, value) { filters.push([key, value, true]); return this },
      neq(key, value) { filters.push([key, value, false]); return this },
      in(key, values) { filters.push([key, values, true]); return this },
      not() { return this },
      order(key, options) { orders.push([key, options]); return this },
      range(start, end) { range = [start, end]; return this },
      limit(value) { limit = value; return this },
      delete() { deleting = true; return this },
      async insert(rows) {
        assert.equal(table, 'informations_complementaires')
        entries.push(...rows)
        return { data: null, error: null }
      },
      async maybeSingle() { const response = result(); return { ...response, data: response.data?.[0] || null } },
      async single() { return this.maybeSingle() },
      then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject) }
    }
  },
  async rpc(name, args) {
    if (name === 'orientation_attempt_state') return { data: { id: attemptId, status: args.p_attempt_id === attemptId ? 'saved' : 'superseded' } }
    if (name === 'school_record_orientation_recommendations') {
      if (args.p_attempt !== attemptId) return { error: { message: 'ORIENTATION_RECOMMENDATIONS_SUPERSEDED' } }
      assert.equal(args.p_user, student.id)
      if (args.p_candidates.length === 1 && args.p_candidates[0].id === 'formation-43') return { data: [] }
      assert.deepEqual(args.p_candidates.map(({ id, primaryPartnerOffer }) => [id, primaryPartnerOffer]),
        [['formation-42', undefined], [`partner-${newPartnerId}`, false]])
      assert.ok(args.p_candidates.every((item) => item.requestMoreInformation === undefined && item.sharingVersion === undefined))
      return { data: [1] }
    }
    if (name === 'school_dashboard') return { data: { leads: [{ leadKey: `user:${student.id}` }] } }
    if (name === 'school_claim_notification') {
      notificationClaims.push(args)
      return { data: false }
    }
    if (name === 'school_save_selection' || name === 'school_save_orientation_selection') {
      selectionEvents = JSON.parse(args.p_text).filter((item) => item.rawId && item.requestMoreInformation).map((item) => ({
        event_key: `selection:${item.rawId}`, user_id: args.p_user, channel: 'questionnaire', source: item.sourceTable,
        formation_ref: item.rawId, recipient_company_id: [newPartnerId, '42'].includes(item.rawId) ? 1 : null, sharing_version: item.sharingVersion
      }))
      entries = entries.filter((row) => row.user_id !== args.p_user || row.question_id !== 'orientation_final_selection')
      entries.push({ user_id:args.p_user,question_id:'orientation_final_selection',question_text:args.p_question,answer_text:args.p_text })
      return { data:null,error:null }
    }
    if (name === 'backoffice_users') return { data: { items: [student], total: 1 }, error: null }
    if (name === 'backoffice_create_partner_campuses_with_departments') {
      const items = args.p_campuses.map((campus,index) => ({
        ...args.p_patch,...campus,id:`ecv-campus-${index}`,is_active:true
      }))
      partners.push(...items)
      return { data:{ items,total:items.length },error:null }
    }
    assert.equal(name, 'backoffice_change')
    assert.equal(args.p_kind, 'partner')
    let item
    if (args.p_id) {
      item = partners.find((partner) => partner.id === args.p_id)
      assert.ok(item)
      Object.assign(item, args.p_patch)
    } else {
      item = { is_active: true, show_in_results: true, highlight_in_results: true, results_priority: 0, ...args.p_patch, id: newPartnerId }
      partners.push(item)
    }
    return { data: item, error: null }
  }
}
for (const client of [supabase, supabaseAdmin]) {
  client.from = db.from
  client.rpc = db.rpc
  client.auth.getUser = async (token) => ({ data: { user: token === 'admin' ? admin : student }, error: null })
}
const app = express()
app.use(express.json({ limit: '1mb' }))
app.use('/api/ecoles', ecolesRouter)
app.use('/api/users', usersRouter)
app.use('/api/admin', createAdminRouter({
  db, authenticateToken,
  requirePlatformAdmin: createPlatformAdminGuard(() => [admin]),
  isProtectedAdmin: (id) => id === admin.id
}))
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = `http://127.0.0.1:${server.address().port}/api`
async function request(path, method = 'GET', body, token = 'student') {
  return fetch(`${base}${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
}
async function matched() {
  const response = await request('/ecoles/matched')
  assert.equal(response.status, 200)
  return response.json()
}

try {
  const created = await request('/admin/partners', 'POST', {
    school_name: 'Nouvelle Ecole', formation_name: 'Bachelor Web', city: 'Nancy', department: '54',
    show_in_results: true, highlight_in_results: true, results_priority: 0
  }, 'admin')
  assert.equal(created.status, 201)
  assert.equal((await created.json()).item.show_in_results, true)
  const first = await matched()
  assert.equal(first.matched.length, 25, 'All compatible partners must be returned, including beyond the previous top 12')
  assert.ok(first.matched.findIndex((formation) => formation.id === newPartnerId) >= 12, 'A newly created partner below the previous cutoff must remain visible')
  assert.ok(first.matched.every((formation) => formation.is_active && formation.show_in_results && formation.match_score > 0))
  assert.ok(!first.matched.some((formation) => ['hidden', 'inactive', 'unrelated'].includes(formation.id)))
  const newPartnerScore = first.matched.find((formation) => formation.id === newPartnerId).match_score
  assert.ok(first.matched[0].match_score - newPartnerScore > 5, 'Fixture: the new partner is a clearly weaker match')
  const prioritized = await request(`/admin/partners/${newPartnerId}`, 'PATCH', { results_priority: 100 }, 'admin')
  assert.equal(prioritized.status, 200)
  const afterPriority = (await matched()).matched
  assert.notEqual(afterPriority[0].id, newPartnerId, 'Priority must not lift a weaker match above clearly better ones')
  assert.equal(afterPriority.find((formation) => formation.id === newPartnerId).match_score, newPartnerScore, 'Priority must not change the displayed score')
  const tiedPartnerId = partners[23].id
  const tiedPrioritized = await request(`/admin/partners/${tiedPartnerId}`, 'PATCH', { results_priority: 75 }, 'admin')
  assert.equal(tiedPrioritized.status, 200)
  assert.equal((await matched()).matched[0].id, tiedPartnerId, 'Priority orders partners with an equal match')
  entries.push(
    { user_id: student.id, question_id: 'orientation_study_location', answer_text: 'near_home' },
    { user_id: student.id, question_id: 'orientation_department', answer_text: '54' },
    { user_id: student.id, question_id: 'orientation_city', answer_text: 'Nancy' }
  )
  assert.deepEqual((await matched()).matched.map((formation) => formation.id), [newPartnerId])

  const ecvCreated = await request('/admin/partners/campuses','POST',{
    school_name:'ECV',formation_name:'Bachelor Design graphique',domain:'Design graphique',
    campuses:[{city:'Paris',department:'75'},{city:'Bordeaux',department:'33'},{city:'Nantes',department:'44'}],show_in_results:true
  },'admin')
  assert.equal(ecvCreated.status,201)
  const ecvItems = (await ecvCreated.json()).items
  entries = [
    { user_id:student.id,question_id:'orientation_career_domains',answer_text:'["creation_communication"]' },
    { user_id:student.id,question_id:'orientation_study_location',answer_text:'near_home' },
    { user_id:student.id,question_id:'orientation_department',answer_text:'33' },
    { user_id:student.id,question_id:'orientation_city',answer_text:'Bordeaux' }
  ]
  analysis = { ...analysis,job_recommendations:[{ title:'Designer graphique' }] }
  assert.deepEqual((await matched()).matched.map((item) => item.id),[ecvItems.find((item) => item.city === 'Bordeaux').id])
  entries.find((entry) => entry.question_id === 'orientation_city').answer_text = 'Nantes'
  entries.find((entry) => entry.question_id === 'orientation_department').answer_text = '44'
  assert.deepEqual((await matched()).matched.map((item) => item.id),[ecvItems.find((item) => item.city === 'Nantes').id])

  partners = [
    { ...partnerTemplate, id: 'cadenelle', school_name: 'La Cadenelle', formation_name: 'Bachelor Commerce et Marketing', domain: 'Commerce', diploma_level: 'Bac+3', city: 'Marseille', department: '13' },
    { ...partnerTemplate, id: 'em-strasbourg', school_name: 'EM Strasbourg', formation_name: 'Bachelor of International Business', domain: 'Business', diploma_level: 'Bachelor', city: 'Strasbourg', department: '67' },
    { ...partnerTemplate, id: 'paris', city: 'Paris', department: '75' }
  ]
  analysis = { ...analysis, job_recommendations: [], study_recommendations: [{ degree: 'Bachelor Business et Commerce' }] }
  entries = [
    { user_id: student.id, question_id: 'orientation_study_location', answer_text: 'near_home' },
    { user_id: student.id, question_id: 'orientation_department', answer_text: '13' },
    { user_id: student.id, question_id: 'orientation_formation_preferences', answer_text: '["bachelor"]' }
  ]
  assert.deepEqual((await matched()).matched.map((item) => item.id), ['cadenelle'], 'A department-only Marseille profile must not compete with national campuses')
  entries.find((entry) => entry.question_id === 'orientation_department').answer_text = '67'
  assert.deepEqual((await matched()).matched.map((item) => item.id), ['em-strasbourg'], 'A department-only Strasbourg profile must include EM Strasbourg')
  entries.find((entry) => entry.question_id === 'orientation_department').answer_text = '02'
  assert.deepEqual((await matched()).matched, [], 'No local partner must not broaden silently to the national catalogue')
  entries.find((entry) => entry.question_id === 'orientation_department').answer_text = 'XX'
  profile = { id: student.id }
  const unknownLocation = await request('/ecoles/matched')
  assert.equal(unknownLocation.status, 400, 'Unknown near-home locations must fail explicitly')
  assert.match((await unknownLocation.json()).error, /ville|département/)
  entries.find((entry) => entry.question_id === 'orientation_study_location').answer_text = 'anywhere'
  assert.equal((await matched()).matched.length, 2, 'National mobility must not require a recognized department')

  partners = DEPARTMENTS.map(([code]) => ({ ...partnerTemplate, id: `department-${code}`, city: 'Ville du campus', department: code }))
  analysis = { ...analysis, job_recommendations: [{ title: 'Developpeur Web' }], study_recommendations: [] }
  for (const [code, name] of DEPARTMENTS) {
    entries = [
      { user_id: student.id, question_id: 'orientation_career_domains', answer_text: '["technologie_numerique"]' },
      { user_id: student.id, question_id: 'orientation_study_location', answer_text: 'near_home' },
      { user_id: student.id, question_id: 'orientation_department', answer_text: code }
    ]
    const byCode = await matched()
    assert.equal(byCode.userDepartment, code, code)
    assert.ok(byCode.matched.some((item) => item.id === `department-${code}`), code)
    assert.ok(byCode.matched.every((item) => item.department === code), `${code} must only return campuses in the department`)
    entries[2] = { user_id: student.id, question_id: 'orientation_department_name', answer_text: name }
    assert.deepEqual((await matched()).matched.map((item) => item.id), byCode.matched.map((item) => item.id), name)
  }
  entries = [
    { user_id: student.id, question_id: 'orientation_career_domains', answer_text: '["technologie_numerique"]' },
    { user_id: student.id, question_id: 'orientation_study_location', answer_text: 'near_home' }
  ]
  profile = { id: student.id, department: '13' }
  assert.equal((await matched()).userDepartment, '13', 'The saved profile department must be used when orientation answers omit it')

  partners = [
    { ...partnerTemplate, id:'muret',city:'Muret',department:'31' },
    { ...partnerTemplate, id:'toulouse',city:'Toulouse',department:'31' },
    { ...partnerTemplate, id:'nice',city:'Nice',department:'06' },
    { ...partnerTemplate, id:'cannes',city:'Cannes',department:'06' },
    { ...partnerTemplate, id:'valbonne',city:'Valbonne',department:'06' },
    { ...partnerTemplate, id:'wrong-paris',city:'Paris',department:'75' },
    { ...partnerTemplate, id:'missing-department',city:'Muret',department:null }
  ]
  profile = { id: student.id,department:'31',institution_data:{city:'Toulouse',department_name:'Paris'} }
  assert.deepEqual(new Set((await matched()).matched.map((row) => row.id)),new Set(['muret','toulouse']),'Muret is local even when the profile city is Toulouse')
  profile.department = '06'
  assert.deepEqual(new Set((await matched()).matched.map((row) => row.id)),new Set(['nice','cannes','valbonne']),'All matching cities in the department are eligible, regardless of the stored city')
  entries = [
    { user_id: student.id, question_id: 'orientation_study_location', answer_text: 'near_home' },
    { user_id: student.id, question_id: 'orientation_study_department', answer_text: '["06","75"]' }
  ]
  profile = { id: student.id }
  const multiDepartment = await matched()
  assert.deepEqual(new Set(multiDepartment.matched.map((row) => row.id)), new Set(['nice','cannes','valbonne','wrong-paris']))
  assert.deepEqual(multiDepartment.userDepartments, ['06', '75'])
  const evidence = { signalId: 'r813', signalIds: ['r813', 'domaine1'], signalLabel: 'Créer des applications' }
  const degree = 'Licence Informatique'
  const title = 'Développeur web'
  const previousAnalysis = analysis
  analysis = {
    ...analysis,
    job_recommendations: [{ ...evidence, title, training: degree }],
    study_recommendations: [{ ...evidence, jobTitle: title, degree }]
  }
  entries.push({ user_id: student.id, question_id: 'orientation_formation_preferences', answer_text: '["bachelor","licence"]' })
  entries[1].answer_text = '["26"]'
  assert.deepEqual((await matched()).matched, [], 'No compatible campus in the selected department')
  entries[1].answer_text = '["06"]'
  const related = (await matched()).matched
  assert.deepEqual(new Set(related.map((row) => row.id)), new Set(['nice', 'cannes', 'valbonne']))
  assert.ok(related.every((row) => row.match_score === 79 && row.match_reason === degree))
  entries.pop()
  analysis = previousAnalysis
  entries[0].answer_text = 'both'
  entries[1].answer_text = '[]'
  profile = { id: student.id, department: '75' }
  assert.ok((await matched()).matched.some((row) => row.id === 'wrong-paris'), 'N’importe où keeps the national mobility of the registration department')
  entries[0].answer_text = 'near_home'
  profile = { id: student.id,institution_data:{city:'Muret'} }
  assert.equal((await request('/ecoles/matched')).status,400,'A city alone must not silently infer or broaden the department')

  entries = []
  profile = { id: student.id }
  analysis = { ...analysis, job_recommendations: [] }
  assert.deepEqual((await matched()).matched, [], 'No profile signals must not return an unpersonalized catalog')
  const studyPartner = {
    ...partnerTemplate, id: 'study-only', formation_name: 'BTS Services informatiques aux organisations',
    domain: '', diploma_level: 'Bac+2'
  }
  partners.push(studyPartner)
  entries = [{ user_id: student.id, question_id: 'orientation_formation_preferences', answer_text: '["bts"]' }]
  analysis = { ...analysis, study_recommendations: JSON.stringify([{ degree: 'BTS SIO' }]) }
  const studyMatches = (await matched()).matched
  assert.equal(studyMatches[0]?.id, studyPartner.id, 'Studies alone must rank the corresponding formation first, including abbreviated study titles')
  assert.equal(studyMatches[0].match_score, 92)
  assert.ok(!studyMatches.some((formation) => formation.id === 'unrelated'))
  analysis = { ...analysis, study_recommendations: [] }
  entries = [{ user_id: student.id, question_id: 'orientation_career_domains', answer_text: '["technologie numerique"]' }]
  partners = Array.from({ length: 1002 }, (_, index) => ({ ...partnerTemplate, id: `partner-${String(index).padStart(4, '0')}` }))
  partnerRanges.length = 0
  assert.equal((await matched()).matched.length, 1002)
  assert.deepEqual(partnerRanges, [[0, 999], [1000, 1999]])
  partnerErrorOffset = 1000
  assert.equal((await request('/ecoles/matched')).status, 500, 'A failed page must not return partial recommendations')
  partnerErrorOffset = null

  partners.push({ ...partnerTemplate, id: newPartnerId }, { ...partnerTemplate, id: admin.id, show_in_results: false })
  const livePartner = {
    id: `partner-${newPartnerId}`, type: 'formation', sourceTable: 'ecoles_partenaires', rawId: newPartnerId,
    attemptId, requestMoreInformation: true, sharingVersion: 'orientation-dossier-v1'
  }
  const liveNational = { ...livePartner, id: 'formation-42', sourceTable: 'formation_france', rawId: '42' }
  const likes = (candidates) => request('/users/orientation-selection', 'PUT', { candidates })
  const currentSelection = () => JSON.parse(entries.find((row) => row.question_id === 'orientation_final_selection').answer_text)
  const activity = async (after = '') => (await request(`/admin/selection-activity?after=${after}`, 'GET', undefined, 'admin')).json()
  const schoolActivity = async () => (await request('/admin/schools/1/dashboard/leads/activity', 'GET', undefined, 'admin')).json()
  const initialActivity = await activity()
  const initialSchool = await schoolActivity()
  assert.equal((await request('/admin/selection-activity')).status, 403)
  assert.equal((await likes([{ ...livePartner, attemptId: student.id }])).status, 409)
  assert.equal((await likes([{ ...livePartner, rawId: student.id }])).status, 409)
  assert.equal((await likes([{ ...livePartner, rawId: admin.id }])).status, 409, 'Hidden offer')
  assert.equal((await likes([livePartner, livePartner])).status, 400)
  assert.equal((await likes([{ ...livePartner, requestMoreInformation: 'true' }])).status, 400)
  assert.equal((await likes([{ ...livePartner, type: 'metier' }])).status, 400)
  assert.deepEqual(await activity(), initialActivity)
  assert.deepEqual(await schoolActivity(), initialSchool)
  assert.equal((await likes([{ ...livePartner, raw: { highlight_in_results: false } }])).status, 200)
  const activated = await activity(initialActivity.revision)
  assert.notEqual(activated.revision, initialActivity.revision)
  const firstSchool = await schoolActivity()
  assert.notEqual(firstSchool.revision, initialSchool.revision)
  const reopened = (await (await request('/users/profile/extra-info')).json()).entries.find((row) => row.question_id === 'orientation_final_selection')
  const [savedLike] = JSON.parse(reopened.answer_text)
  assert.equal(savedLike.confirmationPending, true)
  assert.equal(savedLike.requestMoreInformation, true)
  assert.equal(savedLike.highlight_in_results, false, 'Reopening the compact partner choice preserves a disabled visual accent')
  assert.equal(savedLike.sharingVersion, undefined, 'A like cannot grant a new detailed sharing agreement')
  assert.deepEqual(notificationClaims, [{ p_company: 1, p_key: `user:${student.id}` }])
  assert.equal((await likes([liveNational, livePartner])).status, 200)
  assert.equal(currentSelection().filter((item) => item.requestMoreInformation).length, 2)
  assert.notDeepEqual(await schoolActivity(), firstSchool, 'The same school refreshes for a second formation')
  assert.equal((await likes([liveNational, { ...livePartner, requestMoreInformation: false }])).status, 200)
  assert.deepEqual(currentSelection().filter((item) => item.requestMoreInformation).map((item) => item.rawId), ['42'])
  const beforeLastRemoval = await activity()
  const schoolBeforeRemoval = await schoolActivity()
  assert.equal((await likes([{ ...liveNational, requestMoreInformation: false }])).status, 200)
  assert.notEqual((await activity(beforeLastRemoval.revision)).revision, beforeLastRemoval.revision)
  const emptySchool = await schoolActivity()
  assert.notDeepEqual(emptySchool, schoolBeforeRemoval, 'Wake the school even when the lead has disappeared')
  assert.equal(currentSelection().some((item) => item.requestMoreInformation), false)
  assert.equal(notificationClaims.length, 1, 'Neither keeping nor removing a choice should notify the same school again')

  sharingBlocks = [{ user_id: student.id, company_id: 1 }]
  assert.equal((await likes([livePartner])).status, 200)
  assert.deepEqual(await schoolActivity(), emptySchool)
  assert.equal(notificationClaims.length, 1)
  const beforeLookupError = await activity()
  sharingBlocks = null
  assert.equal((await likes([{ ...livePartner, requestMoreInformation: false }])).status, 200)
  assert.notDeepEqual(await activity(), beforeLookupError, 'A failed school lookup cannot hide a committed change from the admin')
  assert.deepEqual(await schoolActivity(), emptySchool)
  sharingBlocks = []
  const unlinked = { ...liveNational, id: 'formation-43', rawId: '43' }
  assert.equal((await likes([unlinked])).status, 200)
  assert.deepEqual(await schoolActivity(), emptySchool, 'A national formation without a validated link has no recipient')
  assert.equal((await request('/users/orientation-selection', 'POST', { candidates: [livePartner] })).status, 200)
  assert.equal(currentSelection()[0].confirmationPending, undefined)
  assert.equal((await likes([livePartner, liveNational, unlinked])).status, 200)
  assert.deepEqual(currentSelection().map((item) => item.sharingVersion), ['orientation-dossier-v1', undefined, undefined])
  assert.equal((await request('/users/orientation-selection', 'POST', { candidates: [{ ...liveNational, attemptId: student.id }] })).status, 409)
  assert.equal(currentSelection().length, 3, 'An old confirmation cannot replace the current likes')

  const recommendedPartners = Array.from({ length: 3 }, (_, index) => ({
    id: `partner-recommended-${index}`, type: 'formation', sourceTable: 'ecoles_partenaires',
    title: `Formation partenaire ${index}`, requestMoreInformation: true,
    raw: { school_name: `Ecole Partenaire ${index}`, city: 'Paris' },
    detail: { title: `Formation partenaire ${index}`, subtitle: `Ecole Partenaire ${index} - Paris`, link: `https://example.com/partner-${index}` }
  }))
  const dismissedPartners = recommendedPartners.map((candidate) => ({ ...candidate, requestMoreInformation: false }))
  const lookupsBeforeDismissal = companyLookups
  const dismissedSave = await request('/users/profile/extra-info', 'POST', { entries: [{
    question_id: 'orientation_final_selection', question_text: 'Selection finale orientation',
    answer_text: JSON.stringify(dismissedPartners)
  }] })
  assert.equal(dismissedSave.status, 200)
  assert.equal(companyLookups, lookupsBeforeDismissal, 'Deselected partners must not trigger school notifications')
  const dismissedStored = JSON.parse(entries.find((entry) => entry.question_id === 'orientation_final_selection').answer_text)
  assert.ok(dismissedStored.every((candidate) => candidate.requestMoreInformation === false))

  const beforeSnapshotLookups = companyLookups
  const snapshotSave = await request('/users/profile/extra-info','POST',{ entries:[{
    question_id:'orientation_recommendations',question_text:'Formations affichees',answer_text:JSON.stringify(recommendedPartners)
  }] })
  assert.equal(snapshotSave.status,200)
  assert.equal(companyLookups,beforeSnapshotLookups,'Recommendation snapshots must never notify schools, even with checked candidates')
  const storedSnapshot = JSON.parse(entries.find((entry) => entry.question_id === 'orientation_recommendations').answer_text)
  assert.equal(storedSnapshot.length,3)
  assert.deepEqual(storedSnapshot.map((candidate) => candidate.schoolName),['Ecole Partenaire 0','Ecole Partenaire 1','Ecole Partenaire 2'])
  const snapshotAdmin = await request('/admin/results/1','GET',undefined,'admin')
  assert.equal(snapshotAdmin.status,200)
  const showOffers = (passage, candidates) => request('/users/orientation-recommendations', 'PUT', { attemptId: passage, candidates })
  const schoolBeforeDisplay = await schoolActivity()
  const notificationsBeforeDisplay = notificationClaims.length
  assert.equal((await showOffers(attemptId, [liveNational, liveNational])).status, 400)
  assert.equal((await showOffers(student.id, [liveNational])).status, 409)
  assert.equal((await showOffers(attemptId, [liveNational, { ...livePartner, primaryPartnerOffer: false }])).status, 200)
  assert.notDeepEqual(await schoolActivity(), schoolBeforeDisplay)
  const adminBeforeUnlinked = await activity()
  const schoolBeforeUnlinked = await schoolActivity()
  assert.equal((await showOffers(attemptId, [unlinked])).status, 200)
  assert.notDeepEqual(await activity(), adminBeforeUnlinked, 'Displaying an unlinked formation refreshes the active student count')
  assert.deepEqual(await schoolActivity(), schoolBeforeUnlinked, 'No school is notified of an unlinked recommendation')
  assert.equal(notificationClaims.length, notificationsBeforeDisplay, 'Recording impressions wakes the affected school but does not notify it')
  assert.deepEqual((await snapshotAdmin.json()).recommendations,storedSnapshot)

  const recommendations = [
    ...Array.from({ length: 8 }, (_, index) => ({
      id: `formation-recommended-${index}`, type: 'formation', sourceTable: 'formation_france',
      title: `Formation nationale ${index}`, matchReason: 'Régler les micros du podcast', requestMoreInformation: true
    })),
    ...recommendedPartners
  ]
  recommendations.at(-1).requestMoreInformation = false
  const recommendationsSave = await request('/users/orientation-selection', 'POST', { candidates: recommendations })
  assert.equal(recommendationsSave.status, 200)
  const recommendationRead = await request('/users/profile/extra-info')
  assert.equal(recommendationRead.status, 200)
  const savedRecommendations = JSON.parse((await recommendationRead.json()).entries.find((entry) => entry.question_id === 'orientation_final_selection').answer_text)
  assert.equal(savedRecommendations.length, 11, 'Store all 8 national and 3 displayed partner recommendations')
  assert.equal(savedRecommendations[0].matchReason, recommendations[0].matchReason)
  const savedPartners = savedRecommendations.filter((candidate) => candidate.sourceTable === 'ecoles_partenaires')
  assert.deepEqual(savedPartners.map((candidate) => candidate.schoolName), ['Ecole Partenaire 0', 'Ecole Partenaire 1', 'Ecole Partenaire 2'])
  assert.deepEqual(savedPartners.map((candidate) => candidate.requestMoreInformation), [true, true, false])
  assert.deepEqual(savedPartners.map((candidate) => candidate.link), recommendedPartners.map((candidate) => candidate.detail.link))
  const recommendationsAdmin = await request('/admin/results/1', 'GET', undefined, 'admin')
  assert.equal(recommendationsAdmin.status, 200)
  assert.deepEqual((await recommendationsAdmin.json()).selections, savedRecommendations)

  const choices = Array.from({ length: 38 }, (_, index) => ({
    id: `choice-${index}`, type: index < 32 ? 'formation' : 'metier',
    title: `Choix ${index}`, requestMoreInformation: index < 32,
    sourceTable: index < 8 ? 'formation_france' : index < 32 ? 'ecoles_partenaires' : 'metiers',
    detail: { title: `Choix ${index}`, link: `https://example.com/formation-${index}`, description: 'Details '.repeat(300) }
  }))
  const saved = await request('/users/orientation-selection', 'POST', { candidates: choices })
  assert.equal(saved.status, 200)
  const stored = JSON.parse(entries.find((entry) => entry.question_id === 'orientation_final_selection').answer_text)
  assert.deepEqual(stored.map((candidate) => candidate.id), choices.map((candidate) => candidate.id))
  assert.ok(stored.slice(0, 32).every((candidate) => candidate.requestMoreInformation))
  const read = await request('/users/profile/extra-info')
  assert.equal(read.status, 200)
  const readChoices = JSON.parse((await read.json()).entries.find((entry) => entry.question_id === 'orientation_final_selection').answer_text)
  assert.equal(readChoices.length, 38)
  const adminResult = await request('/admin/results/1', 'GET', undefined, 'admin')
  assert.equal(adminResult.status, 200)
  assert.equal((await adminResult.json()).selections.length, 38)
  const withoutPartner = await request('/users/orientation-selection', 'POST', { candidates: dismissedPartners })
  assert.equal(withoutPartner.status, 200)
  const legacyLinks = [
    { id:'raw-link',type:'formation',requestMoreInformation:true,raw:{ link:'https://example.com/raw-link' } },
    { id:'catalogue-fiche',type:'formation',requestMoreInformation:true,fiche:'https://example.com/fiche' },
    { id:'school-link',type:'formation',requestMoreInformation:true,etab_url:'https://example.com/ecole' }
  ]
  const linksSave = await request('/users/profile/extra-info','POST',{ entries:[{
    question_id:'orientation_final_selection',question_text:'Selection finale orientation',answer_text:JSON.stringify(legacyLinks)
  }] })
  assert.equal(linksSave.status,200)
  const storedLinks = JSON.parse(entries.find((entry) => entry.question_id==='orientation_final_selection').answer_text)
  assert.deepEqual(storedLinks.map((entry) => entry.link),['https://example.com/raw-link','https://example.com/fiche','https://example.com/ecole'])
  console.log('Partner creation -> personalized API candidates, priority, all 101 departments, Muret/Toulouse and Nice/Cannes/Valbonne, exact department filters, pagination >1000 and saved choices verified with local fixtures.')
} finally {
  server.close()
  await once(server, 'close')
  globalThis.fetch = originalFetch
}
