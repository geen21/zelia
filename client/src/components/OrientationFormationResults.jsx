import React, { useEffect, useRef, useState } from 'react'
import { PiCheckCircleFill, PiHandPointingFill, PiHandshake, PiHeart } from 'react-icons/pi'
import { getDiplomaFamily, getFormationTitle } from '../lib/formationDisplay.js'
import { getBestFormationResultKey } from '../lib/orientationFormationResults.js'
import { getNationalAcademicGrade } from '../lib/nationalFormationMatching.js'

export function FormationInterestHint() {
  const hintRef = useRef(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      setSeen(true)
      observer.disconnect()
    }, { threshold: 0.75 })
    observer.observe(hintRef.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div className={`formation-like-hint${seen ? ' is-playing' : ''}`} ref={hintRef}>
      <div className="formation-tutorial-copy">
        <p><strong>Une formation te plaît ?</strong></p>
        <p>Si les formations te conviennent, tu pourras les ranger dans ton profil. Attention ⚠️ : cette sélection ne sera proposée qu’une fois, alors sauvegarde-les bien en cliquant sur "ça m'intéresse".</p>
      </div>
      <span className="formation-like-demo" aria-hidden="true">
        <span className="formation-demo-pill formation-demo-pill--interest"><InterestMark /> Ça m’intéresse</span>
        <span className="formation-demo-pill formation-demo-pill--validated"><InterestMark liked /> Validé</span>
        <span className="formation-demo-ripple" />
        <PiHandPointingFill className="formation-demo-hand" />
      </span>
    </div>
  )
}

function InterestMark({ liked }) {
  return <span className="formation-like-mark" aria-hidden="true">{liked ? <PiCheckCircleFill /> : <PiHeart />}</span>
}

function FormationInterestButton({ id, name, liked, disabled, onToggleLike }) {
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
      <InterestMark liked={liked} />
      {label}
    </button>
  )
}

export default function OrientationFormationResults({ suggestions, retained, likedIds, onToggleLike, disabled, getTitle = (formation) => formation.title || getFormationTitle(formation.raw) }) {
  const results = retained
    ? retained.map((candidate) => {
      const partner = candidate.sourceTable === 'ecoles_partenaires'
      return {
        key: candidate.id,
        source: partner ? 'partner' : 'national',
        formation: partner ? candidate.raw : candidate,
        school: partner ? candidate.raw.school_name : undefined
      }
    })
    : suggestions
  const bestResultKey = retained ? null : getBestFormationResultKey(results)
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
        const reason = partner ? offer.match_reason : offer.matchReason
        const id = partner ? `partner-${offer.id}` : offer.id
        const liked = likedIds.has(id)
        const name = [title, partner ? school : raw.etab_nom, city].filter(Boolean).join(', ')
        return <>
          <div className="formation-lead-head"><strong>{title}</strong>{score != null && <span className="formation-lead-score">{score}%</span>}</div>
          {partner && school && <p className="formation-lead-subtitle"><strong>{school}</strong></p>}
          {!partner && raw.etab_nom && <p className="formation-lead-subtitle">{raw.etab_nom}</p>}
          {reason && <p className="formation-lead-subtitle">En lien avec : {reason}</p>}
          <div className="formation-lead-meta">{level && <span className="formation-lead-chip">{level}</span>}{city && <span className="formation-lead-chip"><i className="ph ph-map-pin" aria-hidden="true" />{city}</span>}</div>
          <FormationInterestButton id={id} name={name} liked={liked} disabled={disabled} onToggleLike={onToggleLike} />
        </>
      }
      return <div key={key} className={`formation-lead-card${partner && formation.highlight_in_results !== false ? ' formation-lead-card-partner' : ''}`} data-source={source}>
        {(partner || key === bestResultKey) && <div className="formation-lead-badges">
          {partner && <span className="formation-lead-partner-label"><PiHandshake aria-hidden="true" size={16} />Partenaire</span>}
          {key === bestResultKey && <span className="formation-lead-best-match">Là où tu peux exceller</span>}
        </div>}
        {renderOffer(formation)}
        {partner && offers?.length > 1 && <details className="formation-lead-other-offers">
          <summary>{offers.length - 1} autre{offers.length > 2 ? 's' : ''} offre{offers.length > 2 ? 's' : ''} de cette école</summary>
          {offers.slice(1).map((offer) => <div className="formation-lead-offer" key={offer.id}>{renderOffer(offer)}</div>)}
        </details>}
      </div>
    })}
  </div>
}