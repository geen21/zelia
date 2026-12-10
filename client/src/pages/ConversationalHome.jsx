import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { analysisAPI, usersAPI } from '../lib/api'
import { resolveAvatarUrl } from '../lib/avatar'
import { normalizeExtraInfoEntries } from '../lib/userContext'
import { ORIENTATION_VIDEO_COMPLETION_ID, ORIENTATION_VIDEO_ITEMS, ORIENTATION_VIDEO_TOOL_PATH } from '../lib/videoToolSequence'
import { trackSiteEvent } from '../lib/analytics.js'
import { ZELIA_MASCOT_SRC } from '../lib/brandAssets.js'
import './ConversationalHome.css'

const ORIENTATION_VIDEO_DONE_IDS = ORIENTATION_VIDEO_ITEMS.map((video) => video.questionId)

const ACTIONS = [
  { id: 'jobs-ranking', label: 'Classement des métiers', detail: 'Classe les métiers proposés selon tes préférences.', to: '/app/outils/classement-metiers', icon: 'ph-sort-ascending', doneIds: ['niveau18_rank_1'] },
  { id: 'orientation-videos', label: 'Vidéo orientation', detail: "Découvre les contenus utiles pour construire ton orientation.", to: ORIENTATION_VIDEO_TOOL_PATH, icon: 'ph-video', doneIds: [ORIENTATION_VIDEO_COMPLETION_ID], doneAllIds: ORIENTATION_VIDEO_DONE_IDS },
  { id: 'orientation-quiz', label: 'Quiz stat orientation', detail: "Teste tes repères sur l'orientation après le bac.", to: '/app/outils/quiz-orientation', icon: 'ph-chart-pie', doneIds: ['niveau24_quiz_completed'] },
  { id: 'personality', label: 'Découvre tes domaines de prédilection', detail: 'Explore tes préférences et tes points forts.', to: '/app/outils/personnalite', icon: 'ph-brain', donePrefixes: ['mbti_', 'niveau4_'] },
  { id: 'future-letter', label: 'Lettre à soi-même', detail: 'Écris à la personne que tu seras dans cinq ans.', to: '/app/outils/lettre-futur', icon: 'ph-envelope', doneIds: ['niveau33_letter_completed'] },
  { id: 'english', label: "Teste ton niveau d'anglais", detail: 'Évalue ton niveau et identifie tes prochaines priorités.', to: '/app/outils/anglais', icon: 'ph-translate', doneIds: ['niv5_english_level'] },
  { id: 'cv', label: 'Prépare ton CV', detail: 'Génère automatiquement un CV structuré à partir de tes informations.', to: '/app/outils/cv', icon: 'ph-identification-card', doneIds: ['niveau17_cv_data', 'niveau17_cv_pdf_url'] },
  { id: 'letter', label: 'Prépare ta lettre de motivation', detail: 'Génère automatiquement une lettre adaptée à ton projet.', to: '/app/lettre', icon: 'ph-file-text', doneIds: ['lettre_generated', 'niveau14_letter_generated'] },
  { id: 'parcoursup', label: 'Comprends Parcoursup', detail: 'Retrouve les informations essentielles pour préparer tes vœux.', to: '/app/outils/parcoursup', icon: 'ph-info', doneIds: ['niveau26_parcoursup_read'] },
  { id: 'pitch', label: 'Entraîne-toi à pitcher', detail: 'Prépare une présentation claire et convaincante.', to: '/app/outils/pitch', icon: 'ph-microphone', doneIds: ['niveau28_pitch_rating'] },
  { id: 'interview', label: 'Simule un entretien', detail: "Entraîne-toi à répondre aux questions d'un entretien.", to: '/app/outils/entretien', icon: 'ph-chats-circle', doneIds: ['niveau29_interview_done'] }
]

// Curated activity roadmap shown on the dashboard header.
const DASHBOARD_STEPS = [
  { actionId: 'jobs-ranking', title: 'Classement des métiers', timeMin: 5, points: 25 },
  { actionId: 'orientation-videos', title: 'Vidéo orientation', timeMin: 8, points: 25 },
  { actionId: 'orientation-quiz', title: 'Quiz stat orientation', timeMin: 4, points: 20 },
  { actionId: 'personality', title: 'Découvre tes domaines de prédilection', timeMin: 8, points: 35 },
  { actionId: 'future-letter', title: 'Lettre à soi-même', timeMin: 5, points: 20 },
  { actionId: 'english', title: "Teste ton niveau d'anglais", timeMin: 6, points: 25 },
  { actionId: 'cv', title: 'Prépare ton CV', timeMin: 10, points: 50 },
  { actionId: 'letter', title: 'Prépare ta lettre de motivation', timeMin: 8, points: 35 },
  { actionId: 'parcoursup', title: 'Comprends Parcoursup', timeMin: 5, points: 20 },
  { actionId: 'pitch', title: 'Entraîne-toi à pitcher', timeMin: 6, points: 30 },
  { actionId: 'interview', title: 'Simule un entretien', timeMin: 10, points: 45 }
]

function getStoredAvatarUrl() {
  try {
    return localStorage.getItem('avatar_url') || ''
  } catch {
    return ''
  }
}

function isActionDone(action, extraInfoEntries, hasResults) {
  if (action.doneWhen === 'hasResults' && hasResults) return true
  const ids = new Set(extraInfoEntries.map((entry) => String(entry?.question_id || '').toLowerCase()))
  if (action.doneAllIds?.length && action.doneAllIds.every((id) => ids.has(id.toLowerCase()))) return true
  if (action.doneIds?.some((id) => ids.has(id.toLowerCase()))) return true
  return action.donePrefixes?.some((prefix) => [...ids].some((id) => id.startsWith(prefix.toLowerCase()))) || false
}

export default function ConversationalHome() {
  const navigate = useNavigate()
  const [avatarUrl, setAvatarUrl] = useState(getStoredAvatarUrl)
  const [firstName, setFirstName] = useState('')
  const [extraInfoEntries, setExtraInfoEntries] = useState([])
  const [hasResults, setHasResults] = useState(false)

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const [profileRes, userRes, extraRes, resultsRes] = await Promise.all([
          usersAPI.getProfile().catch(() => null),
          usersAPI.getCurrentUser().catch(() => null),
          usersAPI.getExtraInfo().catch(() => null),
          analysisAPI.getMyResults().catch(() => null)
        ])
        if (!active) return
        const profile = profileRes?.data?.profile || profileRes?.data || null
        const userId = userRes?.data?.user?.id || profile?.id || 'zelia'
        const results = resultsRes?.data?.results || null
        const entries = normalizeExtraInfoEntries(extraRes)
        const resolvedAvatar = resolveAvatarUrl({ profile, analysis: results, seed: userId })
        setExtraInfoEntries(entries)
        setFirstName(profile?.first_name || profile?.prenom || '')
        setHasResults(Boolean(results))
        if (resolvedAvatar) setAvatarUrl(resolvedAvatar)
      } catch (error) {
        console.warn('Could not load the student dashboard', error)
      }
    })()
    return () => { active = false }
  }, [])

  const actions = useMemo(() => (
    ACTIONS.map((action) => ({
      ...action,
      done: isActionDone(action, extraInfoEntries, hasResults)
    }))
  ), [extraInfoEntries, hasResults])

  const actionsById = useMemo(() => (
    Object.fromEntries(actions.map((action) => [action.id, action]))
  ), [actions])

  const dashboardSteps = useMemo(() => (
    DASHBOARD_STEPS.map((step) => ({ ...step, action: actionsById[step.actionId] })).filter((step) => step.action)
  ), [actionsById])

  const dashboardDoneCount = useMemo(() => (
    dashboardSteps.filter((step) => step.action.done).length
  ), [dashboardSteps])

  const dashboardNextIndex = useMemo(() => (
    dashboardSteps.findIndex((step) => !step.action.done)
  ), [dashboardSteps])

  const dashboardProgressPercent = dashboardSteps.length
    ? Math.round((dashboardDoneCount / dashboardSteps.length) * 100)
    : 0

  const handleAction = (action) => {
    trackSiteEvent('app_activity_selected', { tool_id: action.to.split('/').at(-1), navigation_area: 'dashboard' })
    navigate(action.to)
  }

  return (
    <div className="dash-home ui-enter">
      <section className="dash-card dash-greeting">
        <div className="dash-greeting-row">
          <img className="dash-avatar" src={avatarUrl || ZELIA_MASCOT_SRC} alt={avatarUrl ? 'Ton avatar' : ''} />
          <div className="dash-greeting-text">
            <h1>Salut {firstName || 'toi'} !</h1>
            <p>Ton parcours sur-mesure t'attend</p>
          </div>
          <Link to="/app/profile" className="dash-edit-btn" aria-label="Modifier mon profil" title="Modifier mon profil">
            <i className="ph ph-pencil-simple" aria-hidden="true" />
          </Link>
        </div>

        <div className="dash-progress">
          <div className="dash-progress-labels">
            <span>Progression</span>
            <span>{dashboardDoneCount}/{dashboardSteps.length} étapes</span>
          </div>
          <div className="dash-progress-track"><span style={{ width: `${dashboardProgressPercent}%` }} /></div>
        </div>

        <nav className="dash-pill-nav" aria-label="Navigation rapide">
          <Link to="/app/outils" className="dash-pill">
            <i className="ph ph-wrench" aria-hidden="true" />
            <span>Outils</span>
          </Link>
          <Link to="/app/formations" className="dash-pill">
            <i className="ph ph-graduation-cap" aria-hidden="true" />
            <span>Formations</span>
          </Link>
          <Link to="/app/results" className="dash-pill">
            <i className="ph ph-chart-line-up" aria-hidden="true" />
            <span>Résultats</span>
          </Link>
        </nav>
      </section>

      <Link to="/app/discuter" className="dash-card dash-chat-cta">
        <img src={ZELIA_MASCOT_SRC} alt="" aria-hidden="true" />
        <div className="dash-chat-cta-text">
          <p>Discuter avec Zélia</p>
          <h2>Une question ? Pose-la directement à ta conseillère.</h2>
        </div>
        <span className="dash-chat-cta-btn">
          <i className="ph ph-chat-circle-dots" aria-hidden="true" />
          Ouvrir la discussion
        </span>
      </Link>

      <section className="dash-card dash-timeline-card">
        <h2>Crée ton avenir !</h2>
        <p>Apprends à te connaître un peu plus à chaque étape pour cibler les études et les métiers qui te correspondent vraiment.</p>
        <ol className="dash-timeline">
          {dashboardSteps.map((step, index) => {
            const status = step.action.done ? 'done' : index === dashboardNextIndex ? 'next' : 'upcoming'
            const markerIcon = status === 'done' ? 'ph-check' : status === 'next' ? 'ph-play-fill' : step.action.icon
            return (
              <li key={step.actionId} className={`dash-step is-${status}`}>
                <button
                  type="button"
                  className="dash-step-marker"
                  onClick={() => handleAction(step.action)}
                  aria-label={status === 'done' ? `${step.title}, terminé` : step.title}
                >
                  <i className={`ph ${markerIcon}`} aria-hidden="true" />
                </button>
                <div className="dash-step-body">
                  <strong>{step.title}</strong>
                  {status === 'done' ? (
                    step.actionId === 'bilan'
                      ? <Link to="/app/results" className="dash-step-cta">Revoir mes résultats</Link>
                      : <span className="dash-step-done-tag"><i className="ph ph-check-circle" aria-hidden="true" />Terminé</span>
                  ) : (
                    <div className="dash-step-meta">
                      <span><i className="ph ph-clock" aria-hidden="true" />{step.timeMin} min</span>
                      <span><i className="ph ph-star" aria-hidden="true" />+{step.points} pts</span>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
