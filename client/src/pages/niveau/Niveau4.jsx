import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import apiClient, { analysisAPI, usersAPI } from '../../lib/api'
import { buildAvatarFromProfile } from '../../lib/avatar'
import { XP_PER_LEVEL, levelUp } from '../../lib/progression'
import { supabase } from '../../lib/supabase'
import { generateZeliaShareImage } from '../../lib/shareImage'
import { withZeliaUtm } from '../../lib/outboundUrl.js'
import { FaXmark } from 'react-icons/fa6'
import { ToolProgress } from '../../components/ToolExperience'
import './Niveau4.css'

let jsPdfFactoryPromise = null
async function loadJsPdf() {
  if (!jsPdfFactoryPromise) {
    jsPdfFactoryPromise = import('jspdf').then((module) => module.jsPDF)
  }
  return jsPdfFactoryPromise
}

function limitWords(text, maxWords) {
  if (!text || typeof text !== 'string' || !maxWords) return text || ''
  const words = text.trim().split(/\s+/)
  if (words.length <= maxWords) return text.trim()
  return `${words.slice(0, maxWords).join(' ')}…`
}

function sanitizeAnalysisPayload(raw) {
  if (!raw || typeof raw !== 'object') return raw
  const sanitized = { ...raw }
  if (sanitized.personalityType && typeof sanitized.personalityType === 'string') {
    sanitized.personalityType = sanitized.personalityType
      .replace(/\(([IE][NS][FT][JP])\)/gi, '')
      .replace(/\b[IE][NS][FT][JP]\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  }
  const jobsArray = Array.isArray(sanitized.jobRecommendations)
    ? sanitized.jobRecommendations.slice(0, 6)
    : []
  sanitized.jobRecommendations = jobsArray

  if (sanitized.personalityAnalysis) {
    sanitized.personalityAnalysis = ensureJobMentions(sanitized.personalityAnalysis, jobsArray)
    sanitized.personalityAnalysis = limitWords(sanitized.personalityAnalysis, 300)
  }
  return sanitized
}

function splitIntoParagraphs(text) {
  if (!text || typeof text !== 'string') return []
  const trimmed = text.trim()
  if (!trimmed) return []
  let blocks = trimmed.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)
  if (blocks.length > 1) return blocks
  const sentences = trimmed.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean)
  if (sentences.length <= 2) return [trimmed]
  const grouped = []
  for (let i = 0; i < sentences.length; i += 2) {
    grouped.push(sentences.slice(i, i + 2).join(' '))
  }
  return grouped
}

function formatJobList(titles) {
  const items = (titles || []).map((title) => title.trim()).filter(Boolean)
  if (!items.length) return ''
  if (items.length === 1) return items[0]
  if (items.length === 2) return `${items[0]} et ${items[1]}`
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`
}

function ensureJobMentions(text, jobs) {
  if (!text || typeof text !== 'string' || !Array.isArray(jobs) || !jobs.length) return text || ''
  const titles = jobs
    .map((job) => (typeof job === 'string' ? job : job?.title || ''))
    .map((title) => title.trim())
    .filter(Boolean)
  if (!titles.length) return text

  const lower = text.toLowerCase()
  const missing = titles.filter((title) => !lower.includes(title.toLowerCase()))
  if (!missing.length) return text

  const additionList = formatJobList(missing.slice(0, 3))
  if (!additionList) return text

  return `${text.trim()}\n\nCes points se retrouvent dans des métiers comme ${additionList}.`
}

export default function Niveau4() {
  const navigate = useNavigate()
  const [avatarUrl, setAvatarUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [phase, setPhase] = useState('quiz') // 'quiz' -> 'generating' -> 'results'
  const [qIdx, setQIdx] = useState(0)
  const [questions, setQuestions] = useState([])
  const [answers, setAnswers] = useState({})
  const [analysis, setAnalysis] = useState(null)
  const [userId, setUserId] = useState('')
  const [busy, setBusy] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const [shareOpen, setShareOpen] = useState(false)
  const [shareImgUrl, setShareImgUrl] = useState('')
  const [sharing, setSharing] = useState(false)
  const [shareUploading, setShareUploading] = useState(false)
  const [generatingPdf, setGeneratingPdf] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [generatingReport, setGeneratingReport] = useState(false)

  const renderParagraphs = (text, emptyLabel = '—') => {
    const paragraphs = splitIntoParagraphs(text)
    if (!paragraphs.length) {
      return [<p key="empty" className="n4-paragraph">{emptyLabel}</p>]
    }
    return paragraphs.map((paragraph, index) => (
      <p key={index} className="n4-paragraph">{paragraph}</p>
    ))
  }

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) { navigate('/login'); return }
        setUserId(user.id)
        const pRes = await usersAPI.getProfile().catch(() => null)
        if (!mounted) return
        const prof = pRes?.data?.profile || null
        setAvatarUrl(buildAvatarFromProfile(prof, user.id))
        // Load Zélia personality questions (internally typed as "mbti")
        const qRes = await apiClient.get('/questionnaire/questions', { params: { type: 'mbti', _: Date.now() } })
        const list = Array.isArray(qRes?.data) ? qRes.data : []
        setQuestions(list)
      } catch (e) {
        console.error('Niv4 init error', e)
        if (!mounted) return
        setError('Erreur de chargement')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [navigate])

  const choices = useMemo(() => ['Oui', 'Un peu', 'Je ne sais pas', 'Pas trop', 'Non'], [])
  const currentQ = questions[qIdx]
  const displayText = useMemo(() => {
    const raw = (currentQ && (currentQ.content ?? currentQ.contenu))
    if (typeof raw !== 'string') return raw
    if (raw.startsWith('(')) {
      const i1 = raw.indexOf('"'); const i2 = raw.indexOf('"', i1 + 1)
      if (i1 !== -1 && i2 !== -1) return raw.slice(i1 + 1, i2)
    }
    return raw
  }, [currentQ])

  const total = useMemo(() => {
    const qLen = questions.length || 0
    return (qLen >= 38 && qLen <= 40) ? 40 : Math.max(qLen, 1)
  }, [questions.length])

  function choose(ans) {
    const qid = currentQ?.id
    if (!qid) return
    const newAnswers = { ...answers, [qid]: ans }
    setAnswers(newAnswers)
    const next = qIdx + 1
    if (next < questions.length) {
      setQIdx(next)
    } else {
      // Last question answered: submit automatically, no manual "Terminer" click needed.
      submitZeliaProfile(newAnswers)
    }
  }

  async function submitZeliaProfile(answersOverride) {
    const answersToSubmit = answersOverride || answers
    setBusy(true)
    setSubmitError('')
    setPhase('generating')
    try {
      const payload = { answers: Object.entries(answersToSubmit).map(([qid, ans]) => ({ question_id: Number(qid), answer: ans })), questionnaireType: 'mbti' }
      await apiClient.post('/questionnaire/submit?type=mbti', payload)
      const resp = await apiClient.post('/analysis/generate-analysis-by-type', { questionnaireType: 'mbti' })
      const data = resp?.data?.analysis
      if (!data) {
        throw new Error('Empty analysis payload from server')
      }
      const normalized = sanitizeAnalysisPayload(data)
      setAnalysis(normalized)
      setShareImgUrl(normalized.shareImageUrl || '')
      setPhase('results')
      // Persist a marker so the dashboard progress checklist can detect
      // that the personality test has been completed.
      usersAPI.saveExtraInfo([
        {
          question_id: 'niveau4_personality_completed',
          question_text: 'Test de personnalité approfondi complété',
          answer_text: normalized.personalityType || 'Oui'
        }
      ]).catch((err) => console.warn('Persist niveau4 completion failed (non-blocking):', err))
    } catch (e) {
      console.error('Zelia submit/analyze error', e)
      setSubmitError("Impossible de générer ton analyse pour le moment. Réessaie.")
      setPhase('quiz')
    } finally {
      setBusy(false)
    }
  }

  async function finishLevel() {
    if (finishing) return
    setFinishing(true)
    try {
      await levelUp({ minLevel: 4, xpReward: XP_PER_LEVEL })
    } catch (e) {
      console.warn('Progression update failed (non-blocking):', e)
    } finally {
      navigate('/app')
    }
  }

  async function generatePdfFromImage(dataUrl) {
    try {
      setGeneratingPdf(true)
      const JsPDF = await loadJsPdf()
      const pdf = new JsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
      const pageWidth = pdf.internal.pageSize.getWidth()
      const pageHeight = pdf.internal.pageSize.getHeight()

      const img = new Image()
      const blob = await (await fetch(dataUrl)).blob()
      const imgUrl = URL.createObjectURL(blob)
      await new Promise((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = imgUrl })
      const imgW = img.width, imgH = img.height
      const imgRatio = imgW / imgH
      const pageRatio = pageWidth / pageHeight
      let drawW, drawH
      if (imgRatio > pageRatio) {
        drawW = pageWidth
        drawH = drawW / imgRatio
      } else {
        drawH = pageHeight
        drawW = drawH * imgRatio
      }
      const x = (pageWidth - drawW) / 2
      const y = (pageHeight - drawH) / 2
      pdf.addImage(dataUrl, 'PNG', x, y, drawW, drawH, undefined, 'FAST')
      pdf.save('zelia-profil-zelia.pdf')
      URL.revokeObjectURL(imgUrl)
    } catch (e) {
      console.error('PDF generation failed', e)
    } finally {
      setGeneratingPdf(false)
    }
  }

  async function onPreview() {
    if (!analysis) return
    setPreviewing(true)
    try {
      const url = await ensureShareImage()
      if (url) {
        setShareImgUrl(url)
        setShareOpen(true)
      }
    } finally {
      setPreviewing(false)
    }
  }

  async function onShare() {
    if (!analysis) return
    setSharing(true)
    try {
      const url = await ensureShareImage()
      if (!url) throw new Error('no image')

      const response = await fetch(url)
      const blob = await response.blob()
      const file = new File([blob], 'zelia-profil.png', { type: 'image/png' })
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: analysis?.personalityType || 'Profil Zélia',
          text: `Mon profil personnalité Zélia — ${analysis?.personalityType || ''}`.trim(),
          files: [file]
        })
        return
      }

      setShareImgUrl(url)
      setShareOpen(true)
    } catch (error) {
      console.warn('Native share failed, falling back to modal', error)
      const fallbackUrl = await ensureShareImage()
      if (fallbackUrl) setShareImgUrl(fallbackUrl)
      setShareOpen(true)
    } finally {
      setSharing(false)
    }
  }

  async function generatePdfReport() {
    if (!analysis) return
    try {
      setGeneratingReport(true)
      const JsPDF = await loadJsPdf()
      const doc = new JsPDF({ orientation: 'p', unit: 'mm', format: 'a4' })
      const margin = 15
      const pageWidth = doc.internal.pageSize.getWidth()
      const usable = pageWidth - margin * 2
      let y = margin

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(18)
      const title = analysis?.personalityType ? `Profil Zélia — ${analysis.personalityType}` : 'Profil Zélia'
      doc.text(title, margin, y)
      y += 8
      doc.setDrawColor(0)
      doc.setLineWidth(0.5)
      doc.line(margin, y, pageWidth - margin, y)
      y += 6

      if (analysis?.personalityAnalysis) {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(14)
        doc.text('Analyse de personnalité', margin, y)
        y += 6
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(11)
        const lines = doc.splitTextToSize(analysis.personalityAnalysis, usable)
        for (const line of lines) {
          if (y > 280) { doc.addPage(); y = margin }
          doc.text(line, margin, y)
          y += 6
        }
        y += 2
      }

      if (Array.isArray(analysis?.jobRecommendations) && analysis.jobRecommendations.length) {
        if (y > 270) { doc.addPage(); y = margin }
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(14)
        doc.text("Recommandations d'emploi", margin, y)
        y += 6
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(11)
        const jobs = analysis.jobRecommendations
        for (let i = 0; i < jobs.length; i++) {
          const j = jobs[i]
          const jobTitle = typeof j === 'string' ? j : (j?.title || '')
          if (!jobTitle) continue
          if (y > 275) { doc.addPage(); y = margin }
          doc.setFont('helvetica', 'bold')
          doc.text(`• ${jobTitle}`, margin, y)
          y += 6
          doc.setFont('helvetica', 'normal')
          if (Array.isArray(j?.skills) && j.skills.length) {
            const line = `Compétences clés: ${j.skills.join(', ')}`
            const lines = doc.splitTextToSize(line, usable)
            for (const ln of lines) {
              if (y > 280) { doc.addPage(); y = margin }
              doc.text(ln, margin + 4, y)
              y += 6
            }
          }
          y += 2
        }
      }

      doc.setFont('helvetica', 'italic')
      doc.setFontSize(9)
      const footer = 'Généré par Zélia — Test de personnalité'
      const pageCount = doc.getNumberOfPages()
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i)
        const w = doc.getTextWidth(footer)
        doc.text(footer, (pageWidth - w) / 2, 295)
      }

      doc.save('zelia-resultats-personnalite.pdf')
    } catch (e) {
      console.error('PDF report generation failed', e)
    } finally {
      setGeneratingReport(false)
    }
  }

  const refreshAnalysisSnapshot = useCallback(async () => {
    if (!analysis) return null
    try {
      const resp = await analysisAPI.getMyResults()
      const results = resp?.data?.results || null
      if (!results) return analysis

      const merged = {
        ...analysis,
        personalityType: analysis?.personalityType || results.personalityType || null,
        personalityAnalysis: analysis?.personalityAnalysis || results.personalityAnalysis || null,
        jobRecommendations: (Array.isArray(analysis?.jobRecommendations) && analysis.jobRecommendations.length
          ? analysis.jobRecommendations
          : results.jobRecommendations || []),
        shareImageUrl: results.shareImageUrl || analysis?.shareImageUrl || null
      }

      const sanitized = sanitizeAnalysisPayload(merged)
      setAnalysis(prev => (prev ? { ...prev, ...sanitized } : sanitized))
      return sanitized
    } catch (error) {
      console.warn('Failed to refresh analysis snapshot', error)
      return analysis
    }
  }, [analysis])

  const ensureShareImage = useCallback(async (force = false) => {
    if (!analysis) return ''

    if (analysis.shareImageUrl && !force) {
      setShareImgUrl(analysis.shareImageUrl)
      return analysis.shareImageUrl
    }

    if (shareUploading) return shareImgUrl || ''

    const snapshot = await refreshAnalysisSnapshot() || analysis
    if (!snapshot) return ''

    setShareUploading(true)
    try {
      const dataUrl = await generateZeliaShareImage({ analysis: snapshot, avatarUrl })
      if (!dataUrl) return ''
      setShareImgUrl(dataUrl)

      let remoteUrl = ''
      try {
        const response = await analysisAPI.saveShareImage({
          dataUrl,
          questionnaireType: 'mbti',
          metadata: { source: 'niveau4', userId }
        })
        remoteUrl = response?.data?.url || ''
      } catch (uploadError) {
        console.warn('Failed to upload share image to Cloudinary, using local copy instead', uploadError)
      }

      if (remoteUrl) {
        setAnalysis(prev => (prev ? { ...prev, shareImageUrl: remoteUrl } : prev))
        setShareImgUrl(remoteUrl)
        return remoteUrl
      }

      return dataUrl
    } catch (generationError) {
      console.error('Share image generation failed', generationError)
      return ''
    } finally {
      setShareUploading(false)
    }
  }, [analysis, avatarUrl, refreshAnalysisSnapshot, shareImgUrl, shareUploading, userId])

  useEffect(() => {
    if (phase !== 'results' || !analysis) return
    if (analysis.shareImageUrl) {
      setShareImgUrl(analysis.shareImageUrl)
      return
    }
    ensureShareImage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, phase])

  if (loading) {
    return (
      <div className="n4-page">
        <div className="tool-panel n4-card n4-state">
          <div className="n4-spinner" />
          <p>Chargement…</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="n4-page">
        <div className="tool-panel n4-card n4-state">
          <i className="ph ph-warning-circle" aria-hidden="true" />
          <p>{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="n4-page">
      {phase === 'quiz' && currentQ && (
        <div className="tool-panel n4-card">
          <ToolProgress current={Math.min(total, qIdx + 1)} total={total} />
          {submitError && (
            <div className="n4-inline-error">
              <p>{submitError}</p>
              <button
                type="button"
                className="n4-btn-primary"
                onClick={() => submitZeliaProfile(answers)}
                disabled={busy}
              >
                {busy ? 'Analyse…' : 'Réessayer'}
              </button>
            </div>
          )}
          <h2 className="tool-question">{displayText}</h2>
          <div className="tool-choices" role="group" aria-label="Ta réponse">
            {choices.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => choose(opt)}
                className={`tool-choice${answers[currentQ?.id] === opt ? ' is-selected' : ''}`}
                aria-pressed={answers[currentQ?.id] === opt}
                disabled={busy}
              >
                {opt}
              </button>
            ))}
          </div>
          <div className="n4-nav">
            <button
              type="button"
              className="n4-btn-outline"
              onClick={() => setQIdx((i) => Math.max(0, i - 1))}
              disabled={qIdx === 0 || busy}
            >
              Précédent
            </button>
          </div>
        </div>
      )}

      {phase === 'generating' && (
        <div className="tool-panel n4-card n4-state">
          <div className="n4-dots" aria-hidden="true"><span /><span /><span /></div>
          <p>On analyse tes réponses, ça peut prendre jusqu'à une minute…</p>
        </div>
      )}

      {phase === 'results' && (
        <>
          <div className="tool-panel n4-card">
            <h2>Analyse de personnalité</h2>
            <div className="n4-paragraphs">{renderParagraphs(analysis?.personalityAnalysis)}</div>
          </div>

          {analysis?.skillsAssessment && (
            <div className="tool-panel n4-card">
              <h2>Tes qualités</h2>
              <div className="n4-paragraphs">{renderParagraphs(analysis.skillsAssessment)}</div>
            </div>
          )}

          {Array.isArray(analysis?.jobRecommendations) && analysis.jobRecommendations.length > 0 && (
            <div className="tool-panel n4-card">
              <h2>Recommandations d'emploi</h2>
              <div className="n4-jobs-grid">
                {analysis.jobRecommendations.map((job, i) => (
                  <div key={i} className="n4-job-card">
                    <h3>{job.title}</h3>
                    {!!(job.skills?.length) && (
                      <ul>{job.skills.map((s, j) => <li key={j}>{s}</li>)}</ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="tool-panel n4-card n4-actions">
            <button type="button" className="n4-btn-outline" onClick={onPreview} disabled={previewing}>
              <i className="ph ph-eye" aria-hidden="true" />
              {previewing ? 'Préparation…' : 'Aperçu'}
            </button>
            <button type="button" className="n4-btn-outline" onClick={generatePdfReport} disabled={generatingReport}>
              <i className="ph ph-file-pdf" aria-hidden="true" />
              {generatingReport ? 'Création du PDF…' : 'PDF'}
            </button>
            <button type="button" className="n4-btn-outline" onClick={onShare} disabled={sharing}>
              <i className="ph ph-share-network" aria-hidden="true" />
              {sharing ? 'Préparation…' : 'Partager'}
            </button>
            <button type="button" className="n4-btn-primary" onClick={finishLevel} disabled={finishing}>
              {finishing ? 'Validation…' : 'Terminer'}
            </button>
          </div>
        </>
      )}

      {shareOpen && (
        <div className="n4-modal-overlay" onClick={() => setShareOpen(false)}>
          <div className="n4-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="n4-modal-close" onClick={() => setShareOpen(false)} aria-label="Fermer">
              <FaXmark />
            </button>
            <h3>Aperçu à partager</h3>
            {shareImgUrl ? (
              <img src={shareImgUrl} alt="Visuel à partager" className="n4-modal-image" />
            ) : (
              <div className="n4-state"><p>Génération de l'image…</p></div>
            )}
            <div className="n4-modal-actions">
              {shareImgUrl && (
                <button type="button" className="n4-btn-outline" onClick={() => generatePdfFromImage(shareImgUrl)} disabled={generatingPdf}>
                  {generatingPdf ? 'Création…' : 'Télécharger PDF'}
                </button>
              )}
              {shareImgUrl && (
                <a href={withZeliaUtm(shareImgUrl)} download="zelia-profil.png" className="n4-btn-outline">Enregistrer l'image</a>
              )}
              <button type="button" className="n4-btn-primary" onClick={() => setShareOpen(false)}>Fermer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
