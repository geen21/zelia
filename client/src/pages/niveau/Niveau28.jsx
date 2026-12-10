import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import apiClient, { usersAPI } from '../../lib/api'
import { XP_PER_LEVEL, levelUp } from '../../lib/progression'
import { supabase } from '../../lib/supabase'

export default function Niveau28() {
  const navigate = useNavigate()
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [jobTitleFromResults, setJobTitleFromResults] = useState('')

  const mediaRecorderRef = useRef(null)
  const [recording, setRecording] = useState(false)
  const chunksRef = useRef([])
  const [audioUrl, setAudioUrl] = useState('')
  const [rating, setRating] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')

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

        try {
          const anal = await apiClient.get('/analysis/my-results', { headers: { 'Cache-Control': 'no-cache' }, params: { _: Date.now() } })
          const r = anal?.data?.results || {}
          const list = r.jobRecommendations || r.job_recommandations || []
          if (Array.isArray(list) && list.length > 0) setJobTitleFromResults(list[0]?.title || '')
        } catch {}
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

  const pitchText = useMemo(() => {
    const fn = profile?.first_name || ''
    const ln = profile?.last_name || ''
    const dep = profile?.department || ''
    const pref = profile?.home_preference || ''
    const jobTitle = (String(pref).toLowerCase() === 'questionnaire')
      ? (jobTitleFromResults || 'un métier qui me correspond')
      : (pref || jobTitleFromResults || 'un métier qui me correspond')
    return (
      `Bonjour, je m'appelle ${fn} ${ln}, j'habite actuellement dans le ${dep}. ` +
      `Ce qui me motive profondément dans le métier de ${jobTitle}, c'est de comprendre comment les choses fonctionnent et comment les améliorer. ` +
      `Je ne me contente jamais de la première réponse ; ma curiosité me pousse à explorer différentes perspectives avant d'agir.\n\n` +
      `J'aborde chaque nouveau défi avec la même méthode : j'écoute, j'apprends vite, et je connecte les idées et les gens pour construire quelque chose qui a du sens. ` +
      `Je crois fermement que les meilleures solutions naissent de la collaboration et d'une vision d'ensemble.\n\n` +
      `Mon objectif n'est pas simplement d'accomplir des tâches, mais d'apporter une énergie positive et une volonté de faire avancer les projets. ` +
      `Je cherche à m'investir dans un environnement où je pourrai continuer à apprendre et avoir un impact concret.`
    )
  }, [profile, jobTitleFromResults])

  const startRecording = async () => {
    try {
      setAudioUrl('')
      setSaved(false)
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', ''].find(
        (t) => !t || MediaRecorder.isTypeSupported(t)
      ) || ''
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      const chosenType = mr.mimeType || mimeType || 'audio/wav'
      chunksRef.current = []
      mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data) }
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: chosenType })
        const url = URL.createObjectURL(blob)
        setAudioUrl(url)
        setRecording(false)
        stream.getTracks().forEach((t) => t.stop())
      }
      mediaRecorderRef.current = mr
      mr.start()
      setRecording(true)
    } catch (e) {
      console.error('Recording start failed', e)
      alert("Impossible d'accéder au micro. Autorise le micro puis réessaie.")
    }
  }

  const stopRecording = () => {
    try { mediaRecorderRef.current?.stop() } catch {}
  }

  const resetPractice = () => {
    setAudioUrl('')
    setRating(null)
    setSaved(false)
  }

  async function saveRating() {
    if (rating === null || saving) return
    setSaving(true)
    setSaveError('')
    try {
      await usersAPI.saveExtraInfo([
        {
          question_id: 'niveau28_pitch_rating',
          question_text: 'Note auto-évaluation du pitch',
          answer_text: `${rating}/10`
        }
      ])
      await levelUp({ minLevel: 28, xpReward: XP_PER_LEVEL })
      setSaved(true)
    } catch (e) {
      console.error('Pitch rating save failed:', e)
      setSaveError("Impossible d'enregistrer ta note. Réessaie.")
    } finally {
      setSaving(false)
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
        <div className="tool-panel">
          <p className="tool-muted">
            Prépare-toi à te présenter en 1 minute. Lis (ou adapte) le texte d'exemple ci-dessous, enregistre-toi, puis note ta prestation.
          </p>
        </div>

        <div className="tool-panel">
          <h2>Texte d'exemple</h2>
          <div className="tool-section-copy">{pitchText}</div>
        </div>

        <div className="tool-panel">
          <h2>Enregistre-toi</h2>
          <div className="tool-actions">
            {!recording && (
              <button onClick={startRecording} className="tool-primary">S'enregistrer</button>
            )}
            {recording && (
              <button onClick={stopRecording} className="tool-danger">Arrêter</button>
            )}
            {audioUrl && !recording && (
              <>
                <audio controls src={audioUrl} />
                <button onClick={resetPractice} className="tool-secondary">Réenregistrer</button>
              </>
            )}
          </div>
        </div>

        <div className="tool-panel">
          <h2>Note ta prestation</h2>
          <div className="tool-rating-grid">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => (
              <button
                key={val}
                type="button"
                aria-label={`Note ${val} sur 10`}
                aria-pressed={rating === val}
                onClick={() => { setRating(val); setSaved(false) }}
                className={`tool-rating-button${val >= 8 ? ' is-high' : ''}`}
              >
                {val}
              </button>
            ))}
          </div>
          <div className="tool-meter">
            <div
              style={{ width: `${rating !== null ? rating * 10 : 0}%` }}
            />
          </div>
          <button
            onClick={saveRating}
            disabled={rating === null || saving}
            className="tool-primary"
          >
            {saving ? 'Enregistrement…' : 'Enregistrer ma note'}
          </button>

          {saveError && <p className="tool-error" role="alert">{saveError}</p>}
          {saved && rating !== null && (
            <div className="tool-stack">
              <p className="tool-success">
                {rating >= 8
                  ? 'Belle prestation ! Ta note a été enregistrée.'
                  : "Note enregistrée. N'hésite pas à te réenregistrer et à retenter jusqu'à ce que tu sois vraiment fier·ère de toi."}
              </p>
              <div className="tool-actions">
                <Link to="/app" className="tool-primary">Retour à l'accueil</Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
