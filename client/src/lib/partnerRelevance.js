// Sponsored offers use the catalogue scorer, but require evidence in the
// programme title; a broad school domain cannot qualify an unrelated offer.
import {
  buildFormationExplorationProfile, buildFormationRelevanceProfile, normalizeRelevanceText, scoreFormationRelevance
} from './formationRelevance.js'
import { FORMATION_PREFERENCE_LEVELS, candidateMatchesTargetStudyLevel, getTargetStudyLevel, inferFormationStudyLevel } from './formationLevel.js'
import { getNationalAcademicGrade, getNationalDiplomaFormat, NATIONAL_FORMAT_PATTERNS } from './nationalFormationMatching.js'
import { getDepartmentCode } from './departments.js'

const MIN_PARTNER_EXPLORATION_COVERAGE = 0.6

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

export function getPartnerPriority(partner) {
  return Math.max(0, Math.min(100, Number(partner?.results_priority) || 0))
}

export function comparePartnerMatches(left, right) {
  return right.match_score - left.match_score || getPartnerPriority(right) - getPartnerPriority(left)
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
  const explorationProfile = buildFormationExplorationProfile(relevanceProfile, profile)
  if (!relevanceProfile.groups.length && !explorationProfile.groups.length) return []

  const targetLevel = getTargetStudyLevel(profile)
  const preferences = Array.isArray(profile.formation_preferences) ? profile.formation_preferences : []
  const preferredLevels = new Set([...preferences.map((value) => FORMATION_PREFERENCE_LEVELS[value]), targetLevel].filter(Boolean))

  const direct = []
  const related = []
  for (const partner of partners) {
    if (partner.is_active === false || partner.show_in_results === false || !matchesPreferredFormat(partner, preferences)) continue
    const candidate = { type: 'formation', raw: partner }
    if (!candidateMatchesTargetStudyLevel(candidate, targetLevel)) continue
    const levelMatches = preferredLevels.has(inferFormationStudyLevel(candidate))
    const { formation_name, diploma_level } = partner
    const relevance = scoreFormationRelevance({ raw: { formation_name, diploma_level } }, relevanceProfile, {
      levelMatches, explorationProfile
    })
    if (!relevance.relevant || (relevance.exploratory && relevance.coverage < MIN_PARTNER_EXPLORATION_COVERAGE)) continue
    const pool = relevance.exploratory ? related : direct
    pool.push({ ...partner, match_score: relevance.score, match_reason: relevance.reason })
  }

  // Only fall back to a strong thematic link when the eligible campuses have no verified diploma.
  return (direct.length ? direct : related).sort((left, right) => comparePartnerMatches(left, right)
    || Number(isSameCity(userCity, right.city)) - Number(isSameCity(userCity, left.city))
    || String(left.id).localeCompare(String(right.id)))
}
