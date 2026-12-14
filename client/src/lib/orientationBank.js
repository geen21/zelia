import {
  AGREEMENT_LEVELS, MAX_LEVEL, UNKNOWN_ANSWER, getPreferredActivity, getQuestionAlternative,
  hasUnknownAnswer, isComparativeQuestion, isInterestQuestion
} from './questionScale.js'

export const ORIENTATION_QUESTION_LIMIT = 20
const BANK_VERSION = 'v7'
export const ORIENTATION_BANK_TYPE = `inscription_${BANK_VERSION}`
export const ORIENTATION_PROGRESS_VERSION = `orientation-flow-${BANK_VERSION}-${ORIENTATION_QUESTION_LIMIT}`
const FIRST_QUESTION_ID = 800
const questionIds = new Set(Array.from({ length: ORIENTATION_QUESTION_LIMIT }, (_, i) => String(FIRST_QUESTION_ID + i)))
const answerLabels = new Set([...AGREEMENT_LEVELS.map(({ label }) => label), UNKNOWN_ANSWER])

export function isCurrentOrientationBank(questions) {
  return Array.isArray(questions) && questions.length === ORIENTATION_QUESTION_LIMIT && questions.every((q, index) => {
    if (q?.id !== FIRST_QUESTION_ID + index || typeof q.contenu !== 'string' || !q.contenu.trim() ||
        !Array.isArray(q.options) || q.options.length !== answerLabels.size) return false
    const yes = q.options.find((o) => o?.level === MAX_LEVEL)
    if (!yes?.value || typeof yes.activity !== 'string' || !yes.activity.trim()) return false
    const alternative = getQuestionAlternative(q, yes.value)
    if (isInterestQuestion(q) !== !isComparativeQuestion(q)) return false
    return hasUnknownAnswer(q) && q.options.some((o) =>
      o?.label === UNKNOWN_ANSWER && o.level === null && !o.value && !o.alternative && !o.activity) &&
      AGREEMENT_LEVELS.every(({ label, level }) => q.options.some((o) => {
        if (o?.level !== level || o.label !== label || o.value !== yes.value) return false
        if (o.alternative && o.alternative !== alternative) return false
        if (level >= 2) return o.activity === yes.activity
        if (isInterestQuestion(q)) return !o.activity
        return !o.activity || typeof o.activity === 'string'
      }))
  })
}

export function hasDeclaredInterest(questions, answers) {
  return questions.some((q) => isInterestQuestion(q) && getPreferredActivity(q, answers[q.id]))
}

export function currentProgressAnswers(progress) {
  if (progress?.version !== ORIENTATION_PROGRESS_VERSION || !progress.answers ||
    typeof progress.answers !== 'object' || Array.isArray(progress.answers)) return {}
  return Object.fromEntries(Object.entries(progress.answers).filter(([id, answer]) =>
    questionIds.has(id) && answerLabels.has(answer)))
}
