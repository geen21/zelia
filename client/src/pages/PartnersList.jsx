import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import SEO from '../components/SEO'
import { ecolesAPI } from '../lib/api'
import './Legal.css'

export default function PartnersList() {
  const [partners, setPartners] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    ecolesAPI.directory()
      .then(({ data }) => {
        if (Array.isArray(data?.partners)) setPartners(data.partners)
        else setFailed(true)
      })
      .catch(() => setFailed(true))
  }, [])

  return (
    <main className="legal-page">
      <SEO title="Liste des partenaires - Zélia" description="Établissements partenaires actifs de Zélia." url="" noindex />
      <div className="legal-page__container">
        <div className="legal-page__reading">
          <header className="legal-page__hero">
            <p className="legal-page__eyebrow">Partenaires</p>
            <h1>Liste des partenaires</h1>
            <p className="legal-page__intro">
              Les établissements partenaires actifs de Zélia. La <Link to="/legal/conditions#confidentialite">politique de confidentialité</Link> précise
              quelles informations peuvent leur être transmises, et dans quels cas.
            </p>
          </header>

          <section className="legal-copy-card legal-partners" aria-labelledby="legal-partners-title">
            <h2 id="legal-partners-title">Partenaires actifs</h2>
            {failed ? (
              <p role="alert">La liste est momentanément indisponible. Réessaie plus tard.</p>
            ) : !partners ? (
              <p role="status">Chargement de la liste…</p>
            ) : !partners.length ? (
              <p>Aucun partenaire actif pour le moment.</p>
            ) : (
              <ul>
                {partners.map((partner) => (
                  <li key={partner.name}>
                    <strong>{partner.name}</strong>
                    {partner.cities.length > 0 && ` — ${partner.cities.join(', ')}`}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <nav className="legal-page__nav" aria-label="Documents légaux">
            <Link to="/">Retour à l'accueil</Link>
            <span className="legal-page__nav-separator" aria-hidden="true">•</span>
            <Link to="/legal/conditions">CGU, CGV &amp; Politique de confidentialité</Link>
          </nav>
        </div>
      </div>
    </main>
  )
}
