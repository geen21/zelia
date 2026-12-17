import React from 'react'
import { Link } from 'react-router-dom'
import SEO from '../components/SEO'
import './Legal.css'

export default function MentionsLegales() {
  return (
    <main className="legal-page">
      <SEO
        title="Mentions légales - Zélia"
        description="Mentions légales de la plateforme d'orientation scolaire et professionnelle Zélia : éditeur, hébergeur, contact et propriété intellectuelle."
        url="https://zelia.io/legal/mentions-legales"
      />
      <div className="legal-page__container">
        <div className="legal-page__reading">
          <header className="legal-page__hero">
            <p className="legal-page__eyebrow">Mentions légales</p>
            <h1>Zélia</h1>
            <p className="legal-page__updated">Dernière mise à jour : 17 décembre 2026</p>
          </header>

          <div className="legal-page__sections">
            <Section
              title="Éditeur du site"
              items={[
                "Le site Zélia est édité par Nicolas WIEGELE, micro-entrepreneur immatriculé au RCS de Strasbourg sous le numéro 848 996 344.",
                "Adresse : Strasbourg, France",
                "Email : nicolas.wiegele@zelia.io",
                "Directeur de la publication : Nicolas Wiegele",
                "Informations légales disponibles sur Pappers."
              ]}
            />

            <Section
              title="Hébergeur"
              items={[
                "Le site est hébergé par NameCheap Inc., société de droit américain.",
                "Les données sont stockées sur des serveurs situés dans l'Union européenne via la plateforme Supabase, conforme au RGPD.",
                "Pour toute demande relative à l'hébergement : legal@namecheap.com"
              ]}
            />

            <Section
              title="Contact"
              items={[
                "Support et questions générales : nicolas.wiegele@zelia.io",
                "Assistance pédagogique et signalements : via le chat intégré à la plateforme",
                "Réclamations officielles : merci de préciser l'objet de la demande et les éléments probants."
              ]}
            />

            <section className="legal-copy-card">
              <h2>Protection des données personnelles</h2>
              <p>Nicolas Wiegele est le responsable du traitement pour Zélia. Pour exercer vos droits ou poser une question, écrivez à <a href="mailto:nicolas.wiegele@zelia.io">nicolas.wiegele@zelia.io</a>.</p>
              <p>Le partage du dossier avec les écoles recommandées est facultatif, y compris à l’inscription. Il s’active et se désactive depuis <strong>Profil → Mes autorisations</strong>. La <Link to="/legal/conditions#confidentialite">politique de confidentialité</Link> précise les données, les destinataires, les modalités de retrait et le droit de réclamation auprès de la CNIL.</p>
            </section>

            <Section
              title="Propriété intellectuelle"
              items={[
                "L'ensemble du contenu du site Zélia (textes, images, vidéos, logos, marques, charte graphique, code source) est protégé par le droit d'auteur et les droits de propriété intellectuelle.",
                "Toute reproduction, représentation, diffusion ou exploitation, totale ou partielle, est interdite sans autorisation écrite préalable de Zélia.",
                "Les marques citées restent la propriété de leurs détenteurs respectifs."
              ]}
            />

            <Section
              title="Responsabilité"
              items={[
                "Zélia met en œuvre tous les moyens nécessaires pour assurer une information fiable et une disponibilité optimale de la plateforme.",
                "Les interruptions programmées pour maintenance ou les incidents techniques non imputables à Zélia peuvent entraîner une indisponibilité temporaire du service.",
                "Zélia ne saurait être tenue responsable des dommages directs ou indirects résultant de l'utilisation de la plateforme, y compris les pertes de données ou de profits."
              ]}
            />

            <Section
              title="Signalement de contenu"
              items={[
                "Toute personne peut signaler un contenu illicite ou contraire aux conditions d'utilisation en écrivant à legal@zelia.io ou via le chat.",
                "Les signalements font l'objet d'une analyse rapide ; des mesures conservatoires peuvent être prises sans préavis lorsque la situation l'exige."
              ]}
            />
          </div>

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

function Section({ title, items }) {
  return (
    <section className="legal-copy-card">
      <h2>{title}</h2>
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </section>
  )
}
