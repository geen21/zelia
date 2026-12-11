import { AGREEMENT_LEVELS } from './questionScale.js'

export const ORIENTATION_QUESTION_LIMIT = 20
const BANK_VERSION = 'v6'
export const ORIENTATION_BANK_TYPE = `inscription_${BANK_VERSION}`
export const ORIENTATION_PROGRESS_VERSION = `orientation-flow-${BANK_VERSION}-${ORIENTATION_QUESTION_LIMIT}`
const FIRST_QUESTION_ID = 700
const questionIds = new Set(Array.from({ length: ORIENTATION_QUESTION_LIMIT }, (_, i) => String(FIRST_QUESTION_ID + i)))

export function isCurrentOrientationBank(questions) {
  return Array.isArray(questions) && questions.length === ORIENTATION_QUESTION_LIMIT && questions.every((q, index) =>
    q?.id === FIRST_QUESTION_ID + index && typeof q.contenu === 'string' && q.contenu.trim() &&
    Array.isArray(q.options) && q.options.length === 4 && AGREEMENT_LEVELS.every(({ label, level }) =>
      q.options.some((o) => o?.level === level && o.label === label && o.value && o.alternative &&
        o.value !== o.alternative && typeof o.activity === 'string' && o.activity.trim())))
}

export function currentProgressAnswers(progress) {
  if (progress?.version !== ORIENTATION_PROGRESS_VERSION || !progress.answers ||
    typeof progress.answers !== 'object' || Array.isArray(progress.answers)) return {}
  return Object.fromEntries(Object.entries(progress.answers).filter(([id, answer]) =>
    questionIds.has(id) && AGREEMENT_LEVELS.some(({ label }) => label === answer)))
}
