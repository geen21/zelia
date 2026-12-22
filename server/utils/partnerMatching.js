// Partner (sponsored) matching for /api/ecoles/matched. The scoring lives in
// client/src/lib/partnerRelevance.js so sponsored results use exactly the same
// relevance rules as national catalog results.
import { buildPartnerMatchingProfile, rankPartnerFormations } from '../../client/src/lib/partnerRelevance.js'
import {
  getDepartmentCode, getDepartmentCodes, getStudyDepartmentCodes, parseDepartmentSelection, STUDY_DEPARTMENT_QUESTION_ID
} from '../../client/src/lib/departments.js'

export { buildPartnerMatchingProfile }

export async function fetchActivePartnerFormations(db, { resultsOnly = false, department = '' } = {}) {
  const formations = []
  const pageSize = 1000
  const departments = getDepartmentCodes(department)
  for (let offset = 0; ; offset += pageSize) {
    let query = db.from('ecoles_partenaires').select('*').eq('is_active', true)
    if (resultsOnly) query = query.eq('show_in_results', true)
    if (departments.length === 1) query = query.eq('department', departments[0])
    else if (departments.length > 1) query = query.in('department', departments)
    const { data, error } = await query
      .order('school_name')
      .order('city')
      .order('id')
      .range(offset, offset + pageSize - 1)
    if (error) throw error
    formations.push(...(data || []))
    if (!data || data.length < pageSize) return formations
  }
}

// Public list behind /legal/partenaires: school names and campus cities only, never contact details.
export async function fetchActivePartnerDirectory(db) {
  const schools = new Map()
  for (const { school_name: schoolName, city } of await fetchActivePartnerFormations(db)) {
    const name = String(schoolName || '').trim()
    if (!name) continue
    if (!schools.has(name)) schools.set(name, new Set())
    if (city?.trim()) schools.get(name).add(city.trim())
  }
  const byName = (a, b) => a.localeCompare(b, 'fr')
  return [...schools.keys()].sort(byName).map((name) => ({ name, cities: [...schools.get(name)].sort(byName) }))
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string' || !value.trim()) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function matchingContext({ pickFirstValue, analysisResult, userCity = '' }) {
  return {
    analysis: {
      jobRecommendations: parseJsonArray(analysisResult?.job_recommendations),
      studyRecommendations: parseJsonArray(analysisResult?.study_recommendations)
    },
    profile: buildPartnerMatchingProfile(pickFirstValue),
    userCity: userCity || pickFirstValue('orientation_city')
  }
}

export function matchPartnerFormations(formations, options) {
  return rankPartnerFormations(formations, matchingContext(options))
}

// Only the latest declared preferences and saved analysis drive matching, never past offers or likes.
export async function readFormationMatchingContext(db, userId) {
  const [entries, profile, result] = await Promise.all([
    db.from('informations_complementaires')
      .select('question_id,answer_text')
      .eq('user_id', userId)
      .in('question_id', [
        'orientation_study_location', STUDY_DEPARTMENT_QUESTION_ID, 'orientation_department',
        'orientation_department_name', 'orientation_city', 'orientation_formation_preferences',
        'orientation_target_level', 'orientation_career_domains', 'orientation_strong_subjects'
      ])
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(250),
    db.from('profiles').select('department,institution_data').eq('id', userId).maybeSingle(),
    db.from('user_results').select('job_recommendations,study_recommendations')
      .eq('user_id', userId).eq('questionnaire_type', 'inscription').maybeSingle()
  ])
  if (entries.error) throw entries.error
  if (profile.error) throw profile.error
  if (result.error) throw result.error

  const pickFirstValue = (id) => (entries.data || []).find((entry) => entry.question_id === id)
    ?.answer_text?.slice(0, 12000).trim() || ''
  const institution = profile.data?.institution_data || {}
  const studyLocation = pickFirstValue('orientation_study_location')
  const selected = parseDepartmentSelection(pickFirstValue(STUDY_DEPARTMENT_QUESTION_ID))
  if (!selected.valid) {
    throw Object.assign(new Error('Les départements souhaités pour les études sont invalides.'), { status: 400 })
  }
  // Legacy near-home answers have one residence, not a union of possibly stale codes and names.
  const residence = getDepartmentCode([
    pickFirstValue('orientation_department'), pickFirstValue('orientation_department_name'),
    profile.data?.department, institution.department_name
  ])
  const departments = getStudyDepartmentCodes({ study_location: studyLocation, study_department: selected.codes }, residence)
  if (studyLocation === 'near_home' && !departments.length) {
    throw Object.assign(new Error('Renseigne au moins un département reconnu pour rechercher près de chez toi.'), { status: 400 })
  }
  const context = matchingContext({
    pickFirstValue, analysisResult: result.data,
    userCity: pickFirstValue('orientation_city') || institution.city || institution.ville || institution.commune
  })
  context.profile.strong_subjects = parseJsonArray(pickFirstValue('orientation_strong_subjects'))
  return { ...context, departments }
}

export { rankPartnerFormations }
