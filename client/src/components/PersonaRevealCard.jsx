import React from 'react'
import { readPersonalitySummary, splitPersonalityParagraphs } from '../lib/orientationPersonality.js'
import { getPersonaBySlug, PERSONAS } from '../lib/personas.js'
import './PersonaRevealCard.css'

export default function PersonaRevealCard({
  persona: currentPersona,
  avatarUrl,
  analysis,
  example = false,
  headingId
}) {
  const portrait = analysis?.portrait
  const persona = getPersonaBySlug(portrait?.personaSlug || analysis?.shareCardData?.orientationProfile?.personaSlug)
    || PERSONAS.find((p) => p.name === analysis?.personalityType) || currentPersona
  const summary = readPersonalitySummary(analysis?.personalitySummary)
  const name = persona?.name || analysis?.personalityType
  const traits = (example ? persona?.traits : portrait?.strengths) || []
  const domains = (example ? persona?.domaines : portrait?.explorations) || []
  const tagline = example ? persona?.tagline : portrait && summary[0]
  const avatar = portrait?.avatarUrl || avatarUrl || analysis?.avatarUrlBase
  const lines = summary.length === 3 ? (tagline && persona ? summary.slice(1) : summary) : [
    !persona ? splitPersonalityParagraphs(analysis?.personalityAnalysis)[0] : null,
    splitPersonalityParagraphs(analysis?.skillsAssessment)[0],
    Array.isArray(analysis?.jobRecommendations) && analysis.jobRecommendations.length ? 'Tu peux retrouver tes pistes dans la partie métiers.' : null
  ].filter(Boolean)
  if (!persona && !name && !lines.length) return null

  return (
    <div className="zelia-card bilan-card persona-profile-summary">
      <h2 className="bilan-section-title" id={headingId}>Ton profil zélia</h2>
      {persona ? (
        <div className="persona-card-poster" style={persona.avatar?.bg ? { '--persona-poster-bg': persona.avatar.bg } : undefined}>
          <div className="persona-profile-top">
            {avatar && <img className="persona-profile-avatar" src={avatar} alt="" width="80" height="80" />}
            <div>
              <h3 className="persona-profile-name">{name}</h3>
              {tagline && <p className="persona-tagline">{tagline}</p>}
            </div>
          </div>
          {traits.length > 0 && (
            <div className="persona-poster-section">
              <h4>Tes points forts</h4>
              <ul className="persona-traits">
                {traits.map((trait, index) => <li key={trait} className={`persona-trait tone-${index % 3}`}>{trait}</li>)}
              </ul>
            </div>
          )}
          {domains.length > 0 && (
            <div className="persona-poster-section">
              <h4>À explorer</h4>
              <ul className="persona-domain-list">
                {domains.map((domain) => <li key={domain}>{domain}</li>)}
              </ul>
            </div>
          )}
        </div>
      ) : name && <p className="persona-profile-name">{name}</p>}
      {lines.length > 0 && (
        <div className="persona-profile-overview">
          {persona && <h3>En bref</h3>}
          <ul className="persona-profile-lines">
            {lines.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}
