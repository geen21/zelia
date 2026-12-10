import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { usersAPI } from '../../lib/api'
import { buildAvatarFromProfile } from '../../lib/avatar'
import { XP_PER_LEVEL, levelUp } from '../../lib/progression'
import { supabase } from '../../lib/supabase'
import { ToolProgress } from '../../components/ToolExperience'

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

const QUESTIONS = [
  {
    id: 1,
    text: "Une grosse échéance approche (examen, oral, rendu...). Comment te sens-tu ?",
    options: [
      { id: 'A', text: "Panique à bord, je perds mes moyens" },
      { id: 'B', text: "Un peu de pression, mais ça me motive" },
      { id: 'C', text: "Zen, je prends les choses comme elles viennent" }
    ]
  },
  {
    id: 2,
    text: "Quand tu as trop de choses à faire en même temps...",
    options: [
	  { id: 'A', text: "Je bloque et je procrastine" },
      { id: 'B', text: "Je fais une liste et je priorise" },
      { id: 'C', text: "Je fonce et je fais tout à la dernière minute" }
    ]
  },
  {
    id: 3,
    text: "Après une journée difficile, que fais-tu pour décompresser ?",
    options: [
      { id: 'A', text: "J'y repense en boucle, impossible de dormir" },
      { id: 'B', text: "Sport, musique ou passion pour couper" },
      { id: 'C', text: "Écrans et réseaux sociaux jusqu'à pas d'heure" }
    ]
  },
  {
    id: 4,
    text: "Quand quelqu'un te fait une remarque juste avant un oral...",
    options: [
      { id: 'A', text: "Je rumine et je doute de moi" },
      { id: 'B', text: "Je garde ce qui est utile et je respire" },
      { id: 'C', text: "Je fais comme si de rien n'était, même si ça monte" }
    ]
  },
  {
    id: 5,
    text: "La veille d'une épreuve importante, ton réflexe ressemble plutôt à...",
    options: [
      { id: 'A', text: "Réviser trop tard et dormir peu" },
      { id: 'B', text: "Préparer le nécessaire, puis couper pour dormir" },
      { id: 'C', text: "Repousser la préparation jusqu'au dernier moment" }
    ]
  }
]

const BREATHING_STEPS = [
  { label: 'Inspire', seconds: 4, detail: 'Inspire doucement par le nez.' },
  { label: 'Garde', seconds: 4, detail: "Garde l'air sans forcer." },
  { label: 'Expire', seconds: 6, detail: 'Expire lentement par la bouche.' }
]

const EXERCISES = [
  {
    id: 'breathing',
    title: 'Respiration 4-4-6',
    duration: '2 min',
    type: 'breathing',
    description: 'Pour faire redescendre la pression physique avant un oral, un test ou une décision.'
  },
  {
    id: 'grounding',
    title: 'Ancrage 5-4-3-2-1',
    duration: '3 min',
    type: 'form',
    description: 'Pour sortir de la rumination et revenir dans le présent.',
    prompts: [
      { id: 'see', label: '5 choses que tu vois', placeholder: 'Ex : bureau, fenêtre, cahier...' },
      { id: 'feel', label: '4 sensations physiques', placeholder: 'Ex : pieds au sol, respiration...' },
      { id: 'hear', label: '3 sons que tu entends', placeholder: 'Ex : clavier, voix, silence...' },
      { id: 'small', label: '2 détails minuscules autour de toi', placeholder: 'Ex : couleur, texture...' },
      { id: 'anchor', label: '1 phrase d’ancrage', placeholder: 'Ex : Je peux avancer une étape à la fois.' }
    ]
  },
  {
    id: 'pressure-plan',
    title: 'Plan anti-panique',
    duration: '4 min',
    type: 'form',
    description: 'Pour transformer une inquiétude floue en prochaine action claire.',
    prompts: [
      { id: 'trigger', label: 'Ce qui me stresse', placeholder: 'Ex : ne pas savoir quoi répondre à l’oral' },
      { id: 'control', label: 'Ce que je contrôle vraiment', placeholder: 'Ex : préparer 3 idées, dormir, demander un avis' },
      { id: 'first_step', label: 'Ma première action en 10 minutes', placeholder: 'Ex : écrire le plan de mon introduction' },
      { id: 'support', label: 'La personne ou ressource qui peut m’aider', placeholder: 'Ex : un ami, un prof, Zélia, une fiche' }
    ]
  }
]

const ADVICE_PER_PROFILE = {
  'A': {
    title: "Profil : Sensible au stress",
    text: "Tu as tendance à te laisser envahir par la pression. C'est normal, mais ça se travaille !",
    exerciseId: 'breathing',
    tips: [
      "Pratique la respiration abdominale (cohérence cardiaque) avant les épreuves.",
      "Découpe tes grosses tâches en petites étapes ridicules pour éviter le blocage.",
      "Ne reste pas seul(e) avec tes angoisses, parles-en."
    ]
  },
  'B': {
    title: "Profil : Équilibré & Organisé",
    text: "Tu as de bons réflexes pour gérer la pression. C'est une super force pour ton avenir pro !",
    exerciseId: 'pressure-plan',
    tips: [
      "Continue à planifier, c'est ta force.",
      "Pense à aider ceux qui stressent autour de toi.",
      "N'oublie pas de garder des moments de 'rien' pour recharger les batteries."
    ]
  },
  'C': {
    title: "Profil : À l'instinct / Sous adrénaline",
    text: "Tu fonctionnes à l'énergie, parfois au dernier moment. Ça passe... jusqu'à ce que ça casse ?",
    exerciseId: 'grounding',
    tips: [
      "Attention au manque de sommeil qui augmente le stress de fond.",
      "Essaie d'anticiper un tout petit peu plus pour éviter les nuits blanches.",
      "Trouve des activités de déconnexion sans écrans."
    ]
  }
}

export default function Niveau34() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [profile, setProfile] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState('')

  const [dialogueIdx, setDialogueIdx] = useState(0)
  const [phase, setPhase] = useState('quiz') // intro -> quiz -> result
  const [showSuccess, setShowSuccess] = useState(false)
  const [finishing, setFinishing] = useState(false)
  
  const [currentQIndex, setCurrentQIndex] = useState(0)
  const [answers, setAnswers] = useState({}) // { 1: 'A', 2: 'B' }
  const [resultProfile, setResultProfile] = useState(null)
  const [selectedExerciseId, setSelectedExerciseId] = useState('breathing')
  const [completedExercises, setCompletedExercises] = useState({})
  const [exerciseInputs, setExerciseInputs] = useState({})
  const [breathingRunning, setBreathingRunning] = useState(false)
  const [breathingStep, setBreathingStep] = useState(0)
  const [breathingSecondsLeft, setBreathingSecondsLeft] = useState(BREATHING_STEPS[0].seconds)
  const [breathingCycles, setBreathingCycles] = useState(0)

  const firstName = profile?.first_name || 'toi'
  const completedExerciseIds = useMemo(
    () => Object.keys(completedExercises).filter((id) => completedExercises[id]),
    [completedExercises]
  )
  const selectedExercise = useMemo(
    () => EXERCISES.find((exercise) => exercise.id === selectedExerciseId) || EXERCISES[0],
    [selectedExerciseId]
  )
  const selectedExerciseReady = useMemo(() => {
    if (!selectedExercise) return false
    if (selectedExercise.type === 'breathing') return Boolean(completedExercises[selectedExercise.id]) || breathingCycles >= 3
    return (selectedExercise.prompts || []).every((prompt) => {
      const value = exerciseInputs[`${selectedExercise.id}.${prompt.id}`] || ''
      return value.trim().length >= 2
    })
  }, [breathingCycles, completedExercises, exerciseInputs, selectedExercise])

  const dialogues = useMemo(() => [
    { text: `Le stress fait partie de la vie, ${firstName}. Surtout pendant les études !`, durationMs: 2500 },
    { text: "L'important n'est pas de l'éliminer, mais de savoir le gérer.", durationMs: 2000 },
    { text: "Faisons un petit point rapide sur ta façon de réagir...", durationMs: 2000 },
  ], [firstName])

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
        console.error('Niveau34 load error', e)
        if (!mounted) return
        setError('Erreur de chargement')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [navigate])

  useEffect(() => {
    if (!breathingRunning || selectedExerciseId !== 'breathing' || phase !== 'result') return undefined

    const timer = setTimeout(() => {
      if (breathingSecondsLeft > 1) {
        setBreathingSecondsLeft(prev => prev - 1)
        return
      }

      const nextStep = (breathingStep + 1) % BREATHING_STEPS.length
      if (nextStep === 0) {
        setBreathingCycles(prev => {
          const nextCycles = prev + 1
          if (nextCycles >= 3) {
            setBreathingRunning(false)
            setCompletedExercises(current => ({ ...current, breathing: true }))
          }
          return nextCycles
        })
      }
      setBreathingStep(nextStep)
      setBreathingSecondsLeft(BREATHING_STEPS[nextStep].seconds)
    }, 1000)

    return () => clearTimeout(timer)
  }, [breathingRunning, breathingSecondsLeft, breathingStep, phase, selectedExerciseId])

  const onDialogueNext = () => {
    if (!typedDone) { skip(); return }
    if (dialogueIdx < dialogues.length - 1) {
      setDialogueIdx(prev => prev + 1)
    } else {
      setPhase('quiz')
    }
  }

  const markExerciseDone = (exerciseId = selectedExerciseId) => {
    setCompletedExercises(prev => ({ ...prev, [exerciseId]: true }))
  }

  const resetBreathing = () => {
    setBreathingRunning(false)
    setBreathingStep(0)
    setBreathingSecondsLeft(BREATHING_STEPS[0].seconds)
    setBreathingCycles(0)
  }

  const updateExerciseInput = (exerciseId, promptId, value) => {
    setExerciseInputs(prev => ({ ...prev, [`${exerciseId}.${promptId}`]: value }))
  }

  const handleOptionClick = (optionId) => {
    const nextAnswers = { ...answers, [QUESTIONS[currentQIndex].id]: optionId }
    setAnswers(nextAnswers)

    if (currentQIndex < QUESTIONS.length - 1) {
      setTimeout(() => setCurrentQIndex(prev => prev + 1), 250)
    } else {
      // Calculate result
      calculateResult(nextAnswers)
    }
  }

  const calculateResult = (finalAnswers) => {
    const counts = { 'A': 0, 'B': 0, 'C': 0 }
    Object.values(finalAnswers).forEach(ans => {
      if (counts[ans] !== undefined) counts[ans]++
    })
    
    // Determine dominant profile
    let max = 0
    let dominant = 'B' // default
    Object.entries(counts).forEach(([key, val]) => {
      if (val > max) {
        max = val
        dominant = key
      }
    })

    setResultProfile(dominant)
    setSelectedExerciseId(ADVICE_PER_PROFILE[dominant]?.exerciseId || 'breathing')
    setPhase('result')
  }

  const finishLevel = async () => {
    if (finishing) return
    setFinishing(true)
    setSaveError('')
    try {
      // Save stress profile to extra info
      const profileData = ADVICE_PER_PROFILE[resultProfile]
      await usersAPI.saveExtraInfo([
        {
          question_id: 'niveau34_stress_profile',
          question_text: 'Gestion du stress',
          answer_text: JSON.stringify({
            profile: resultProfile,
            profileTitle: profileData?.title || '',
            answers,
            completedExercises: completedExerciseIds,
            exerciseInputs,
            completedAt: new Date().toISOString()
          })
        }
      ])
      
      await levelUp({ minLevel: 34, xpReward: XP_PER_LEVEL })
      setShowSuccess(true)
    } catch (e) {
      console.error('Niveau34 levelUp failed', e)
      setSaveError("Impossible d'enregistrer tes exercices. Réessaie.")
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
                  {phase === 'quiz' && "Réponds spontanément, il n'y a pas de mauvaise réponse !"}
                  {phase === 'result' && (completedExerciseIds.length > 0
                    ? "Bien. Tu as testé un outil concret : garde-le sous la main quand la pression remonte."
                    : "Voici ton profil. Choisis au moins un exercice à tester avant de terminer.")}
                </div>

              </div>

              <div className="tool-actions">
                {phase === 'intro' && (
                  <button onClick={onDialogueNext} className="tool-primary">
                    {dialogueIdx < dialogues.length - 1 ? 'Suivant' : "C'est parti"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>}

        <div className="tool-panel">
          {phase === 'intro' && (
            <div className="tool-empty">Le questionnaire apparaîtra ici.</div>
          )}

          {phase === 'quiz' && (
            <div className="space-y-6">
              <ToolProgress current={currentQIndex + 1} total={QUESTIONS.length} />
              <p className="tool-note">Réponds spontanément : il n'y a pas de mauvaise réponse.</p>

              <div>
                <h2 className="tool-question">{QUESTIONS[currentQIndex].text}</h2>
                <div className="tool-choices" role="group" aria-label="Ta réponse">
                  {QUESTIONS[currentQIndex].options.map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleOptionClick(opt.id)}
                      className="tool-choice"
                    >
                      {opt.text}
                    </button>
                  ))}
                </div>
              </div>
              <div className="tool-note">
                Question {currentQIndex + 1} sur {QUESTIONS.length}
              </div>
            </div>
          )}

          {phase === 'result' && resultProfile && (
            <div className="tool-stack">
              <div className="tool-stress-summary">
                <h3>{ADVICE_PER_PROFILE[resultProfile].title}</h3>
                <p>{ADVICE_PER_PROFILE[resultProfile].text}</p>
              </div>

              <div>
                <h4>Mes conseils pour toi :</h4>
                <ul className="tool-tip-list">
                  {ADVICE_PER_PROFILE[resultProfile].tips.map((tip, idx) => (
                    <li key={idx}>
                      <span aria-hidden="true">•</span>
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="tool-exercises">
                <div className="tool-panel-heading">
                  <div>
                    <h4>Exercices pour gérer ton stress</h4>
                    <p className="tool-muted">Teste au moins un exercice maintenant, puis garde les autres pour plus tard.</p>
                  </div>
                  <span className="ui-badge">
                    {completedExerciseIds.length}/{EXERCISES.length} fait{completedExerciseIds.length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="tool-exercise-picker">
                  {EXERCISES.map((exercise) => {
                    const isSelected = selectedExerciseId === exercise.id
                    const isDone = Boolean(completedExercises[exercise.id])
                    return (
                      <button
                        key={exercise.id}
                        type="button"
                        onClick={() => setSelectedExerciseId(exercise.id)}
                        className={`tool-exercise-option${isSelected ? ' is-selected' : ''}`}
                      >
                        <div className="tool-panel-heading">
                          <strong>{exercise.title}</strong>
                          <span className={isDone ? 'ui-badge ui-badge--lime' : 'ui-badge'}>
                            {isDone ? 'Fait' : exercise.duration}
                          </span>
                        </div>
                        <p>{exercise.description}</p>
                      </button>
                    )
                  })}
                </div>

                <div className="tool-exercise-detail">
                  <div className="tool-panel-heading">
                    <h5>{selectedExercise.title}</h5>
                    {completedExercises[selectedExercise.id] && <span className="tool-success">Exercice validé</span>}
                  </div>

                  {selectedExercise.type === 'breathing' && (
                    <div className="tool-breathing">
                      <div>
                        <div className="tool-breathing-clock">
                          <strong>{breathingSecondsLeft}</strong>
                          <span>{BREATHING_STEPS[breathingStep].label}</span>
                        </div>
                        <p>{BREATHING_STEPS[breathingStep].detail}</p>
                      </div>
                      <div className="tool-stack">
                        <div>
                          <div className="tool-panel-heading">
                            <span>Cycles terminés</span>
                            <span>{Math.min(breathingCycles, 3)}/3</span>
                          </div>
                          <div className="tool-meter">
                            <div style={{ width: `${Math.min(100, (breathingCycles / 3) * 100)}%` }} />
                          </div>
                        </div>
                        <div className="tool-actions">
                          <button type="button" onClick={() => setBreathingRunning(prev => !prev)} disabled={completedExercises.breathing} className="tool-primary">
                            {breathingRunning ? 'Pause' : 'Démarrer'}
                          </button>
                          <button type="button" onClick={resetBreathing} className="tool-secondary">
                            Recommencer
                          </button>
                          <button type="button" onClick={() => markExerciseDone('breathing')} disabled={!selectedExerciseReady} className="tool-primary">
                            Valider
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedExercise.type === 'form' && (
                    <div className="tool-stack">
                      {selectedExercise.prompts.map((prompt) => (
                        <label key={prompt.id}>
                          <span>{prompt.label}</span>
                          <textarea
                            placeholder={prompt.placeholder}
                            value={exerciseInputs[`${selectedExercise.id}.${prompt.id}`] || ''}
                            onChange={(event) => updateExerciseInput(selectedExercise.id, prompt.id, event.target.value)}
                          />
                        </label>
                      ))}
                      <button type="button" onClick={() => markExerciseDone(selectedExercise.id)} disabled={!selectedExerciseReady} className="tool-primary">
                        {completedExercises[selectedExercise.id] ? 'Exercice validé' : 'Valider cet exercice'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {phase === 'result' && <div className="tool-panel">
        <p className="tool-note">Teste au moins un exercice avant d'enregistrer ton profil et tes réponses.</p>
        {saveError && <p className="tool-error" role="alert">{saveError}</p>}
        <div className="tool-actions">
          <button type="button" onClick={finishLevel} disabled={finishing || completedExerciseIds.length === 0 || showSuccess} className="tool-primary">
            {showSuccess ? 'Enregistré' : finishing ? 'Enregistrement…' : completedExerciseIds.length === 0 ? 'Teste un exercice pour enregistrer' : 'Enregistrer mes exercices'}
          </button>
        </div>
        {showSuccess && pathname.includes('/outils') && <p className="tool-note" role="status">Profil et exercices enregistrés.</p>}
      </div>}

      {/* Success Popup */}
      {showSuccess && !pathname.includes('/outils') && (
        <div className="tool-success-overlay">
          <div className="tool-success-card">
            <div className="tool-success-badge">OK</div>
            <h3>Exercices enregistrés !</h3>
            <p>Prendre soin de son mental, c'est aussi important que les notes.</p>
            <div className="tool-success-actions">
              <button onClick={() => navigate('/app/activites')} className="tool-secondary">Retour aux activités</button>
              <button onClick={() => navigate('/app/niveau/35')} className="tool-primary">Continuer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}