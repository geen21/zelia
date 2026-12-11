import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { ToolResult } from '../../components/ToolExperience'
import { usersAPI } from '../../lib/api'
import { buildAvatarFromProfile } from '../../lib/avatar'
import { XP_PER_LEVEL, levelUp } from '../../lib/progression'
import { supabase } from '../../lib/supabase'

function useTypewriter(message, durationMs) {
  const [text, setText] = useState('')
  const [done, setDone] = useState(false)
  const intervalRef = useRef(null)
  const timeoutRef = useRef(null)

  useEffect(() => {
    const full = message || ''
    setText('')
    setDone(false)
    let i = 0
    const step = Math.max(15, Math.floor((durationMs || 1500) / Math.max(1, full.length)))
    intervalRef.current = setInterval(() => {
      i += 1
      setText(full.slice(0, i))
      if (i >= full.length) clearInterval(intervalRef.current)
    }, step)
    timeoutRef.current = setTimeout(() => {
      clearInterval(intervalRef.current)
      setText(full)
      setDone(true)
    }, Math.max(durationMs || 1500, (full.length + 1) * step))

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
    }
  }, [message, durationMs])

  const skip = () => {
    if (intervalRef.current) clearInterval(intervalRef.current)
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    setText(message || '')
    setDone(true)
  }

  return { text, done, skip }
}

export default function Niveau39() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [profile, setProfile] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState('')

  const [phase, setPhase] = useState('form')
  const [showSuccess, setShowSuccess] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const [feedback, setFeedback] = useState({
    favoriteLevel: '',
    bestPart: '',
    toImprove: '',
    rating: ''
  })

  const dialogues = useMemo(() => [
    { text: "Avant le bilan final, j'aimerais ton avis sur l'application.", durationMs: 2000 },
    { text: "Tes retours nous aident à améliorer chaque niveau.", durationMs: 1800 },
    { text: "Dis-moi ce que tu as préféré et ce que je dois revoir.", durationMs: 2000 },
  ], [])

  const [dialogueIdx, setDialogueIdx] = useState(0)
  const currentDialogue = dialogues[dialogueIdx] || { text: '', durationMs: 1500 }
  const { text: typed, done: typedDone, skip } = useTypewriter(
    phase === 'intro' ? currentDialogue.text : '',
    currentDialogue.durationMs
  )

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) { navigate('/login'); return }

        const pRes = await usersAPI.getProfile().catch(() => null)
        if (!mounted) return
        const prof = pRes?.data?.profile || pRes?.data || null
        setProfile(prof)
        setAvatarUrl(buildAvatarFromProfile(prof, user.id))
      } catch (e) {
        console.error('Niveau39 load error', e)
        if (!mounted) return
        setError('Erreur de chargement')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [navigate])

  const onDialogueNext = () => {
    if (!typedDone) { skip(); return }
    if (dialogueIdx < dialogues.length - 1) {
      setDialogueIdx(prev => prev + 1)
    } else {
      setPhase('form')
    }
  }

  const finishLevel = async () => {
    if (finishing) return
    setFinishing(true)
    try {
      await levelUp({ minLevel: 39, xpReward: XP_PER_LEVEL })
      setShowSuccess(true)
    } catch (e) {
      console.error('Niveau39 levelUp failed', e)
      setError('Impossible de valider le module.')
    } finally {
      setFinishing(false)
    }
  }

  const handleSubmit = async () => {
    setFormError('')
    if (!feedback.favoriteLevel.trim() || !feedback.toImprove.trim() || !feedback.rating) {
      setFormError('Merci de compléter les champs obligatoires.')
      return
    }

    setSaving(true)
    try {
      const entries = [
        {
          question_id: 'niveau39_favorite_level',
          question_text: 'Niveau préféré',
          answer_text: feedback.favoriteLevel.trim()
        },
        {
          question_id: 'niveau39_best_part',
          question_text: 'Ce que tu as préféré',
          answer_text: feedback.bestPart.trim()
        },
        {
          question_id: 'niveau39_to_improve',
          question_text: 'Ce que tu aimerais améliorer',
          answer_text: feedback.toImprove.trim()
        },
        {
          question_id: 'niveau39_rating',
          question_text: 'Note globale sur 5',
          answer_text: feedback.rating
        }
      ]
      await usersAPI.saveExtraInfo(entries)
      await finishLevel()
    } catch (e) {
      console.error('Niveau39 feedback save error', e)
      setFormError('Impossible d’enregistrer ton retour. Réessaie.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="tool-state" role="status">
        <span className="tool-spinner" />
        <p>Chargement...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="tool-error" role="alert">{error}</div>
    )
  }

  if (showSuccess && pathname.includes('/outils')) {
    return <ToolResult title="Merci pour ton retour !">
      <p>Ton avis est enregistré et nous aide à améliorer Zélia.</p>
      <div className="tool-actions"><Link to="/app/outils" className="tool-primary">Retour aux outils</Link></div>
    </ToolResult>
  }

  return (
    <div className="tool-stack">
      <div className="tool-workspace">
        {phase === 'intro' && <div className="tool-panel tool-coach">
          <div className="tool-coach-row">
            <img src={avatarUrl} alt="Avatar" className="tool-coach-avatar" />
            <div className="tool-coach-content">
              <div className="tool-coach-bubble">
                <div className="tool-section-copy">
                  {phase === 'intro' && typed}
                  {phase === 'form' && 'Merci pour ton retour, ça compte beaucoup.'}
                </div>

              </div>

              <div className="tool-actions">
                {phase === 'intro' && (
                  <button onClick={onDialogueNext} className="tool-primary">
                    {dialogueIdx < dialogues.length - 1 ? 'Suivant' : 'Donner mon avis'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>}

        <div className="tool-panel">
          <div className="tool-panel-heading">
            <h2>Retours utilisateurs</h2>
          </div>

          {phase === 'intro' && (
            <div className="tool-empty">Le formulaire apparaîtra ici.</div>
          )}

          {phase === 'form' && (
            <div className="tool-form-stack">
              {formError && (
                <div className="tool-error" role="alert">{formError}</div>
              )}

              <div className="tool-field">
                <label htmlFor="feedback-favorite">Outil préféré *</label>
                <input
                  id="feedback-favorite"
                  value={feedback.favoriteLevel}
                  onChange={(e) => setFeedback(prev => ({ ...prev, favoriteLevel: e.target.value }))}
                  placeholder="Ex: CV, stress, orientation..."
                />
              </div>

              <div className="tool-field">
                <label htmlFor="feedback-best">Ce que tu as préféré</label>
                <textarea
                  id="feedback-best"
                  value={feedback.bestPart}
                  onChange={(e) => setFeedback(prev => ({ ...prev, bestPart: e.target.value }))}
                  rows={4}
                  placeholder="Le jeu, les vidéos, le rythme..."
                />
              </div>

              <div className="tool-field">
                <label htmlFor="feedback-improve">Ce que tu aimerais revoir *</label>
                <textarea
                  id="feedback-improve"
                  value={feedback.toImprove}
                  onChange={(e) => setFeedback(prev => ({ ...prev, toImprove: e.target.value }))}
                  rows={4}
                  placeholder="Clarté, durée, contenu..."
                />
              </div>

              <div className="tool-field">
                <label htmlFor="feedback-rating">Note globale sur 5 *</label>
                <select
                  id="feedback-rating"
                  value={feedback.rating}
                  onChange={(e) => setFeedback(prev => ({ ...prev, rating: e.target.value }))}
                >
                  <option value="">Sélectionner</option>
                  <option value="1">1</option>
                  <option value="2">2</option>
                  <option value="3">3</option>
                  <option value="4">4</option>
                  <option value="5">5</option>
                </select>
              </div>

              <button
                onClick={handleSubmit}
                disabled={saving}
                className="tool-primary"
              >
                {saving ? 'Envoi...' : 'Envoyer mon retour'}
              </button>
            </div>
          )}
        </div>
      </div>

      {showSuccess && !pathname.includes('/outils') && (
        <div className="tool-success-overlay">
          <div className="tool-success-card">
            <div className="tool-success-badge">OK</div>
            <h3>Module terminé !</h3>
            <p>Merci pour ton retour, il nous aide beaucoup.</p>
            <div className="tool-success-actions">
              <button onClick={() => navigate('/app/activites')} className="tool-secondary">Retour aux activités</button>
              <button onClick={() => navigate('/app/niveau/40')} className="tool-primary">Continuer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}