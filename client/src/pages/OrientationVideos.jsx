import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usersAPI } from '../lib/api'
import { ToolProgress } from '../components/ToolExperience'
import {
  ORIENTATION_VIDEO_COMPLETION_ID,
  ORIENTATION_VIDEO_ITEMS
} from '../lib/videoToolSequence'
import './OrientationVideos.css'

function getEntryIds(entries = []) {
  return new Set(entries.map((entry) => String(entry?.question_id || '').toLowerCase()).filter(Boolean))
}

export default function OrientationVideos() {
  const navigate = useNavigate()
  const [activeLevel, setActiveLevel] = useState(ORIENTATION_VIDEO_ITEMS[0]?.level || 2)
  const [watchedIds, setWatchedIds] = useState(() => new Set())
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState('')
  const [error, setError] = useState('')

  const activeVideo = useMemo(
    () => ORIENTATION_VIDEO_ITEMS.find((video) => video.level === activeLevel) || ORIENTATION_VIDEO_ITEMS[0],
    [activeLevel]
  )
  const activeIndex = ORIENTATION_VIDEO_ITEMS.findIndex((video) => video.level === activeVideo?.level)
  const nextVideo = ORIENTATION_VIDEO_ITEMS[activeIndex + 1] || null
  const watchedCount = ORIENTATION_VIDEO_ITEMS.filter((video) => watchedIds.has(video.questionId.toLowerCase())).length
  const allComplete = watchedCount === ORIENTATION_VIDEO_ITEMS.length
  const currentWatched = activeVideo ? watchedIds.has(activeVideo.questionId.toLowerCase()) : false

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const response = await usersAPI.getExtraInfo()
        if (!active) return
        const ids = getEntryIds(response?.data?.entries || [])
        if (ids.has(ORIENTATION_VIDEO_COMPLETION_ID)) {
          ORIENTATION_VIDEO_ITEMS.forEach((video) => ids.add(video.questionId.toLowerCase()))
        }
        setWatchedIds(ids)
      } catch (loadError) {
        console.warn('Orientation videos progress load failed:', loadError)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [])

  async function markWatched(video, { continueAfter = false } = {}) {
    if (!video || savingId) return

    const nextWatched = new Set(watchedIds)
    nextWatched.add(video.questionId.toLowerCase())
    const nextVideoCount = ORIENTATION_VIDEO_ITEMS.filter((item) => nextWatched.has(item.questionId.toLowerCase())).length
    const completesPlaylist = nextVideoCount === ORIENTATION_VIDEO_ITEMS.length
    const entries = [
      {
        question_id: video.questionId,
        question_text: video.questionText,
        answer_text: JSON.stringify({
          videoId: video.videoId,
          watchedAt: new Date().toISOString(),
          source: 'orientation-videos'
        })
      }
    ]

    if (completesPlaylist && !watchedIds.has(ORIENTATION_VIDEO_COMPLETION_ID)) {
      nextWatched.add(ORIENTATION_VIDEO_COMPLETION_ID)
      entries.push({
        question_id: ORIENTATION_VIDEO_COMPLETION_ID,
        question_text: 'Playlist vidéos orientation terminée',
        answer_text: new Date().toISOString()
      })
    }

    setSavingId(video.questionId)
    setError('')
    try {
      await usersAPI.saveExtraInfo(entries)
      setWatchedIds(nextWatched)
      if (continueAfter && nextVideo) {
        setActiveLevel(nextVideo.level)
      } else if (continueAfter && !nextVideo) {
        navigate('/app', { replace: true })
      }
    } catch (saveError) {
      console.error('Orientation video save failed:', saveError)
      setError("Impossible d'enregistrer la vidéo pour le moment.")
    } finally {
      setSavingId('')
    }
  }

  function handlePrimaryAction() {
    if (!activeVideo) return
    if (currentWatched) {
      if (nextVideo) setActiveLevel(nextVideo.level)
      else navigate('/app', { replace: true })
      return
    }
    markWatched(activeVideo, { continueAfter: true })
  }

  const primaryLabel = currentWatched
    ? nextVideo ? 'Vidéo suivante' : 'Terminer'
    : nextVideo ? 'Valider et continuer' : 'Valider et terminer'

  if (loading) {
    return <div className="tool-state" role="status">Chargement des vidéos...</div>
  }

  return (
    <div className="orientation-videos ui-enter">
      <section className="tool-panel orientation-videos-progress">
        <ToolProgress current={watchedCount} total={ORIENTATION_VIDEO_ITEMS.length} label="Vidéos vues" />
      </section>

      {error && (
        <div className="tool-error" role="alert">
          {error}
        </div>
      )}

      <div className="orientation-videos-layout">
        <aside className="orientation-videos-list" aria-label="Playlist">
          {ORIENTATION_VIDEO_ITEMS.map((video, index) => {
            const watched = watchedIds.has(video.questionId.toLowerCase())
            const active = video.level === activeVideo.level
            return (
              <button
                key={video.level}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveLevel(video.level)}
                className={`orientation-video-item${active ? ' is-active' : ''}${watched ? ' is-watched' : ''}`}
              >
                <div className="orientation-video-item-inner">
                  <span className="orientation-video-number">
                    {watched ? <i className="ph ph-check" aria-hidden="true" /> : index + 1}
                  </span>
                  <span>
                    <strong>{video.title}</strong>
                    <small>{video.description}</small>
                  </span>
                </div>
              </button>
            )
          })}
        </aside>

        <section className="tool-panel tool-panel-flush orientation-video-player">
          <div className="orientation-video-frame">
            <iframe
              key={activeVideo.videoId}
              src={`https://www.youtube.com/embed/${activeVideo.videoId}?rel=0&modestbranding=1&playsinline=1`}
              title={activeVideo.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
          <div className="orientation-video-copy">
            <div className="orientation-video-title-row">
              <div>
                <p>Vidéo {activeIndex + 1}</p>
                <h2>{activeVideo.title}</h2>
                <p>{activeVideo.description}</p>
              </div>
              {currentWatched && (
                <span className="orientation-video-seen">
                  Vue
                </span>
              )}
            </div>

            <div className="orientation-video-actions">
              {!currentWatched && (
                <button
                  type="button"
                  onClick={() => markWatched(activeVideo)}
                  disabled={Boolean(savingId)}
                  className="tool-secondary"
                >
                  {savingId === activeVideo.questionId ? 'Validation...' : 'Marquer comme vue'}
                </button>
              )}
              <button
                type="button"
                onClick={handlePrimaryAction}
                disabled={Boolean(savingId)}
                className="tool-primary"
              >
                {savingId === activeVideo.questionId ? 'Validation...' : primaryLabel}
              </button>
            </div>
          </div>
        </section>
      </div>

      {allComplete && (
        <section className="orientation-videos-complete" role="status">
          <strong>Module terminé</strong>
          Tes vidéos orientation sont validées. Tu peux revenir dessus depuis la boîte à outils quand tu veux.
        </section>
      )}
    </div>
  )
}