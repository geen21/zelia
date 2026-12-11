import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { ToolResult } from '../../components/ToolExperience'
import supabase from '../../lib/supabase'
import apiClient, { usersAPI } from '../../lib/api'
import { buildAvatarFromProfile } from '../../lib/avatar'
import { XP_PER_LEVEL, levelUp } from '../../lib/progression'
import { FaMagnifyingGlass, FaGraduationCap, FaTrophy } from 'react-icons/fa6'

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

function sanitizeAiLines(raw) {
  if (!raw) return []
  const cleaned = String(raw)
    .replace(/```(?:\w+)?\s*([\s\S]*?)```/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/#+\s*/g, '')
    .trim()
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^[-•*\d.\)\s]+/, '').trim())
    .filter(Boolean)
  return lines.length ? lines : cleaned ? [cleaned] : []
}

export default function Niveau31() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [profile, setProfile] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState('')

  const [step, setStep] = useState(3)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')

  const [selectedJob, setSelectedJob] = useState('')
  const [studiesLines, setStudiesLines] = useState([])
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState('')

  const [showSuccess, setShowSuccess] = useState(false)
  const [finishing, setFinishing] = useState(false)

  // Dynamic job suggestions from user profile
  const [jobSuggestions, setJobSuggestions] = useState([])

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) {
          navigate('/login')
          return
        }
        const pRes = await usersAPI.getProfile().catch(() => null)
        if (!mounted) return
        const prof = pRes?.data?.profile || pRes?.data || null
        setProfile(prof)
        setAvatarUrl(buildAvatarFromProfile(prof, user.id))

        // Fetch job suggestions
        try {
          const homePreference = (prof?.home_preference || '').trim()
          const isQuestionnaire = homePreference.toLowerCase() === 'questionnaire'

          if (!isQuestionnaire && homePreference) {
            setJobSuggestions([homePreference])
          } else {
            let query = supabase
              .from('user_results')
              .select('job_recommendations, questionnaire_type')
              .eq('user_id', user.id)

            if (isQuestionnaire) {
              query = query.eq('questionnaire_type', 'inscription')
            }

            const { data: userResultsData } = await query
              .order('created_at', { ascending: false })
              .limit(1)
              .single()

            if (userResultsData?.job_recommendations) {
              let list = userResultsData.job_recommendations
              if (typeof list === 'string') {
                try { list = JSON.parse(list) } catch {}
              }
              if (Array.isArray(list) && list.length > 0) {
                const suggestions = list
                  .slice(0, 6)
                  .map(item => item?.title || item?.intitule || (typeof item === 'string' ? item : ''))
                  .filter(Boolean)
                setJobSuggestions([...new Set(suggestions)])
              }
            }
          }
        } catch (e) {
          console.warn('Failed to load job suggestions for Niveau31', e)
        }
      } catch (e) {
        console.error('Niveau31 load error', e)
        if (!mounted) return
        setError('Erreur de chargement')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [navigate])

  const firstName = useMemo(() => {
    const raw = (profile?.first_name || profile?.prenom || '').trim()
    if (!raw) return ''
    return raw.split(/\s+/)[0]
  }, [profile])

  const greeting = firstName ? `Ok ${firstName},` : 'Ok,'

  const dialogue = useMemo(() => ([
    { text: `${greeting} tu peux choisir un métier en tapant dans la barre de recherche.`, durationMs: 1600 },
    { text: "Je vais te donner un chemin d'études adapté pour aboutir à ce métier.", durationMs: 1600 },
	{ text: "Il n'y a peut-être pas ton métier de rêve dans cette liste, mais c'est une liste qui répertorie tous les métiers recherchés actuellement en France.", durationMs: 2000 }
  ]), [greeting])

  const current = dialogue[Math.min(step, dialogue.length - 1)]
  const { text: typed, done: typedDone, skip } = useTypewriter(
    current?.text || '',
    current?.durationMs || 1400
  )

  const started = step >= dialogue.length

  const onNext = () => {
    if (!typedDone) {
      skip()
      return
    }
    setStep((prev) => Math.min(prev + 1, dialogue.length))
  }

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2 || selectedJob) {
      setResults([])
      setSearchError('')
      return
    }
    let cancelled = false
    const id = setTimeout(async () => {
      if (cancelled) return
      setSearching(true)
      setSearchError('')
      try {
        const { data } = await apiClient.get('/catalog/metiers/search', {
          params: { q: term, page: 1, page_size: 60 },
          timeout: 25000 // 25 secondes pour gérer les 230k entrées
        })
        const items = Array.isArray(data?.items) ? data.items : []
        const seen = new Set()
        const unique = []
        for (const item of items) {
          const titleRaw = (item?.intitule || '').trim()
          if (!titleRaw) continue
          const key = titleRaw.toLowerCase()
          if (seen.has(key)) continue
          seen.add(key)
          unique.push(titleRaw)
          if (unique.length >= 12) break
        }
        if (!cancelled) setResults(unique)
      } catch (e) {
        console.error('Niveau31 search error', e)
        if (!cancelled) setSearchError('Impossible de charger les métiers. Réessaie.')
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 450)

    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [query, selectedJob])

  const requestStudies = async (jobTitle) => {
    if (!jobTitle) return
    setAiError('')
    setAiLoading(true)
    setStudiesLines([])
    try {
      const message = `Donne le parcours d'études recommandé pour aboutir au métier suivant en France : "${jobTitle}".\n` +
        `Contraintes OBLIGATOIRES :\n` +
        `- Réponds uniquement par une liste, sans phrase d'introduction ni conclusion.\n` +
        `- Chaque ligne commence par "-".\n` +
        `- Donne un CHEMIN d'études (étape par étape, du niveau le plus bas au plus haut) plutôt que des diplômes isolés.\n` +
        `- Par exemple : "Après le Bac → BTS/BUT → Licence Pro → Master" ou "Bac STMG → BTS Commerce → École de commerce".\n` +
        `- Propose 2 à 3 chemins alternatifs si pertinent.\n` +
        `- Aucun autre texte.`

      const resp = await apiClient.post('/chat/ai', {
        mode: 'advisor',
        advisorType: 'etudes-metier',
        message,
        history: []
      })
      const reply = resp?.data?.reply || ''
      const lines = sanitizeAiLines(reply)
      if (!lines.length) throw new Error('Réponse IA vide')
      setStudiesLines(lines)
    } catch (e) {
      console.error('Niveau31 AI error', e)
      const message = e?.response?.data?.error || "Impossible de consulter Zélia pour ce métier. Réessaie dans un instant."
      setAiError(message)
    } finally {
      setAiLoading(false)
    }
  }

  const onSelectJob = async (title) => {
    if (!title) return
    setSelectedJob(title)
    setQuery(title)
    setResults([])
    await requestStudies(title)
  }

  const onReset = () => {
    setSelectedJob('')
    setStudiesLines([])
    setAiError('')
    setQuery('')
  }

  const onFinish = async () => {
    if (finishing) return
    setFinishing(true)
    try {
      // Sauvegarder les données du module
      if (selectedJob && studiesLines.length > 0) {
        await usersAPI.saveExtraInfo([
          {
            question_id: 'niveau31_selected_job',
            question_text: 'Métier exploré',
            answer_text: selectedJob
          },
          {
            question_id: 'niveau31_studies',
            question_text: 'Études pour ce métier',
            answer_text: studiesLines.slice(0, 5).join(' | ')
          }
        ])
      }
      await levelUp({ minLevel: 31, xpReward: XP_PER_LEVEL })
      setShowSuccess(true)
    } catch (e) {
      console.error('Niveau31 levelUp failed', e)
      setAiError('Impossible de valider le module pour le moment. Réessaie.')
    } finally {
      setFinishing(false)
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

  if (showSuccess && pathname.includes('/outils')) {
    return <ToolResult title="Ton parcours est enregistré">
      <p>Tu as exploré une piste pour ton projet. Tu peux revenir choisir un autre métier.</p>
      <div className="tool-actions"><Link to="/app/outils" className="tool-primary">Retour aux outils</Link></div>
    </ToolResult>
  }

  return (
    <div className="tool-stack">
      <div className="tool-workspace">
        {!started && <div className="tool-panel tool-coach">
          <div className="tool-coach-row">
            <img
              src={avatarUrl}
              alt="Avatar"
              className="tool-coach-avatar"
            />
            <div className="tool-coach-content">
              <div className="tool-coach-bubble">
                <div className="tool-section-copy">
                  {typed}
                </div>

              </div>

              {!started && (
                <button
                  type="button"
                  onClick={onNext}
                  className="tool-primary"
                >
                  {step < dialogue.length - 1 ? 'Suivant' : 'Commencer'}
                </button>
              )}

            </div>
          </div>
        </div>}

        <div className="tool-panel">
        <div className="tool-heading-with-icon">
          <div className="tool-heading-icon"><FaMagnifyingGlass /></div>
          <h2>Choisir un métier</h2>
        </div>

        {!started && (
          <div className="tool-muted">Lis le dialogue puis utilise la barre de recherche.</div>
        )}

        {started && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="metier-search" className="tool-kicker">
                Barre de recherche
              </label>
              <input
                id="metier-search"
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  if (selectedJob) {
                    setSelectedJob('')
                    setStudiesLines([])
                  }
                }}
                placeholder="Ex: Data analyst, infirmier, UX designer…"
              />
            </div>

            {/* Suggestion bubbles from user profile */}
            {!selectedJob && jobSuggestions.length > 0 && !query.trim() && (
              <div>
                <p className="tool-kicker">Suggestions basées sur ton profil</p>
                <div className="flex flex-wrap gap-2">
                  {jobSuggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => onSelectJob(suggestion)}
                      className="tool-chip"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {searching && (
              <div className="tool-muted">
                <span className="tool-spinner" />
                <span>Recherche en cours…</span>
              </div>
            )}

            {searchError && (
              <div className="tool-error" role="alert">{searchError}</div>
            )}

            {!selectedJob && query.trim().length >= 2 && !searching && !results.length && !searchError && (
              <div className="tool-muted">Aucun métier trouvé. Essaie un autre mot-clé.</div>
            )}

            {!selectedJob && results.length > 0 && (
              <div className="tool-search-list">
                {results.map((title) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() => onSelectJob(title)}
                    className="tool-search-result"
                  >
                    <strong>{title}</strong>
                    <small>Voir le parcours d'études</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        </div>

        {started && (
        <div className="tool-panel lg:col-span-2">
          <div className="tool-heading-with-icon">
            <div className="tool-heading-icon"><FaGraduationCap /></div>
            <h2>Parcours d'études</h2>
          </div>

          {!selectedJob && (
            <div className="tool-muted">Sélectionne un métier pour afficher le parcours d'études.</div>
          )}

          {selectedJob && aiLoading && (
            <div className="tool-muted">
              <span className="tool-spinner" />
              <span>Génération des études…</span>
            </div>
          )}

          {selectedJob && aiError && (
            <div className="tool-error" role="alert">{aiError}</div>
          )}

          {selectedJob && !aiLoading && !aiError && studiesLines.length > 0 && (
            <>
            <div className="tool-target-card">
              <div className="tool-muted">Métier sélectionné : <strong>{selectedJob}</strong></div>
              <ul>
                {studiesLines.map((line, idx) => (
                  <li key={`${line}-${idx}`}>{line}</li>
                ))}
              </ul>
            </div>
            <div className="tool-actions">
              <button type="button" onClick={onFinish} disabled={finishing} className="tool-primary">
                {finishing ? 'Enregistrement…' : 'Enregistrer ce parcours'}
              </button>
              <button type="button" onClick={onReset} className="tool-secondary">Sélectionner un autre métier</button>
            </div>
            </>
          )}
        </div>
        )}
      </div>

      {showSuccess && !pathname.includes('/outils') && (
        <div className="tool-success-overlay">
          <div className="tool-success-card">
            <div className="tool-success-badge"><FaTrophy /></div>
            <h3>Module terminé !</h3>
            <p>Tu as complété ce niveau avec succès.</p>
            <div className="tool-success-actions">
              <button onClick={() => navigate('/app/activites')} className="tool-secondary">Retour aux activités</button>
              <button onClick={() => navigate('/app/niveau/32')} className="tool-primary">Continuer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}