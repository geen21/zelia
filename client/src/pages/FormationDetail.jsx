import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ecolesAPI } from '../lib/api'
import { FaLocationDot, FaGraduationCap, FaArrowLeft } from 'react-icons/fa6'
import { PiGraduationCapBold } from 'react-icons/pi'
import { externalFormationHref } from '../lib/formationExplorer'
import { withZeliaUtm } from '../lib/outboundUrl.js'
import { trackSiteEvent } from '../lib/analytics.js'
import FormationInfoForm from '../components/FormationInfoForm.jsx'
import './FormationDetail.css'

const DESCRIPTION_MARKERS = [
  'Objectif',
  'Compétences développées',
  'Débouchés',
  'Poursuite possible',
  'Poursuites possibles',
  'Options filière',
  'Options transverses',
  'Certification',
  'Formation accessible',
  'Formation certifiante accessible'
]

function splitDescriptionIntoSections(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []

  const escaped = DESCRIPTION_MARKERS
    .sort((a, b) => b.length - a.length)
    .map((marker) => marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  const markerRegex = new RegExp(`\\b(${escaped})\\s*:`, 'gi')
  const matches = [...clean.matchAll(markerRegex)]

  if (matches.length === 0) return [{ title: 'La formation', body: clean }]

  const sections = []
  const intro = clean.slice(0, matches[0].index).trim()
  if (intro) sections.push({ title: 'La formation', body: intro })

  matches.forEach((match, index) => {
    const start = match.index + match[0].length
    const end = matches[index + 1]?.index ?? clean.length
    const body = clean.slice(start, end).trim()
    if (body) sections.push({ title: match[1], body })
  })

  return sections
}

export default function FormationDetail() {
  const { id } = useParams()
  const navigate = useNavigate()

  const [formation, setFormation] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [matchScore, setMatchScore] = useState(null)
  const [matchError, setMatchError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let mounted = true
    setLoading(true)
    setError('')
    ;(async () => {
      try {
        const formRes = await ecolesAPI.formation(id)
        if (!mounted) return
        setFormation(formRes?.data?.formation || null)
        if (formRes?.data?.formation) trackSiteEvent('formation_detail_viewed', { formation_source: 'partner' })
      } catch (e) {
        console.error('FormationDetail load error', e)
        if (mounted) setError('Formation introuvable.')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [id, retry])

  useEffect(() => {
    let active = true
    setMatchScore(null)
    setMatchError('')
    ecolesAPI.matched().then(({ data }) => {
      const score = data.matched?.find((entry) => String(entry.id) === String(id))?.match_score
      if (active && typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100) setMatchScore(score)
    }, (loadError) => {
      console.error('Formation match load failed', loadError)
      if (active) setMatchError('Impossible de charger ton pourcentage de correspondance.')
    })
    return () => { active = false }
  }, [id, retry])

  if (loading) {
    return (
      <div className="formation-detail-state" role="status">
        <span className="formation-detail-spinner" />
        <p>Chargement...</p>
      </div>
    )
  }

  if (error || !formation) {
    return (
      <div className="formation-detail-state">
        <div className="formation-detail-alert" role="alert">
          {error || 'Formation introuvable.'}
        </div>
        <button
          onClick={() => navigate('/app/ecoles-partenaires')}
          className="zelia-button zelia-button--secondary"
        >
          <FaArrowLeft /> Retour aux formations
        </button>
      </div>
    )
  }

  const raw = formation.description || ''
  const prereqIdx = raw.indexOf('Pré-requis:')
  const mainDesc = prereqIdx > 0 ? raw.slice(0, prereqIdx).trim() : (raw.startsWith('Pré-requis:') ? '' : raw.trim())
  const prereqLine = prereqIdx >= 0 ? raw.slice(prereqIdx).trim() : null
  const descriptionSections = splitDescriptionIntoSections(mainDesc)
  const schoolHref = externalFormationHref(formation.link)

  return (
    <div className="formation-detail ui-enter">
      {matchError && <div role="alert" className="formation-detail-alert">
        <p>{matchError}</p>
        <button type="button" onClick={() => setRetry((value) => value + 1)}>Réessayer</button>
      </div>}
      <header className="formation-detail-hero">
        <button
          onClick={() => navigate(-1)}
          className="zelia-button zelia-button--secondary formation-detail-back"
        >
          <FaArrowLeft />
          Retour
        </button>

        <div className="formation-detail-title-row">
          <span className="formation-detail-icon">
            <PiGraduationCapBold />
          </span>
          <div className="formation-detail-title-copy">
            <p className="formation-detail-school">{formation.school_name}</p>
            <h1>{formation.formation_name}</h1>
            <div className="formation-detail-badges">
              {formation.diploma_level && (
                <span>
                  <FaGraduationCap />
                  {formation.diploma_level}
                </span>
              )}
              <span>
                <FaLocationDot />
                {formation.city}
              </span>
              {matchScore != null && (
                <span className="formation-detail-score">
                  {matchScore} % de correspondance
                </span>
              )}
            </div>
            {matchScore != null && <p className="formation-detail-match-note">Correspondance avec ton bilan et tes préférences, pas une probabilité d’admission.</p>}
            {schoolHref && <a className="formation-detail-school-link" href={withZeliaUtm(schoolHref)} target="_blank" rel="noopener noreferrer" onClick={() => trackSiteEvent('formation_outbound_clicked', { formation_source: 'partner', action: 'school_website' })}>Explorer le site de l’établissement</a>}
          </div>
        </div>
      </header>

      <div className="formation-detail-grid">
        <div className="formation-detail-copy">
          {descriptionSections.map((section) => (
            <section key={section.title} className="zelia-card formation-detail-section">
              <h2>{section.title}</h2>
              <p>{section.body}</p>
            </section>
          ))}

          {prereqLine && (
            <section className="zelia-card formation-detail-section">
              <h2>Pré-requis</h2>
              <p>
                {prereqLine.replace('Pré-requis:', '').trim()}
              </p>
            </section>
          )}
        </div>

        <aside className="formation-detail-aside">
          <FormationInfoForm key={id} id={id} source="partner" active={formation.is_active !== false} className="zelia-card formation-detail-contact" />
        </aside>
      </div>
    </div>
  )
}