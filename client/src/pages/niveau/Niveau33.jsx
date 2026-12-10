import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import apiClient, { usersAPI } from '../../lib/api'
import { XP_PER_LEVEL, levelUp } from '../../lib/progression'
import { supabase } from '../../lib/supabase'

export default function Niveau33() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [authEmail, setAuthEmail] = useState('')
  const [letter, setLetter] = useState('')
  const [sending, setSending] = useState(false)
  const [formError, setFormError] = useState('')
  const [completed, setCompleted] = useState(false)

  const futureDate = useMemo(() => {
    const d = new Date()
    d.setFullYear(d.getFullYear() + 5)
    return d
  }, [])

  const futureDateLabel = useMemo(() => {
    try {
      return futureDate.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })
    } catch {
      return futureDate.toISOString().split('T')[0]
    }
  }, [futureDate])

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) { navigate('/login'); return }
        if (!mounted) return
        setAuthEmail(user.email || '')
      } catch (e) {
        console.error('Niveau33 load error', e)
        if (!mounted) return
        setError('Erreur de chargement')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [navigate])

  const handleSend = async () => {
    if (!letter.trim() || sending || completed) {
      setFormError('Écris quelques mots avant d’envoyer.')
      return
    }

    setSending(true)
    setFormError('')

    try {
      await apiClient.post('/letter/future', {
        content: letter.trim(),
        sendAt: futureDate.toISOString()
      })
      await usersAPI.saveExtraInfo([
        {
          question_id: 'niveau33_letter_completed',
          question_text: 'Lettre à soi-même',
          answer_text: JSON.stringify({
            didWriteLetter: true,
            sendDate: futureDate.toISOString(),
            completedAt: new Date().toISOString()
          })
        }
      ])
      await levelUp({ minLevel: 33, xpReward: XP_PER_LEVEL })
      setCompleted(true)
    } catch (e) {
      console.error('Letter send error', e)
      setFormError('Impossible d’envoyer la lettre. Réessaie dans un instant.')
    } finally {
      setSending(false)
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

  return (
    <div className="tool-stack">
      <section className="tool-panel tool-panel-flush tool-letter-layout">
        <aside className="tool-letter-aside">
          <div>
            <p className="tool-kicker">Envoi prévu</p>
            <p><strong>{futureDateLabel}</strong></p>
          </div>
          <div>
            <p className="tool-kicker">Adresse du compte</p>
            <p>{authEmail || 'Chargement...'}</p>
          </div>
        </aside>

        <form
          className="tool-letter-form"
          onSubmit={(event) => {
            event.preventDefault()
            handleSend()
          }}
        >
          <div>
            <label htmlFor="future-letter-content">Ta lettre</label>
            <textarea
              id="future-letter-content"
              value={letter}
              onChange={(event) => setLetter(event.target.value)}
              rows={11}
              maxLength={5000}
              disabled={completed}
              placeholder="Ce que tu aimerais te rappeler, tes envies, tes objectifs..."
            />
            <p className="tool-letter-count">{letter.length}/5000</p>
          </div>

          {formError && (
            <div className="tool-error" role="alert">
              {formError}
            </div>
          )}

          {!completed && (
            <button type="submit" disabled={sending || !letter.trim()} className="tool-primary">
              {sending ? 'Programmation...' : 'Programmer ma lettre'}
            </button>
          )}
        </form>
      </section>

      {completed && (
        <section className="tool-success tool-panel-heading" role="status">
          <div>
            <i className="ph ph-check-circle" aria-hidden="true" />
            <div>
              <h2>Ta lettre est programmée</h2>
              <p>Elle sera envoyée le {futureDateLabel}.</p>
            </div>
          </div>
          <Link to="/app" className="tool-primary">
            Retour à l'accueil
          </Link>
        </section>
      )}
    </div>
  )
}