import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { ToolResult } from '../../components/ToolExperience'
import apiClient, { usersAPI } from '../../lib/api'
import { buildAvatarFromProfile } from '../../lib/avatar'
import { XP_PER_LEVEL, levelUp } from '../../lib/progression'
import { supabase } from '../../lib/supabase'
import { FaThumbsUp, FaFaceMeh, FaLightbulb } from 'react-icons/fa6'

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

export default function Niveau32() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [profile, setProfile] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState('')

  const [dialogueIdx, setDialogueIdx] = useState(0)
  const [phase, setPhase] = useState('skills') // intro -> skills -> question -> success
  const [showSuccess, setShowSuccess] = useState(false)
  const [finishing, setFinishing] = useState(false)

  // Skills recommendation state
  const [recommendedSkills, setRecommendedSkills] = useState([])
  const [loadingSkills, setLoadingSkills] = useState(false)
  const [targetJob, setTargetJob] = useState('')

  const firstName = profile?.first_name || 'toi'

  const dialogues = useMemo(() => [
    { text: `${firstName}, je vais regarder avec toi les compétences utiles pour ton métier.`, durationMs: 2200 },
    { text: `Les bonnes skills t'aident à progresser plus vite et à te démarquer.`, durationMs: 2200 },
    { text: `Voici une petite liste de compétences à développer en priorité...`, durationMs: 2200 },
  ], [firstName])

  const currentDialogue = dialogues[dialogueIdx] || { text: '', durationMs: 1500 }
  const { text: typed, done: typedDone, skip } = useTypewriter(
    phase === 'intro' ? currentDialogue.text : '',
    currentDialogue.durationMs
  )

  // Load profile and results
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

        // Determine target job for skill recommendations
        const homePreference = (prof?.home_preference || '').trim()
        let jobForSkills = homePreference

        // If home_preference is "questionnaire" or empty, use job_recommendations from inscription questionnaire
        if (!homePreference || homePreference.toLowerCase() === 'questionnaire') {
          try {
            // Fetch from user_results with questionnaire_type = 'inscription'
            const { data: userResultsData } = await supabase
              .from('user_results')
              .select('job_recommendations, questionnaire_type')
              .eq('user_id', user.id)
              .eq('questionnaire_type', 'inscription')
              .order('created_at', { ascending: false })
              .limit(1)
              .single()
            
            if (userResultsData?.job_recommendations) {
              let list = userResultsData.job_recommendations
              if (typeof list === 'string') {
                try { list = JSON.parse(list) } catch {}
              }
              if (Array.isArray(list) && list.length > 0) {
                // Use first recommendation title
                const title = list[0]?.title || list[0]?.intitule || (typeof list[0] === 'string' ? list[0] : '')
                jobForSkills = title || 'un métier créatif'
              }
            }
          } catch (e) {
            console.warn('Could not fetch job recommendations from user_results:', e)
            jobForSkills = 'un métier créatif'
          }
        }

        setTargetJob(jobForSkills)

      } catch (e) {
        console.error('Niveau32 load error', e)
        if (!mounted) return
        setError('Erreur de chargement')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [navigate])

  // Generate skill recommendations when entering skills phase
  useEffect(() => {
    if (phase === 'skills' && recommendedSkills.length === 0 && !loadingSkills && targetJob) {
      generateSkills()
    }
  }, [phase, recommendedSkills.length, loadingSkills, targetJob])

  const generateSkills = async () => {
    setLoadingSkills(true)
    try {
      const prompt = `L'élève souhaite devenir "${targetJob}".
Propose 5 compétences clés à développer pour réussir dans ce métier.
Chaque compétence doit être très courte (4 mots maximum), concrète et actionnable.

Réponds en JSON strict : un tableau de 5 strings.
Exemple pour développeur web: ["Logique", "JavaScript", "Résolution de bugs", "Travail en équipe", "Veille technique"]
Réponds UNIQUEMENT avec le JSON, sans texte autour.`

      const resp = await apiClient.post('/chat/ai', {
        mode: 'advisor',
        advisorType: 'projects-generator',
        message: prompt,
        history: []
      })

      const reply = resp?.data?.reply || ''
      const jsonMatch = reply.match(/\[[\s\S]*\]/)
      
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0])
        if (Array.isArray(parsed) && parsed.length > 0) {
          setRecommendedSkills(parsed.slice(0, 5))
          return
        }
      }
      
      setRecommendedSkills([
        'Communication',
        'Organisation',
        'Curiosité',
        'Esprit d\'analyse',
        'Travail en équipe'
      ])
    } catch (e) {
      console.error('Skill generation error:', e)
      setRecommendedSkills([
        'Communication',
        'Organisation',
        'Curiosité',
        'Esprit d\'analyse',
        'Travail en équipe'
      ])
    } finally {
      setLoadingSkills(false)
    }
  }

  const onDialogueNext = () => {
    if (!typedDone) { skip(); return }
    if (dialogueIdx < dialogues.length - 1) {
      setDialogueIdx(prev => prev + 1)
    } else {
      setPhase('skills')
    }
  }

  const handleAnswer = (hasIdeas) => {
    // User answered the question - proceed to finish
    setPhase('finishing')
    finishLevel()
  }

  const finishLevel = async () => {
    if (finishing) return
    setFinishing(true)
    setSaveError('')
    try {
      // Save recommended skills to extra info
      await usersAPI.saveExtraInfo([
        {
          question_id: 'niveau32_skills_completed',
          question_text: 'Compétences recommandées par métier',
          answer_text: JSON.stringify({
            targetJob,
            recommendedSkills,
            completedAt: new Date().toISOString()
          })
        }
      ])
      
      await levelUp({ minLevel: 32, xpReward: XP_PER_LEVEL })
      setShowSuccess(true)
    } catch (e) {
      console.error('Niveau32 levelUp failed', e)
      setSaveError("Impossible d'enregistrer tes compétences. Réessaie.")
      setPhase('skills')
    } finally {
      setFinishing(false)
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
    return <ToolResult title="Tes compétences sont enregistrées">
      <p>Choisis une ou deux compétences et cherche une occasion concrète de les pratiquer.</p>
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
                  {phase === 'skills' && !loadingSkills && `Est-ce que ces compétences te parlent ?`}
                  {phase === 'skills' && loadingSkills && 'Je prépare une sélection de compétences pour toi...'}
                  {phase === 'finishing' && 'Super ! Continue comme ça !'}
                </div>

              </div>

              <div className="tool-actions">
                {phase === 'intro' && (
                  <button onClick={onDialogueNext} className="tool-primary">
                    {dialogueIdx < dialogues.length - 1 ? 'Suivant' : 'Voir les skills'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>}

        <div className="tool-panel">
          <div className="tool-panel-heading">
            <h2>Compétences à développer</h2>
          </div>

          {phase === 'intro' && (
            <div className="tool-empty">Les compétences recommandées apparaîtront après le dialogue.</div>
          )}

          {(phase === 'skills' || phase === 'finishing') && (
            <div className="tool-stack">
              {/* Target job display */}
              <div className="tool-target-card">
                <p className="tool-muted">Métier ciblé :</p>
                <p><strong>{targetJob}</strong></p>
              </div>

              {/* Skill recommendations */}
              {loadingSkills ? (
                <div className="tool-state">
                  <span className="tool-spinner" />
                  <p>Génération des compétences...</p>
                </div>
              ) : (
                <div>
                  <p className="tool-kicker">Compétences suggérées :</p>
                  <ul className="tool-skill-list">
                    {recommendedSkills.map((skill, idx) => (
                      <li key={idx} className="tool-skill-item">
                        <span className="tool-skill-number">
                          {idx + 1}
                        </span>
                        <span>{skill}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="tool-context">
                <p>
                  <FaLightbulb className="inline w-4 h-4" aria-hidden="true" /> Commence par une ou deux compétences prioritaires, puis cherche une expérience concrète pour les pratiquer.
                </p>
              </div>
              {saveError && <p className="tool-error" role="alert">{saveError}</p>}
              {!loadingSkills && <>
                <p><strong>Est-ce que ces compétences te parlent ?</strong></p>
                <div className="tool-actions">
                  <button type="button" onClick={() => handleAnswer(true)} disabled={finishing} className="tool-primary">Oui <FaThumbsUp aria-hidden="true" /></button>
                  <button type="button" onClick={() => handleAnswer(false)} disabled={finishing} className="tool-secondary">Non <FaFaceMeh aria-hidden="true" /></button>
                </div>
                {finishing && <p role="status">Enregistrement…</p>}
              </>}
            </div>
          )}
        </div>
      </div>

      {/* Success Popup */}
      {showSuccess && !pathname.includes('/outils') && (
        <div className="tool-success-overlay">
          <div className="tool-success-card">
            <div className="tool-success-badge">OK</div>
            <h3>Module terminé !</h3>
            <p>Tu as identifié des compétences utiles pour avancer vers ton futur métier.</p>
            <div className="tool-success-actions">
              <button onClick={() => navigate('/app/activites')} className="tool-secondary">Retour aux activités</button>
              <button onClick={() => navigate('/app/niveau/33')} className="tool-primary">Continuer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}