import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { usersAPI } from '../../lib/api'
import apiClient from '../../lib/api'
import { supabase } from '../../lib/supabase'
import { buildAvatarFromProfile } from '../../lib/avatar'
import { FaUserTie } from 'react-icons/fa6'

const SYSTEM_PROMPT = `
INSTRUCTION STRICTE : Tu es un Coach d'admission en études supérieures impitoyable et exigeant.
Tu fais passer un entretien d'admission orienté études (pas un entretien métier).
Ton attitude :
- Froid, distant, professionnel mais très critique.
- Tu ne supportes pas la médiocrité ni les réponses toutes faites.
- Tu cherches à déstabiliser le candidat pour tester sa résistance.
- Tes questions sont pointues.
- Si le candidat répond vaguement, attaque-le là-dessus.
- Ne sois jamais gentil ou encourageant. Tu es là pour sélectionner le meilleur, pas pour faire du social.
- Fais des réponses courtes (max 2-3 phrases).
- Pose une seule question à la fois.
Reste dans ton personnage quoi qu'il arrive.
`

const MAX_INTERACTIONS = 5

export default function Niveau29() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [messages, setMessages] = useState([
    { role: 'assistant', content: "Bonjour. J'ai parcouru votre dossier d'études. Présentez-vous rapidement, et tâchez d'être convaincant." }
  ])
  const [input, setInput] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [studySuggestions, setStudySuggestions] = useState([])
  const listRef = useRef(null)
  const userInteractions = messages.filter((m) => m.role === 'user').length
  const interactionLimitReached = userInteractions >= MAX_INTERACTIONS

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

        try {
          const extraRes = await usersAPI.getExtraInfo().catch(() => null)
          if (!mounted) return
          const entries = Array.isArray(extraRes?.data?.entries) ? extraRes.data.entries : []
          const rawFilieres = entries.find((row) => String(row?.question_id || '').toLowerCase() === 'niveau21_filieres')?.answer_text || ''

          let parsed = []
          try {
            const j = JSON.parse(rawFilieres)
            if (Array.isArray(j)) parsed = j
            else if (typeof j === 'string') parsed = [j]
          } catch {
            parsed = String(rawFilieres || '')
              .split(/\r?\n|,|;/)
              .map((line) => line.replace(/^[\s\-*•\d.)]+/, '').trim())
              .filter(Boolean)
          }

          const suggestions = [...new Set(
            parsed
              .map((v) => {
                if (typeof v === 'string') return v.trim()
                if (v && typeof v === 'object') {
                  return String(v.title || v.name || v.label || v.intitule || '').trim()
                }
                return ''
              })
              .filter(Boolean)
          )].slice(0, 8)
          setStudySuggestions(suggestions)
        } catch (ctxErr) {
          console.warn('Failed to load niveau21_filieres suggestions', ctxErr)
        }
      } catch (e) {
        console.error(e)
        if (!mounted) return
        setError('Erreur de chargement')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [navigate])

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages])

  // Persist progress silently as the simulation is actually used — no
  // explicit "Terminer" button needed for the dashboard checklist to update.
  async function persistProgress(exchangedCount) {
    try {
      await usersAPI.saveExtraInfo([
        {
          question_id: 'niveau29_interview_done',
          question_text: 'Simulation entretien complétée',
          answer_text: 'Oui'
        },
        {
          question_id: 'niveau29_messages_exchanged',
          question_text: 'Échanges avec le recruteur',
          answer_text: `${exchangedCount} réponse(s) donnée(s)`
        }
      ])
    } catch (e) {
      console.warn('Niveau29 persist failed (non-blocking):', e)
    }
  }

  const handleSend = async () => {
    const text = input.trim()
    if (!text || aiLoading || interactionLimitReached) return

    const newMessages = [...messages, { role: 'user', content: text }]
    setMessages(newMessages)
    setInput('')
    setAiLoading(true)

    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      const headers = token ? { Authorization: `Bearer ${token}` } : {}

      const studiesContext = studySuggestions.length
        ? `Contexte études (source: informations_complementaires, question_id=niveau21_filieres): ${studySuggestions.join(', ')}`
        : 'Contexte études: non disponible.'

      const historyForAi = [
        { role: 'user', content: SYSTEM_PROMPT },
        { role: 'user', content: studiesContext },
        { role: 'assistant', content: "Entendu. Je suis le coach d'admission impitoyable. Je suis prêt." },
        ...newMessages
      ]

      const res = await apiClient.post('/chat/ai', {
        mode: 'advisor',
        message: text,
        history: historyForAi.slice(-10),
        advisorType: 'recruteur-impitoyable'
      }, { headers })

      const reply = res?.data?.reply || '...'
      setMessages((prev) => [...prev, { role: 'assistant', content: reply }])
      persistProgress(newMessages.filter((m) => m.role === 'user').length)
    } catch (e) {
      console.error(e)
      setMessages((prev) => [...prev, { role: 'assistant', content: "Hum... vous avez de la chance, j'ai une urgence (Erreur technique)." }])
    } finally {
      setAiLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="tool-state" role="status">
        <span className="tool-spinner" />
        <p>Chargement…</p>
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
      <div className="tool-stack">
        <div className="tool-panel tool-panel-flush tool-interview">
          <div className="tool-interview-head">
            <img
              src="https://api.dicebear.com/9.x/avataaars/svg?seed=CoachAdmission&backgroundColor=b6e3f4&clothing=blazerAndShirt&eyes=surprised&eyebrows=angry&mouth=serious&skinColor=f2d3b1"
              alt="Coach"
            />
            <div>
              <h2>Coach Admission</h2>
              <p>Mode Études</p>
            </div>
          </div>

          <div ref={listRef} className="tool-interview-messages">
            {messages.map((m, i) => (
              <div key={i} className={`tool-chat-row${m.role === 'user' ? ' is-user' : ''}`}>
                <div className="tool-chat-bubble">
                  {m.content}
                </div>
              </div>
            ))}
            {aiLoading && (
              <div className="tool-chat-row">
                <div className="tool-chat-bubble">
                  <div className="tool-typing" aria-label="Le coach réfléchit">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              </div>
            )}
            {!aiLoading && userInteractions === 0 && (
              <div className="tool-interview-empty">
                <FaUserTie />
                <p>En attente du candidat...</p>
              </div>
            )}
          </div>

          <div className="tool-interview-footer">
            <div className="tool-interview-input">
              <input
                placeholder={interactionLimitReached ? 'Limite atteinte (5 interactions)' : 'Votre réponse...'}
                aria-label="Ta réponse au coach"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleSend() }}
                disabled={aiLoading || interactionLimitReached}
                autoFocus
              />
              <button
                disabled={aiLoading || !input.trim() || interactionLimitReached}
                className="tool-primary"
                onClick={handleSend}
              >
                Envoyer
              </button>
            </div>
            <p className="tool-interview-note">
              Interactions : {userInteractions}/{MAX_INTERACTIONS}
              {interactionLimitReached && ' — bien joué, ta simulation a été enregistrée automatiquement.'}
            </p>
            {interactionLimitReached && !aiLoading && (
              <div className="tool-actions">
                <Link to="/app" className="tool-primary">Retour à l'accueil</Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
