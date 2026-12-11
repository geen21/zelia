import { PERSONALITY_SECTION_TITLES, readPersonalitySummary } from '../../client/src/lib/orientationPersonality.js'
import { enforceOrientationRecommendationQuality } from './orientationRecommendationGuard.js'
import { zeliaGeminiText } from './zeliaGemini.js'

const sectionKeys = ['motivation', 'learning', 'environment', 'nextSteps']
const text = { type: 'STRING' }
const list = (items, minItems, maxItems) => ({ type: 'ARRAY', items, minItems, maxItems })
const object = (properties) => ({ type: 'OBJECT', properties, required: Object.keys(properties) })

const analysisProperties = {
  personalityType: text,
  personalitySummary: list(text, 3, 3),
  personalitySections: object(Object.fromEntries(sectionKeys.map((key) => [key, list(text, 1, 1)]))),
  skillsAssessment: text,
  jobRecommendations: list(object({ title: text, skills: list(text, 3, 4) }), 6, 6),
  studyRecommendations: list(object({ degree: text, type: text }), 6, 6)
}

export function orientationAnalysisSchema(accepted, signals = {}) {
  const ids = Object.keys(signals)
  return object(Object.fromEntries(
    Object.entries(analysisProperties).filter(([field]) => !Object.hasOwn(accepted, field))
      .map(([field, schema]) => field === 'studyRecommendations' && ids.length
        ? [field, list(object({ degree: text, type: text, signalId: { ...text, enum: ids } }), 6, 6)]
        : [field, schema])
  ))
}

export const ORIENTATION_ANALYSIS_SECTION_GUIDE = sectionKeys
  .map((key, index) => `${key} : ${PERSONALITY_SECTION_TITLES[index]}`)
  .join(' ; ')

function cleanText(text) {
  return typeof text === 'string' ? text.replace(/\*\*/g, '').trim() : ''
}

function cleanPersonalityText(value) {
  return cleanText(value)
    .replace(/\(?\bQ\s*\d+\b\s*:?\)?/gi, '')
    .replace(/\b(?:questions?|réponses?|items?)\s+\d+\)?\s*:?/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim()
}

function countWords(text) {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length
}

export function readOrientationAnalysis(payload, { personaName, formationPreferences, signals = {}, accepted }) {
  const finishReason = payload?.candidates?.[0]?.finishReason
  if (finishReason !== 'STOP') {
    return { accepted, issues: [finishReason === 'MAX_TOKENS' ? 'La réponse a été tronquée.' : 'La réponse n’est pas terminée.'] }
  }

  let reply
  try {
    reply = JSON.parse(zeliaGeminiText(payload, ''))
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return { accepted, issues: ['La réponse doit être un objet JSON complet.'] }
  }
  if (!reply || typeof reply !== 'object' || Array.isArray(reply)) {
    return { accepted, issues: ['La réponse doit être un objet JSON complet.'] }
  }
  const result = { ...reply, ...accepted }

  const personalityType = personaName || cleanText(result.personalityType)
  const personalitySummary = readPersonalitySummary(result.personalitySummary).map(cleanPersonalityText)
  const sections = sectionKeys.map((key) => {
    const paragraphs = result.personalitySections?.[key]
    return Array.isArray(paragraphs) ? paragraphs.map(cleanPersonalityText).filter(Boolean).join(' ') : ''
  })
  const counts = sections.map(countWords)

  const jobs = Array.isArray(result.jobRecommendations)
    ? result.jobRecommendations.map((job) => ({
      title: cleanText(job?.title),
      skills: Array.isArray(job?.skills) ? job.skills.map(cleanText).filter(Boolean) : []
    }))
    : []
  const requireSignal = Object.keys(signals).length > 0
  const studies = Array.isArray(result.studyRecommendations)
    ? result.studyRecommendations.filter((study) => cleanText(study?.degree) && cleanText(study?.type))
      .map(({ degree, type, signalId }) => ({
        degree: cleanText(degree), type: cleanText(type), ...(requireSignal && { signalId, signalLabel: signals[signalId] })
      }))
    : []
  const recommendations = enforceOrientationRecommendationQuality({
    jobRecommendations: jobs, studyRecommendations: studies, formationPreferences
  })
  const skillsAssessment = cleanText(result.skillsAssessment)
    .split(/\r?\n/).map(cleanPersonalityText).filter(Boolean).join('\n')

  const issues = {}
  if (!personalityType) issues.personalityType = 'Le profil manque.'
  if (personalitySummary.length !== 3 || new Set(personalitySummary).size !== 3 ||
      personalitySummary.some((line) => countWords(line) === 0 || countWords(line) > 32)) {
    issues.personalitySummary = 'Écris trois phrases courtes et distinctes dans personalitySummary, une idée par phrase.'
  }
  const invalidSections = sectionKeys.filter((_, index) => counts[index] < 12 || counts[index] > 160)
  if (invalidSections.length) {
    issues.personalitySections = `Rubriques absentes, à peine esquissées ou trop longues : ${invalidSections.join(', ')}. Développe chaque rubrique en un paragraphe ; vise environ 300 mots sur l’ensemble.`
  }
  if (!skillsAssessment) issues.skillsAssessment = 'Les points forts manquent.'
  if (!recommendations.jobRecommendations.length) issues.jobRecommendations = 'Les métiers manquent.'
  if (!recommendations.studyRecommendations.length) issues.studyRecommendations = 'Les pistes d’études manquent.'
  else if (requireSignal && studies.some((study) => !Object.hasOwn(signals, study.signalId))) {
    issues.studyRecommendations = 'Chaque piste doit expliquer son lien avec un repère fourni et reprendre son signalId exact.'
  }
  if (Object.keys(issues).length) {
    const fields = { ...result, personalityType, personalitySummary, ...recommendations }
    return {
      accepted: Object.fromEntries(Object.keys(analysisProperties)
        .filter((field) => !Object.hasOwn(issues, field))
        .map((field) => [field, fields[field]])),
      issues: Object.values(issues)
    }
  }

  return {
    analysis: {
      personalityType,
      personalitySummary,
      personalityAnalysis: sections.map((paragraph, index) => `## ${PERSONALITY_SECTION_TITLES[index]}\n${paragraph}`).join('\n\n'),
      skillsAssessment,
      ...recommendations
    }
  }
}
