import React from 'react'
import { PiNotePencil } from 'react-icons/pi'
import { readPersonalitySections, splitPersonalityParagraphs } from '../lib/orientationPersonality.js'
import './OrientationPersonalityAnalysis.css'

export default function OrientationPersonalityAnalysis({ analysis, skills, id, headingId, showIcon = false }) {
  const structuredSections = readPersonalitySections(analysis)
  const sections = structuredSections.length ? structuredSections : [{
    title: 'Ce que ton profil raconte', paragraphs: splitPersonalityParagraphs(analysis)
  }]
  const strengths = splitPersonalityParagraphs(skills)
  if (!strengths.length && !sections.some(({ paragraphs }) => paragraphs.length)) return null

  return (
    <section className="zelia-card bilan-card orientation-personality" id={id} tabIndex={id ? -1 : undefined} aria-labelledby={headingId}>
      <div className="bilan-card-heading">
        <h2 className="bilan-section-title" id={headingId}>Ton analyse de personnalité</h2>
        {showIcon && <PiNotePencil className="bilan-section-icon" aria-hidden="true" />}
      </div>
      {sections.some(({ paragraphs }) => paragraphs.length) && (
        <div className="orientation-personality-sections">
          {sections.filter(({ paragraphs }) => paragraphs.length).map(({ title, paragraphs }) => (
            <div className="orientation-personality-section" key={title}>
              <h3>{title}</h3>
              {paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            </div>
          ))}
        </div>
      )}
      {strengths.length > 0 && (
        <div className="orientation-personality-strengths">
          <h3>Tes points d’appui</h3>
          {strengths.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </div>
      )}
    </section>
  )
}
