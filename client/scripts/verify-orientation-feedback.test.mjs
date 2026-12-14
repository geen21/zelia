import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ORIENTATION_FEEDBACK_QUESTION_ID,
  orientationFeedbackLabel,
  parseOrientationFeedback,
  readOrientationFeedback,
  serializeOrientationFeedback
} from '../src/lib/orientationFeedback.js'

test('orientation feedback is limited to yes and no values', () => {
  assert.equal(serializeOrientationFeedback('yes', 'attempt-1'), JSON.stringify({ answer: 'yes', attemptId: 'attempt-1' }))
  assert.equal(serializeOrientationFeedback('Non'), JSON.stringify({ answer: 'no', attemptId: null }))
  assert.throws(() => serializeOrientationFeedback('maybe'), /Invalid orientation feedback/)
})

test('orientation feedback reads only the current attempt in newest-first entries', () => {
  const entries = [
    { question_id: ORIENTATION_FEEDBACK_QUESTION_ID, answer_text: serializeOrientationFeedback('no', 'attempt-2') },
    { question_id: 'orientation_school_level', answer_text: 'terminale' },
    { question_id: ORIENTATION_FEEDBACK_QUESTION_ID, answer_text: serializeOrientationFeedback('yes', 'attempt-1') }
  ]

  assert.equal(readOrientationFeedback(entries, 'attempt-1'), 'yes')
  assert.equal(readOrientationFeedback(entries, 'attempt-2'), 'no')
  assert.equal(readOrientationFeedback(entries, 'attempt-3'), '')
})

test('orientation feedback keeps legacy labels readable without exposing invalid values', () => {
  assert.deepEqual(parseOrientationFeedback('Oui'), { answer: 'yes', attemptId: null })
  assert.equal(readOrientationFeedback([{ question_id: ORIENTATION_FEEDBACK_QUESTION_ID, answer_text: 'Non' }]), 'no')
  assert.equal(orientationFeedbackLabel('yes'), 'Oui')
  assert.equal(orientationFeedbackLabel('no'), 'Non')
  assert.equal(parseOrientationFeedback('Peut-être'), null)
})
