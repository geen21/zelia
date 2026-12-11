import React from 'react'
import PersonaRevealCard from './PersonaRevealCard.jsx'
import { getPersonaBySlug } from '../lib/personas.js'

const examplePersona = getPersonaBySlug('competiteur')

export default function HomePersonaPreview() {
  return <PersonaRevealCard persona={examplePersona} example />
}
