import { BEST_MATCH_MIN_SCORE } from './formationRelevance.js'
import { comparePartnerMatches, groupPartnerSchools } from './partnerRelevance.js'

function scoreOf(value) {
  const score = typeof value === 'number' || typeof value === 'string' ? Number(value) : 0
  return score > 0 && score <= 100 ? score : 0
}

export function selectPartnerSchoolResults(partners = []) {
  const seen = new Set()
  const visible = partners
    .filter((partner) => partner?.id && partner.is_active !== false && partner.show_in_results !== false && scoreOf(partner.match_score))
    // Keep the highest-scoring campus visible, not hidden inside the school's details.
    .sort(comparePartnerMatches)
    .filter((partner) => {
      if (seen.has(String(partner.id))) return false
      seen.add(String(partner.id))
      return true
    })
  return groupPartnerSchools(visible).slice(0, 3)
}

export function mixFormationResults(formations = [], partners = []) {
  const national = [...formations]
    .sort((a, b) => scoreOf(b.matchScore) - scoreOf(a.matchScore))
    .map((formation) => ({ key: `formation-${formation.id}`, source: 'national', formation }))
  const schools = selectPartnerSchoolResults(partners).map(({ key, school, offers }) => ({
    key: `partner-school-${key}`, source: 'partner', school, formation: offers[0], offers
  }))
  const partnerFirst = scoreOf(schools[0]?.formation.match_score) > scoreOf(national[0]?.formation.matchScore)
  const [first, second] = partnerFirst ? [schools, national] : [national, schools]
  const results = []
  for (let i = 0; i < Math.max(first.length, second.length); i++) {
    if (first[i]) results.push(first[i])
    if (second[i]) results.push(second[i])
  }
  return results
}

export function getBestFormationResultKey(results, minScore = BEST_MATCH_MIN_SCORE) {
  let bestKey = null
  let bestScore = -Infinity
  for (const { key, source, formation, offers } of results) {
    const scores = source === 'partner' ? offers.map((offer) => offer.match_score) : [formation.matchScore]
    for (const value of scores) {
      const score = scoreOf(value)
      if (!score || score < minScore) continue
      if (score > bestScore) {
        bestKey = key
        bestScore = score
      }
    }
  }
  return bestKey
}