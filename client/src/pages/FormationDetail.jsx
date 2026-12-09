import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ecolesAPI } from '../lib/api'
import { FaLocationDot, FaGraduationCap, FaArrowLeft } from 'react-icons/fa6'
import { PiGraduationCapBold } from 'react-icons/pi'
import { externalFormationHref } from '../lib/formationExplorer'
import { withZeliaUtm } from '../lib/outboundUrl.js'
import { trackSiteEvent } from '../lib/analytics.js'
import FormationInfoForm from '../components/FormationInfoForm.jsx'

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
      <div className="p-6 text-center">
        <div className="inline-block w-6 h-6 border-2 border-black border-t-transparent rounded-full animate-spin" />
        <p className="mt-2 text-gray-500">Chargement...</p>
      </div>
    )
  }

  if (error || !formation) {
    return (
      <div className="p-6">
        <div className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-xl mb-4">
          {error || 'Formation introuvable.'}
        </div>
        <button
          onClick={() => navigate('/app/ecoles-partenaires')}
          className="inline-flex items-center gap-2 text-sm text-gray-600 hover:text-black"
        >
          <FaArrowLeft className="w-3.5 h-3.5" /> Retour aux formations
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
    <div className="formation-detail p-2 md:p-6">
      {matchError && <div role="alert" className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-xl mb-4">
        <p>{matchError}</p>
        <button className="underline" onClick={() => setRetry((value) => value + 1)}>Réessayer</button>
      </div>}
      <div className="mb-6">
        <button
          onClick={() => navigate(-1)}
          className="zelia-button zelia-button--secondary mb-4"
        >
          <FaArrowLeft className="w-3.5 h-3.5" />
          Retour
        </button>

        <div className="flex items-start gap-3">
          <div className="w-14 h-14 shrink-0 bg-gray-100 rounded-xl flex items-center justify-center">
            <PiGraduationCapBold className="w-8 h-8 text-gray-700" />
          </div>
          <div className="min-w-0">
            <p className="text-gray-500 text-sm mb-1">{formation.school_name}</p>
            <h1 className="text-xl md:text-2xl font-semibold mb-2 leading-tight">{formation.formation_name}</h1>
            <div className="flex flex-wrap gap-2">
              {formation.diploma_level && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-white text-gray-700 border border-gray-200">
                  <FaGraduationCap className="w-3 h-3" />
                  {formation.diploma_level}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-white text-gray-700 border border-gray-200">
                <FaLocationDot className="w-3 h-3" />
                {formation.city}
              </span>
              {matchScore != null && (
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-[#c1ff72] text-black border border-black/10">
                  {matchScore} % de correspondance
                </span>
              )}
            </div>
            {matchScore != null && <p className="text-sm text-gray-600 mb-4">Correspondance avec ton bilan et tes préférences, pas une probabilité d’admission.</p>}
            {schoolHref && <a className="inline-flex underline mb-4" href={withZeliaUtm(schoolHref)} target="_blank" rel="noopener noreferrer" onClick={() => trackSiteEvent('formation_outbound_clicked', { formation_source: 'partner', action: 'school_website' })}>Explorer le site de l’établissement</a>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="lg:col-span-2 space-y-4">
          {descriptionSections.map((section) => (
            <section key={section.title} className="zelia-card">
              <h2 className="text-sm font-semibold text-gray-900 mb-2">{section.title}</h2>
              <p className="text-sm leading-relaxed text-gray-600">{section.body}</p>
            </section>
          ))}

          {prereqLine && (
            <section className="zelia-card">
              <h2 className="text-sm font-semibold text-gray-900 mb-2">Pré-requis</h2>
              <p className="text-sm leading-relaxed text-gray-600">
                {prereqLine.replace('Pré-requis:', '').trim()}
              </p>
            </section>
          )}
        </div>

        <aside className="lg:sticky lg:top-6">
          <FormationInfoForm key={id} id={id} source="partner" active={formation.is_active !== false} className="zelia-card" />
        </aside>
      </div>
    </div>
  )
}