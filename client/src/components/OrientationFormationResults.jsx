import React, { useEffect, useRef, useState } from 'react'
import { PiCheckCircleFill, PiHandPointingFill, PiHeart } from 'react-icons/pi'
import { getDiplomaFamily, getFormationTitle } from '../lib/formationDisplay.js'
import { getBestFormationResultKey, mixFormationResults } from '../lib/orientationFormationResults.js'
import { getNationalAcademicGrade } from '../lib/nationalFormationMatching.js'

export function FormationInterestHint() {
  const hintRef = useRef(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      setSeen(true)
      observer.disconnect()
    }, { threshold: 0.6 })
    observer.observe(hintRef.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="formation-like-hint" ref={hintRef}>
      <span className={`formation-like-demo${seen ? ' is-playing' : ''}`} aria-hidden="true">
        <PiHeart className="formation-demo-heart" />
        <PiHandPointingFill className="formation-demo-hand" />
      </span>
      <p>Appuie sur « Ça m’intéresse » pour valider une piste. Un deuxième appui retire ton choix.</p>
    </div>
  )
}

export function FormationInterestButton({ id, name, liked, disabled, onToggleLike }) {
  const label = liked ? 'Validé' : 'Ça m’intéresse'
  return (
    <button
      type="button"
      className={`zelia-button zelia-button--secondary formation-like${liked ? ' is-liked' : ''}`}
      aria-label={`${label} : ${name}${liked ? ' (cliquer pour retirer)' : ''}`}
      aria-pressed={liked}
      disabled={disabled}
      onClick={() => onToggleLike(id)}
    >
      <span className="formation-like-mark" aria-hidden="true">{liked ? <PiCheckCircleFill /> : <PiHeart />}</span>
      {label}
    </button>
  )
}

export default function OrientationFormationResults({ formations, partners, likedIds, onToggleLike, disabled, getTitle = (formation) => formation.title || getFormationTitle(formation.raw) }) {
  const results = mixFormationResults(formations, partners)
  const bestResultKey = getBestFormationResultKey(results)
  return <div className="formation-lead-grid">
    {results.map(({ key, source, formation, school, offers }) => {
      const partner = source === 'partner'
      const renderOffer = (offer) => {
        const raw = offer.raw || {}
        const title = partner ? offer.formation_name : getTitle(offer)
        const city = partner ? offer.city : raw.commune || raw.departement
        const level = partner ? offer.diploma_level
          : getNationalAcademicGrade(raw) === 'master' ? 'Grade master' : getDiplomaFamily(raw) || raw.tc
        const score = partner ? offer.match_score : offer.matchScore
        const id = partner ? `partner-${offer.id}` : offer.id
        const liked = likedIds.has(id)
        const name = [title, partner ? school : raw.etab_nom, city].filter(Boolean).join(', ')
        return <>
          <div className="formation-lead-head"><strong>{title}</strong>{score != null && <span className="formation-lead-score">{score}%</span>}</div>
          {!partner && raw.etab_nom && <p className="formation-lead-subtitle">{raw.etab_nom}</p>}
          <div className="formation-lead-meta">{level && <span className="formation-lead-chip">{level}</span>}{city && <span className="formation-lead-chip"><i className="ph ph-map-pin" aria-hidden="true" />{city}</span>}</div>
          <FormationInterestButton id={id} name={name} liked={liked} disabled={disabled} onToggleLike={onToggleLike} />
        </>
      }
      return <div key={key} className={`formation-lead-card${partner && formation.highlight_in_results !== false ? ' formation-lead-card-partner' : ''}`} data-source={source}>
        {partner && <span className="formation-lead-partner-label"><i className="ph ph-handshake" aria-hidden="true" />Partenaire</span>}
        {key === bestResultKey && <span className="formation-lead-best-match">Là où tu peux exceller</span>}
        {partner && school && <p className="formation-lead-subtitle"><strong>{school}</strong></p>}
        {renderOffer(formation)}
        {partner && offers.length > 1 && <details className="formation-lead-other-offers">
          <summary>{offers.length - 1} autre{offers.length > 2 ? 's' : ''} offre{offers.length > 2 ? 's' : ''} de cette école</summary>
          {offers.slice(1).map((offer) => <div className="formation-lead-offer" key={offer.id}>{renderOffer(offer)}</div>)}
        </details>}
      </div>
    })}
  </div>
}