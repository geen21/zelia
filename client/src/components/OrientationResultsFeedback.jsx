import React, { useEffect, useId, useState } from 'react'
import { trackOrientationEvent } from '../lib/analytics.js'
import { usersAPI } from '../lib/api.js'
import {
  ORIENTATION_FEEDBACK_OPTIONS,
  ORIENTATION_FEEDBACK_QUESTION,
  ORIENTATION_FEEDBACK_QUESTION_ID,
  readOrientationFeedback,
  serializeOrientationFeedback
} from '../lib/orientationFeedback.js'
import { normalizeExtraInfoEntries } from '../lib/userContext.js'
import './OrientationResultsFeedback.css'

async function readSavedFeedback(attemptId) {
  const response = await usersAPI.getExtraInfo({ timeout: 10000 })
  return readOrientationFeedback(normalizeExtraInfoEntries(response), attemptId)
}

export default function OrientationResultsFeedback({ attemptId = null }) {
  const headingId = useId()
  const [answer, setAnswer] = useState('')
  const [reading, setReading] = useState(true)
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setReading(true)
    setAnswer('')
    setError('')
    readSavedFeedback(attemptId)
      .then((saved) => {
        if (active) setAnswer(saved)
      })
      .catch((readError) => {
        console.warn('Orientation feedback read failed', readError.response?.status || readError.name)
        if (active) setError('Ton retour précédent n’a pas pu être relu. Tu peux quand même répondre.')
      })
      .finally(() => {
        if (active) setReading(false)
      })
    return () => { active = false }
  }, [attemptId])

  const submitAnswer = async (value) => {
    if (reading || saving || answer) return
    setSaving(value)
    setError('')
    try {
      const { data } = await usersAPI.saveExtraInfo([{
        question_id: ORIENTATION_FEEDBACK_QUESTION_ID,
        question_text: ORIENTATION_FEEDBACK_QUESTION,
        answer_text: serializeOrientationFeedback(value, attemptId)
      }], { timeout: 10000 })
      if (data?.message !== 'Saved') throw new Error('Missing orientation feedback acknowledgement')
      setAnswer(value)
      trackOrientationEvent('orientation_results_feedback_submitted', {
        orientation_step: 'results',
        orientation_action: 'answer'
      })
    } catch (saveError) {
      try {
        const saved = await readSavedFeedback(attemptId)
        if (saved === value) {
          setAnswer(value)
          trackOrientationEvent('orientation_results_feedback_submitted', {
            orientation_step: 'results',
            orientation_action: 'answer'
          })
          return
        }
      } catch (recoveryError) {
        console.warn('Orientation feedback recovery failed', recoveryError.response?.status || recoveryError.name)
      }
      console.error('Orientation feedback save failed', saveError.response?.status || saveError.name)
      setError('Ton retour n’a pas pu être enregistré. Réessaie.')
    } finally {
      setSaving('')
    }
  }

  return (
    <section className="zelia-card bilan-card orientation-results-feedback" aria-labelledby={headingId} aria-busy={reading || Boolean(saving)}>
      <div>
        <p className="orientation-results-feedback-kicker">Ton avis compte</p>
        <h2 className="bilan-section-title" id={headingId}>{ORIENTATION_FEEDBACK_QUESTION}</h2>
        <p className="orientation-results-feedback-help">Une seule réponse suffit pour nous aider à améliorer les bilans.</p>
      </div>
      <form
        className="orientation-results-feedback-actions"
        aria-labelledby={headingId}
        onSubmit={(event) => event.preventDefault()}
      >
        {ORIENTATION_FEEDBACK_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`orientation-results-feedback-choice is-${option.value}${answer === option.value ? ' is-selected' : ''}`}
            aria-pressed={answer === option.value}
            disabled={reading || Boolean(saving) || Boolean(answer)}
            onClick={() => submitAnswer(option.value)}
          >
            {saving === option.value ? 'Enregistrement…' : option.label}
          </button>
        ))}
      </form>
      {answer && <p className="orientation-results-feedback-success" role="status">Merci, ton retour est enregistré.</p>}
      {error && <p className="orientation-results-feedback-error" role="alert">{error}</p>}
    </section>
  )
}
