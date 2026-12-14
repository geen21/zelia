import React, { useEffect, useId, useState } from 'react'
import { trackOrientationEvent } from '../lib/analytics.js'
import { usersAPI } from '../lib/api.js'
import {
  ORIENTATION_FEEDBACK_OPTIONS,
  ORIENTATION_FEEDBACK_QUESTION,
  ORIENTATION_FEEDBACK_QUESTION_ID,
  findOrientationFeedback,
  serializeOrientationFeedback
} from '../lib/orientationFeedback.js'
import { normalizeExtraInfoEntries } from '../lib/userContext.js'
import './OrientationResultsFeedback.css'

async function readSavedFeedback(attemptId) {
  const response = await usersAPI.getExtraInfo({ timeout: 10000 })
  return findOrientationFeedback(normalizeExtraInfoEntries(response), attemptId)
}

export default function OrientationResultsFeedback({ attemptId = null }) {
  const headingId = useId()
  const reasonId = useId()
  const [answer, setAnswer] = useState('')
  const [pendingNo, setPendingNo] = useState(false)
  const [reason, setReason] = useState('')
  const [savedReason, setSavedReason] = useState('')
  const [reading, setReading] = useState(true)
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setReading(true)
    setAnswer('')
    setPendingNo(false)
    setReason('')
    setSavedReason('')
    setError('')
    readSavedFeedback(attemptId)
      .then((saved) => {
        if (!active || !saved) return
        setAnswer(saved.answer)
        setReason(saved.reason)
        setSavedReason(saved.reason)
        setPendingNo(saved.answer === 'no' && !saved.reason)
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

  const submitAnswer = async (value, valueReason = '') => {
    if (reading || saving || (answer === 'yes' || (answer === 'no' && savedReason.trim()))) return
    const cleanReason = String(valueReason || '').replace(/\s+/g, ' ').trim()
    if (value === 'no' && !cleanReason) return
    setSaving(value)
    setError('')
    try {
      const { data } = await usersAPI.saveExtraInfo([{
        question_id: ORIENTATION_FEEDBACK_QUESTION_ID,
        question_text: ORIENTATION_FEEDBACK_QUESTION,
        answer_text: serializeOrientationFeedback(value, attemptId, cleanReason)
      }], { timeout: 10000 })
      if (data?.message !== 'Saved') throw new Error('Missing orientation feedback acknowledgement')
      setAnswer(value)
      setReason(cleanReason)
      setSavedReason(cleanReason)
      setPendingNo(false)
      trackOrientationEvent('orientation_results_feedback_submitted', {
        orientation_step: 'results',
        orientation_action: 'answer'
      })
    } catch (saveError) {
      try {
        const saved = await readSavedFeedback(attemptId)
        if (saved?.answer === value && (value !== 'no' || saved.reason === cleanReason)) {
          setAnswer(value)
          setReason(saved.reason)
          setSavedReason(saved.reason)
          setPendingNo(false)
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

  const complete = answer === 'yes' || (answer === 'no' && Boolean(savedReason.trim()))
  const selectedAnswer = pendingNo ? 'no' : answer
  const showReason = pendingNo || (answer === 'no' && !savedReason.trim())

  return (
    <section className="zelia-card bilan-card orientation-results-feedback" aria-labelledby={headingId} aria-busy={reading || Boolean(saving)}>
      <h2 className="bilan-section-title" id={headingId}>{ORIENTATION_FEEDBACK_QUESTION}</h2>
      <form
        className="orientation-results-feedback-actions"
        aria-labelledby={headingId}
        onSubmit={(event) => {
          event.preventDefault()
          if (showReason) submitAnswer('no', reason)
        }}
      >
        <div className="orientation-results-feedback-choices" role="group" aria-labelledby={headingId}>
          {ORIENTATION_FEEDBACK_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`orientation-results-feedback-choice is-${option.value}${selectedAnswer === option.value ? ' is-selected' : ''}`}
              aria-pressed={selectedAnswer === option.value}
              disabled={reading || Boolean(saving) || complete}
              onClick={() => {
                if (option.value === 'no') {
                  setPendingNo(true)
                  setError('')
                } else {
                  submitAnswer('yes')
                }
              }}
            >
              {saving === option.value ? 'Enregistrement…' : option.label}
            </button>
          ))}
        </div>
        {showReason && (
          <div className="orientation-results-feedback-reason">
            <label htmlFor={reasonId}>Pourquoi ?</label>
            <textarea
              id={reasonId}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              rows={3}
              required
              disabled={Boolean(saving)}
              autoFocus
              placeholder="Dis-nous ce qui ne te correspond pas."
            />
            <button
              type="submit"
              className="zelia-button zelia-button--lime"
              disabled={!reason.trim() || Boolean(saving)}
            >
              {saving === 'no' ? 'Enregistrement…' : 'Envoyer'}
            </button>
          </div>
        )}
      </form>
      {complete && <p className="orientation-results-feedback-success" role="status">Merci, ton retour est enregistré.</p>}
      {error && <p className="orientation-results-feedback-error" role="alert">{error}</p>}
    </section>
  )
}
