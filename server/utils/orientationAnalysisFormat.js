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
  personalitySections: object(Object.fromEntries(sectionKeys.map((key) => [key, list(text, 1, 2)]))),
  skillsAssessment: text,
  jobRecommendations: list(object({ title: text, skills: list(text, 3, 4) }), 6, 6),
  studyRecommendations: list(object({ degree: text, type: text }), 6, 6)
}

export function orientationAnalysisSchema(accepted) {
  return object(Object.fromEntries(
    Object.entries(analysisProperties).filter(([field]) => !Object.hasOwn(accepted, field))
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

export function readOrientationAnalysis(payload, { personaName, formationPreferences, accepted }) {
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
    return Array.isArray(paragraphs) ? paragraphs.map(cleanPersonalityText).filter(Boolean) : []
  })
  const counts = sections.map((paragraphs) => paragraphs.reduce((total, paragraph) => total + countWords(paragraph), 0))
  const wordCount = counts.reduce((total, count) => total + count, 0)

  const jobs = Array.isArray(result.jobRecommendations)
    ? result.jobRecommendations.map((job) => ({
      title: cleanText(job?.title),
      skills: Array.isArray(job?.skills) ? job.skills.map(cleanText).filter(Boolean) : []
    }))
    : []
  const studies = Array.isArray(result.studyRecommendations)
    ? result.studyRecommendations.filter((study) => cleanText(study?.degree) && cleanText(study?.type))
      .map(({ degree, type }) => ({ degree: cleanText(degree), type: cleanText(type) }))
    : []
  const recommendations = enforceOrientationRecommendationQuality({
    jobRecommendations: jobs, studyRecommendations: studies, formationPreferences
  })
  const skillsAssessment = cleanText(result.skillsAssessment)
    .split(/\r?\n/).map(cleanPersonalityText).filter(Boolean).join('\n')

  const issues = {}
  if (!personalityType) issues.personalityType = 'Le profil manque.'
  if (personalitySummary.length !== 3 || new Set(personalitySummary).size !== 3 ||
      personalitySummary.some((line) => countWords(line) === 0 || countWords(line) > 20)) {
    issues.personalitySummary = 'Écris trois phrases distinctes de 20 mots maximum dans personalitySummary.'
  }
  if (counts.some((count) => count === 0) || wordCount < 450 || wordCount > 550) {
    issues.personalitySections = `personalitySections contient ${wordCount} mots (${sectionKeys.map((key, index) => `${key}: ${counts[index]}`).join(', ')}). Rédige environ 125 mots pour chacune des quatre clés, 450 à 550 mots au total.`
  }
  if (!skillsAssessment) issues.skillsAssessment = 'Les points forts manquent.'
  if (!recommendations.jobRecommendations.length) issues.jobRecommendations = 'Les métiers manquent.'
  if (!recommendations.studyRecommendations.length) issues.studyRecommendations = 'Les pistes d’études manquent.'
  if (Object.keys(issues).length) {
    const fields = { ...result, personalityType, ...recommendations }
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
      personalityAnalysis: sections.map((paragraphs, index) => `## ${PERSONALITY_SECTION_TITLES[index]}\n${paragraphs.join('\n\n')}`).join('\n\n'),
      skillsAssessment,
      ...recommendations
    }
  }
}
