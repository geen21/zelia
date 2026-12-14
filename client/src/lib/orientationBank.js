import { AGREEMENT_LEVELS, MAX_LEVEL, UNKNOWN_ANSWER, getPreferredActivity, isInterestQuestion } from './questionScale.js'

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
        !Array.isArray(q.options) || q.options.length !== answerLabels.size || q.options.some((o) => o?.alternative)) return false
    const yes = q.options.find((o) => o?.level === MAX_LEVEL)
    if (!yes?.value || typeof yes.activity !== 'string' || !yes.activity.trim()) return false
    return q.options.some((o) => o?.label === UNKNOWN_ANSWER && o.level === null && !o.value && !o.activity) &&
      AGREEMENT_LEVELS.every(({ label, level }) => q.options.some((o) =>
        o?.level === level && o.label === label && o.value === yes.value && (level >= 2 ? o.activity === yes.activity : !o.activity)))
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
