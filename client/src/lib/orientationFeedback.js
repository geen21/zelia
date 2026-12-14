export const ORIENTATION_FEEDBACK_QUESTION_ID = 'orientation_results_feedback'
export const ORIENTATION_FEEDBACK_QUESTION = 'Est-ce que ça te correspond, ça t’a plu ?'
export const ORIENTATION_FEEDBACK_OPTIONS = Object.freeze([
  { value: 'yes', label: 'Oui' },
  { value: 'no', label: 'Non' }
])

function normalizeAnswer(value) {
  const answer = String(value || '').trim().toLowerCase()
  if (answer === 'yes' || answer === 'oui') return 'yes'
  if (answer === 'no' || answer === 'non') return 'no'
  return ''
}

export function parseOrientationFeedback(answerText) {
  if (!answerText) return null
  if (typeof answerText === 'object' && !Array.isArray(answerText)) {
    const answer = normalizeAnswer(answerText.answer)
    if (!answer) return null
    return {
      answer,
      reason: typeof answerText.reason === 'string' ? answerText.reason.trim().slice(0, 500) : '',
      attemptId: typeof answerText.attemptId === 'string' && answerText.attemptId.trim()
        ? answerText.attemptId.trim()
        : null
    }
  }

  const text = String(answerText).trim()
  if (!text) return null
  const direct = normalizeAnswer(text)
  if (direct) return { answer: direct, reason: '', attemptId: null }

  try {
    return parseOrientationFeedback(JSON.parse(text))
  } catch {
    return null
  }
}

export function findOrientationFeedback(entries, attemptId = null) {
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (String(entry?.question_id || '').toLowerCase() !== ORIENTATION_FEEDBACK_QUESTION_ID) continue
    const parsed = parseOrientationFeedback(entry?.answer_text ?? entry?.response)
    if (!parsed) continue
    if (attemptId && parsed.attemptId !== attemptId) continue
    return parsed
  }
  return null
}

export function readOrientationFeedback(entries, attemptId = null) {
  return findOrientationFeedback(entries, attemptId)?.answer || ''
}

export function serializeOrientationFeedback(answer, attemptId = null, reason = '') {
  const normalized = normalizeAnswer(answer)
  if (!normalized) throw new Error('Invalid orientation feedback')
  const normalizedReason = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 500)
  if (normalized === 'no' && !normalizedReason) throw new Error('Missing orientation feedback reason')
  return JSON.stringify({
    answer: normalized,
    reason: normalizedReason,
    attemptId: typeof attemptId === 'string' && attemptId.trim() ? attemptId.trim() : null
  })
}

export function orientationFeedbackLabel(answer) {
  return ORIENTATION_FEEDBACK_OPTIONS.find((option) => option.value === normalizeAnswer(answer))?.label || ''
}
