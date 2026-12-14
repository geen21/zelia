import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { FiArrowUpRight, FiCompass, FiUsers } from 'react-icons/fi'
import SEO from '../components/SEO.jsx'
import { Container } from '../ui/Primitives.jsx'
import { withZeliaUtm } from '../lib/outboundUrl.js'
import './Equipe.css'

// Pour remplacer les monogrammes par des photos : déposer nicolas.jpg / joris.jpg
// dans client/public/static/images/team/ et renseigner photo: '/static/images/team/nicolas.jpg'.
const FOUNDERS = [
  {
    number: '01',
    initials: 'NW',
    name: 'Nicolas Wiegele',
    role: 'CEO & cofondateur · sales, marketing',
    headline: "5 parcours d'études avant de trouver ma voie.",
    tags: [
      { label: 'IUT Info' },
      { label: 'BTS Éco de la construction' },
      { label: 'Fac de maths' },
      { label: 'École de commerce' },
      { label: '+ 1 détour', accent: 'lime' }
    ],
    bio: "Le spécialiste des chemins pas tout droits. Aujourd'hui, je m'assure que chaque lycéen qui doute tombe sur zélia.",
    linkedin: 'https://www.linkedin.com/in/nicolas-wiegele-levillagebycaparis/',
    tone: 'pink',
    avatarTone: 'lime',
    photo: null
  },
  {
    number: '02',
    initials: 'JG',
    name: 'Joris Geerdes',
    role: 'CTO & cofondateur · tech, data, IA',
    headline: 'Plusieurs jobs avant de trouver celui qui lui ressemble.',
    tags: [
      { label: 'Data Scientist' },
      { label: 'Ingénieur IA' },
      { label: "École d'ingénieur" },
      { label: "Aujourd'hui : CTO", accent: 'pink' }
    ],
    bio: "Le cerveau tech de la bande. Il construit l'algo qui t'aide à mieux te connaître — celui que nous aurions adoré avoir à 17 ans.",
    linkedin: 'https://www.linkedin.com/in/joris-geerdes/',
    tone: 'lime',
    avatarTone: 'pink',
    photo: null
  }
]

function FounderAvatar({ photo, initials, name, className }) {
  const [failed, setFailed] = useState(false)
  if (photo && !failed) {
    return (
      <span className={className}>
        <img src={photo} alt={name} onError={() => setFailed(true)} />
      </span>
    )
  }
  return <span className={className} aria-hidden="true">{initials}</span>
}

export default function Equipe() {
  return (
    <main className="equipe-page">
      <SEO
        title="L'équipe derrière Zélia — Nicolas Wiegele & Joris Geerdes"
        description="Deux meilleurs amis, deux cerveaux complémentaires : découvrez l'équipe qui a créé Zélia pour aider les lycéens et étudiants à trouver leur voie sans galérer."
        url="https://zelia.io/equipe"
        type="website"
      />

      <Container className="equipe-container">
        <section className="equipe-hero ui-enter" aria-labelledby="equipe-title">
          <div className="equipe-hero-copy">
            <span className="equipe-hero-pill">L'équipe derrière zélia</span>
            <h1 id="equipe-title">
              À 17 ans, nous n'avions{' '}
              <span className="equipe-title-mark">aucune idée</span>{' '}
              de ce que nous voulions faire.
            </h1>
            <p className="equipe-hero-lead">
              Des détours, des doutes, plusieurs jobs avant de trouver le bon.
              Aujourd'hui, nous sommes heureux dans ce que nous faisons — et nous avons créé zélia pour que tu y
              arrives <strong>plus vite que nous.</strong>
            </p>
            <ul className="equipe-hero-badges" aria-label="Zélia en bref">
              <li>1 500 élèves déjà orientés</li>
              <li>Pour les jeunes, par les jeunes</li>
            </ul>
          </div>

          <div className="equipe-hero-visual" aria-hidden="true">
            <div className="equipe-hero-circles">
              <FounderAvatar
                photo={FOUNDERS[0].photo}
                initials="NW"
                name={FOUNDERS[0].name}
                className="equipe-hero-circle equipe-hero-circle--nw"
              />
              <FounderAvatar
                photo={FOUNDERS[1].photo}
                initials="JG"
                name={FOUNDERS[1].name}
                className="equipe-hero-circle equipe-hero-circle--jg"
              />
            </div>
            <span className="equipe-hero-friends">meilleurs amis</span>
          </div>
        </section>

        <section className="equipe-founders" aria-labelledby="equipe-founders-title">
          <div className="equipe-founders-head">
            <h2 id="equipe-founders-title">
              Deux meilleurs amis,
              <br />
              deux cerveaux complémentaires.
            </h2>
            <p>
              L'un parle aux humains, l'autre parle aux machines. À deux, nous couvrons tout le
              terrain.
            </p>
          </div>

          <div className="equipe-founders-grid">
            {FOUNDERS.map((founder) => (
              <article
                key={founder.name}
                className={`zelia-card equipe-founder-card equipe-founder-card--${founder.tone} ui-hover-lift`}
              >
                <div className="equipe-founder-top">
                  <div className="equipe-founder-identity">
                    <FounderAvatar
                      photo={founder.photo}
                      initials={founder.initials}
                      name={founder.name}
                      className={`equipe-avatar equipe-avatar--${founder.avatarTone}`}
                    />
                    <div>
                      <h3>{founder.name}</h3>
                      <p className="equipe-founder-role">{founder.role}</p>
                    </div>
                  </div>
                  <span className="equipe-founder-num" aria-hidden="true">{founder.number}</span>
                </div>

                <p className="equipe-founder-headline">{founder.headline}</p>

                <ul className="equipe-founder-tags" aria-label={`Parcours de ${founder.name}`}>
                  {founder.tags.map((tag) => (
                    <li
                      key={tag.label}
                      className={tag.accent ? `equipe-tag equipe-tag--${tag.accent}` : 'equipe-tag'}
                    >
                      {tag.label}
                    </li>
                  ))}
                </ul>

                <p className="equipe-founder-bio">{founder.bio}</p>

                <a
                  href={withZeliaUtm(founder.linkedin)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="secondary-action equipe-linkedin-btn"
                >
                  Voir son LinkedIn <FiArrowUpRight aria-hidden="true" />
                </a>
              </article>
            ))}
          </div>
        </section>

        <section className="equipe-cta-banner" aria-labelledby="equipe-cta-title">
          <h2 id="equipe-cta-title">Nous avons galéré pour que toi, tu n'aies pas à le faire.</h2>
          <Link to="/orientation?nouveau=1" className="primary-action zelia-button--lime equipe-cta-button">
            Faire le test — 5 min <FiArrowUpRight aria-hidden="true" />
          </Link>
        </section>

        <section className="equipe-more-ctas" aria-label="Autres espaces Zélia">
          <div className="zelia-card equipe-more-card ui-hover-lift">
            <FiUsers className="equipe-more-icon" aria-hidden="true" />
            <div>
              <h3>Vous êtes parent de lycéen ?</h3>
              <p>Téléchargez gratuitement le kit allié orientation ou découvrez notre formation en direct.</p>
            </div>
            <Link to="/parents" className="secondary-action">
              Espace parents <FiArrowUpRight aria-hidden="true" />
            </Link>
          </div>
          <div className="zelia-card equipe-more-card ui-hover-lift">
            <FiCompass className="equipe-more-icon" aria-hidden="true" />
            <div>
              <h3>Vous représentez une école ?</h3>
              <p>Rencontrez des lycéens et étudiants motivés et demandez une démo de notre espace écoles.</p>
            </div>
            <Link to="/espace-ecoles" className="secondary-action">
              Espace écoles <FiArrowUpRight aria-hidden="true" />
            </Link>
          </div>
        </section>
      </Container>
    </main>
  )
}
