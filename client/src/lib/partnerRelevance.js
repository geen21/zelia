// Sponsored offers use the catalogue scorer, but require evidence in the
// programme title; a broad school domain cannot qualify an unrelated offer.
import { buildFormationRelevanceProfile, normalizeRelevanceText, scoreFormationRelevance } from './formationRelevance.js'
import { FORMATION_PREFERENCE_LEVELS, candidateMatchesTargetStudyLevel, getTargetStudyLevel, inferFormationStudyLevel } from './formationLevel.js'
import { getNationalAcademicGrade, getNationalDiplomaFormat, NATIONAL_FORMAT_PATTERNS } from './nationalFormationMatching.js'
import { getDepartmentCode } from './departments.js'

export const PARTNER_PRIORITY_MAX_BONUS = 5
const MIN_PARTNER_TITLE_COVERAGE = 0.3

function parseAnswerList(raw) {
  if (!raw) return []
  let list
  try {
    const parsed = JSON.parse(raw)
    list = Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    list = String(raw).split(/[,;|\n]/)
  }
  return [...new Set(list.map((value) => normalizeRelevanceText(value).replace(/ /g, '_')).filter(Boolean))]
}

export function buildPartnerMatchingProfile(pickFirstValue) {
  const formationPreferences = parseAnswerList(pickFirstValue('orientation_formation_preferences'))
  return {
    career_domains: parseAnswerList(pickFirstValue('orientation_career_domains')),
    formation_preferences: formationPreferences,
    target_level: formationPreferences.length ? '' : pickFirstValue('orientation_target_level')
  }
}

export function getPartnerPriorityBonus(partner) {
  const priority = Math.max(0, Math.min(100, Number(partner?.results_priority) || 0))
  return (priority / 100) * PARTNER_PRIORITY_MAX_BONUS
}

export function getPartnerRankScore(partner) {
  const score = Number(partner?.match_score)
  return (Number.isFinite(score) ? score : 0) + getPartnerPriorityBonus(partner)
}

export function groupPartnerSchools(partners = []) {
  const groups = new Map()
  const companyByName = new Map()
  const schoolName = (partner) => normalizeRelevanceText(partner.school_name)
  for (const partner of partners) {
    const name = schoolName(partner)
    if (partner.portal_company_id && name) companyByName.set(name, partner.portal_company_id)
  }
  for (const partner of partners) {
    const name = schoolName(partner)
    const company = partner.portal_company_id || companyByName.get(name)
    const key = company ? `company:${company}` : name ? `name:${name}` : `offer:${partner.id}`
    if (!groups.has(key)) groups.set(key, { key, school: partner.school_name, offers: new Map() })
    const offers = groups.get(key).offers
    const offerKey = [partner.formation_name, partner.city, partner.diploma_level].map(normalizeRelevanceText).join('|')
      + `|${getDepartmentCode(partner.department)}`
    if (!offers.has(offerKey)) offers.set(offerKey, partner)
  }
  return [...groups.values()].map((group) => ({ ...group, offers: [...group.offers.values()] }))
}

function isSameCity(left, right) {
  const a = normalizeRelevanceText(left)
  const b = normalizeRelevanceText(right)
  if (!a || !b) return false
  return a === b
}

function matchesPreferredFormat(partner, preferences) {
  const formats = preferences.filter((value) => Object.hasOwn(NATIONAL_FORMAT_PATTERNS, value))
  if (!formats.length || preferences.length !== formats.length) return true
  const title = { nm: [partner.formation_name] }
  const format = getNationalDiplomaFormat(title) || getNationalDiplomaFormat({ nmc: partner.diploma_level })
  return formats.includes(format) || (formats.includes('master') && !['bachelor', 'licence', 'bts', 'but'].includes(format)
    && getNationalAcademicGrade({ ...title, fl: [partner.diploma_level] }) === 'master')
}

export function rankPartnerFormations(partners = [], { analysis, profile = {}, userCity = '' } = {}) {
  const relevanceProfile = buildFormationRelevanceProfile({ analysis, profile })
  if (!relevanceProfile.groups.length) return []

  const targetLevel = getTargetStudyLevel(profile)
  const preferences = Array.isArray(profile.formation_preferences) ? profile.formation_preferences : []
  const preferredLevels = new Set([...preferences.map((value) => FORMATION_PREFERENCE_LEVELS[value]), targetLevel].filter(Boolean))

  return partners
    .map((partner) => {
      if (partner.is_active === false || partner.show_in_results === false || !matchesPreferredFormat(partner, preferences)) return null
      const candidate = { type: 'formation', raw: partner }
      if (!candidateMatchesTargetStudyLevel(candidate, targetLevel)) return null
      const levelMatches = preferredLevels.has(inferFormationStudyLevel(candidate))
      const relevance = scoreFormationRelevance({ raw: { formation_name: partner.formation_name } }, relevanceProfile, { levelMatches })
      if (relevance.coverage < MIN_PARTNER_TITLE_COVERAGE) return null
      const ranked = { ...partner, match_score: relevance.score, match_reason: relevance.reason }
      return { partner: ranked, rank: getPartnerRankScore(ranked), local: isSameCity(userCity, partner.city) }
    })
    .filter(Boolean)
    // Same formation offered in several campuses: the user's city comes first.
    .sort((left, right) => right.rank - left.rank
      || Number(right.local) - Number(left.local)
      || String(left.partner.id).localeCompare(String(right.partner.id)))
    .map(({ partner }) => partner)
}
