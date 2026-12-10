import React from 'react'
import { Link } from 'react-router-dom'
import SEO from '../components/SEO.jsx'
import { Button, State } from '../ui/Primitives.jsx'

export default function NotFound() {
  return (
    <main className="ui-container ui-section">
      <SEO
        title="Page introuvable - Zélia"
        description="Cette page n'existe pas ou a été déplacée."
        url=""
        noindex
      />
      <State
        title="Page introuvable"
        description="L’adresse demandée n’existe pas ou a été déplacée."
        actions={<Button as={Link} to="/" variant="lime">Retour à l’accueil</Button>}
      />
    </main>
  )
}
