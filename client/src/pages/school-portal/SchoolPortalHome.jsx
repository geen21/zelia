import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { FiArrowLeft, FiArrowUpRight, FiCalendar, FiCheck, FiCheckCircle, FiMail } from 'react-icons/fi'
import { PiTarget, PiChartBar, PiGraduationCap, PiUsers, PiShieldCheck, PiCheckCircle } from 'react-icons/pi'
import SEO from '../../components/SEO'
import { Container } from '../../ui/Primitives.jsx'
import { schoolPortalAPI } from '../../lib/schoolPortalApi'
import './SchoolPublicLanding.css'

const BENEFITS = [
  {
    icon: PiTarget,
    title: 'Des leads qualifiés',
    detail: "Récupérez les coordonnées des lycéens et étudiants qui ont choisi votre établissement parmi leurs pistes d'orientation, ou qui ont demandé plus d'informations."
  },
  {
    icon: PiChartBar,
    title: 'Un tableau de bord complet',
    detail: 'Statuts de suivi, notes internes, filtres et statistiques pour piloter vos relances efficacement.'
  },
  {
    icon: PiGraduationCap,
    title: 'Vos formations mises en avant',
    detail: 'Gérez vous-même des fiches formation supplémentaires, en plus de celles déjà référencées sur Zélia.'
  },
  {
    icon: PiUsers,
    title: 'Toute votre équipe',
    detail: "Invitez vos collègues à accéder à l'espace de votre établissement."
  },
  {
    icon: PiShieldCheck,
    title: 'Un consentement respecté',
    detail: "Seuls les élèves ayant accepté d'être recontactés ou ayant demandé des informations apparaissent dans votre espace."
  },
  {
    icon: PiCheckCircle,
    title: 'Un accès vérifié',
    detail: "Chaque compte est validé par notre équipe avant d'accéder aux données de contact des élèves."
  }
]

const HERO_STEPS = [
  {
    num: '01',
    title: 'Orientation & matching réel',
    detail: 'Les élèves découvrent vos formations selon leur profil, leurs préférences et leur département.'
  },
  {
    num: '02',
    title: 'Demandes qualifiées',
    detail: 'Chaque contact transmis repose sur un choix explicite et un consentement vérifié.'
  },
  {
    num: '03',
    title: 'Pilotage depuis votre espace',
    detail: 'Filtrez, suivez les statuts et exportez vos leads avec toute votre équipe admissions.'
  }
]

function scrollToDemo() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: window.scrollY, behavior: 'instant' })
  document.getElementById('demander-une-demo')?.scrollIntoView({
    behavior: reducedMotion ? 'instant' : 'smooth',
    block: 'start'
  })
  const input = document.getElementById('demo-school-name')
  if (input) setTimeout(() => input.focus({ preventScroll: true }), 150)
}

export default function SchoolPortalHome() {
  const [demoForm, setDemoForm] = useState({
    schoolName: '',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    message: ''
  })
  const [demoSubmitting, setDemoSubmitting] = useState(false)
  const [demoError, setDemoError] = useState('')
  const [demoSent, setDemoSent] = useState(false)

  const updateDemoField = (field) => (event) => {
    const { value } = event.target
    setDemoForm((previous) => ({ ...previous, [field]: value }))
  }

  async function handleDemoSubmit(event) {
    event.preventDefault()
    if (demoSubmitting) return
    setDemoError('')

    const payload = {
      schoolName: demoForm.schoolName.trim(),
      firstName: demoForm.firstName.trim(),
      lastName: demoForm.lastName.trim(),
      email: demoForm.email.trim(),
      phone: demoForm.phone.trim(),
      message: demoForm.message.trim()
    }

    if (!payload.schoolName || !payload.firstName || !payload.lastName || !payload.email) {
      setDemoError('Merci de renseigner votre établissement, votre prénom, votre nom et votre email professionnel.')
      return
    }

    setDemoSubmitting(true)
    try {
      await schoolPortalAPI.requestDemo(payload)
      setDemoSent(true)
    } catch (failure) {
      setDemoError(
        failure.response?.data?.error
        || failure.message
        || 'Impossible de transmettre votre demande de démo pour le moment.'
      )
    } finally {
      setDemoSubmitting(false)
    }
  }

  return (
    <main className="school-landing">
      <SEO
        title="Écoles partenaires — Espace établissements | Zélia"
        description="Récupérez les leads des élèves qui s'intéressent à votre établissement sur Zélia, pilotez vos admissions et demandez une démo."
        url="https://zelia.io/espace-ecoles"
        noindex
      />

      <Container as="section" className="school-hero ui-enter" aria-labelledby="school-hero-title">
        <div className="school-hero-copy">
          <span className="school-eyebrow">
            <PiGraduationCap aria-hidden="true" /> Espace écoles partenaires
          </span>
          <h1 id="school-hero-title">
            Des projets d’avenir.{' '}
            <span className="school-title-mark">Des rencontres qui comptent.</span>
          </h1>
          <p className="school-hero-lead">
            Zélia accompagne des milliers de lycéens et étudiants dans leur orientation. Rejoignez
            l’espace écoles pour accéder aux profils des élèves qui ont sélectionné votre
            établissement, suivre vos leads et mettre en avant vos formations.
          </p>
          <ul className="school-proof" aria-label="Points clés pour les établissements">
            <li><FiCheck aria-hidden="true" /> Leads qualifiés &amp; consentis</li>
            <li><FiCheck aria-hidden="true" /> Réponse sous 2 jours ouvrés</li>
            <li><FiCheck aria-hidden="true" /> Multi-campus &amp; équipe incluse</li>
          </ul>
          <div className="school-hero-actions">
            <Link to="/espace-ecoles/inscription" className="primary-action zelia-button--lime">
              Demander mon inscription <FiArrowUpRight aria-hidden="true" />
            </Link>
            <button type="button" className="primary-action" onClick={scrollToDemo}>
              <FiCalendar aria-hidden="true" /> Demander une démo
            </button>
          </div>
          <div className="school-hero-secondary-row">
            <Link to="/espace-ecoles/connexion" className="school-inline-link">
              J'ai déjà un compte école <FiArrowUpRight aria-hidden="true" />
            </Link>
            <Link to="/" className="school-inline-link">
              <FiArrowLeft aria-hidden="true" /> Retour à l'accueil Zélia
            </Link>
          </div>
        </div>

        <aside className="school-hero-panel" aria-label="Fonctionnement en trois étapes">
          <div className="school-hero-panel-head">
            <span>Comment fonctionne l'espace écoles</span>
            <span className="school-hero-pill">Zélia Écoles</span>
          </div>
          <ol className="school-hero-steps">
            {HERO_STEPS.map((step) => (
              <li key={step.num}>
                <span className="school-hero-step-num">{step.num}</span>
                <div>
                  <strong>{step.title}</strong>
                  <p>{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </Container>

      <Container as="nav" className="school-section school-page-nav" aria-label="Sur cette page">
        <div className="school-page-nav-links">
          <a href="#avantages">Les avantages</a>
          <a href="#demander-une-demo">Demander une démo</a>
          <Link to="/espace-ecoles/inscription">Inscription école</Link>
          <Link to="/espace-ecoles/connexion">Connexion école</Link>
        </div>
        <Link to="/">
          <FiArrowLeft aria-hidden="true" /> Retour au site Zélia
        </Link>
      </Container>

      <Container as="section" className="school-section" id="avantages" aria-labelledby="school-benefits-title">
        <div className="school-section-head">
          <span className="school-eyebrow">Pensé pour vos équipes admissions</span>
          <h2 className="school-section-title" id="school-benefits-title">
            Tout ce qu'il faut pour transformer l'orientation en admissions
          </h2>
          <p>
            Une plateforme claire, respectueuse du choix des élèves et directement exploitable par
            vos équipes sur un ou plusieurs campus.
          </p>
        </div>
        <div className="school-benefits-grid">
          {BENEFITS.map((benefit) => (
            <article key={benefit.title} className="zelia-card school-benefit-card ui-hover-lift">
              <span className="school-benefit-icon">
                <benefit.icon aria-hidden="true" />
              </span>
              <h3>{benefit.title}</h3>
              <p>{benefit.detail}</p>
            </article>
          ))}
        </div>
      </Container>

      <section className="school-cta-band" aria-labelledby="school-cta-title">
        <Container className="school-section school-cta-inner">
          <div>
            <span className="school-eyebrow">Prêt à rejoindre Zélia ?</span>
            <h2 className="school-section-title" id="school-cta-title">
              Activez votre espace école ou découvrez la plateforme en direct.
            </h2>
            <p style={{ marginTop: 16 }}>
              Notre équipe vérifie chaque demande et vous accompagne dans la mise en ligne de vos
              formations et campus sous 2 jours ouvrés.
            </p>
          </div>
          <div className="zelia-card school-cta-card">
            <p>
              Choisissez le format qui vous convient : demandez directement votre accès école ou
              programmez une démo rapide avec notre équipe.
            </p>
            <Link to="/espace-ecoles/inscription" className="primary-action">
              Demander mon inscription <FiArrowUpRight aria-hidden="true" />
            </Link>
            <button type="button" className="secondary-action" onClick={scrollToDemo}>
              <FiCalendar aria-hidden="true" /> Demander une démo
            </button>
          </div>
        </Container>
      </section>

      <Container as="section" className="school-section" id="demander-une-demo" aria-labelledby="school-demo-title">
        <div className="school-demo-grid">
          <div>
            <span className="school-eyebrow">
              <FiCalendar aria-hidden="true" /> Démonstration personnalisée
            </span>
            <h2 className="school-section-title" id="school-demo-title">
              Demander une démo de l'espace écoles
            </h2>
            <p style={{ marginTop: 16 }}>
              En 20 minutes, nous vous montrons comment Zélia recommande vos formations aux bons
              profils et comment votre équipe suit les demandes au quotidien.
            </p>
            <ul className="school-demo-points">
              <li><FiCheck aria-hidden="true" /> Présentation en direct du parcours élève et du matching</li>
              <li><FiCheck aria-hidden="true" /> Visite complète du tableau de bord leads, stats et multi-campus</li>
              <li><FiCheck aria-hidden="true" /> Notification immédiate à notre équipe et retour sous 2 jours ouvrés</li>
            </ul>
            <p className="school-demo-direct">
              <FiMail aria-hidden="true" style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }} />
              Besoin d'écrire directement ?{' '}
              <a href="mailto:nicolas.wiegele@zelia.io">nicolas.wiegele@zelia.io</a>
            </p>
          </div>

          <div className="zelia-card school-demo-card">
            {demoSent ? (
              <div className="school-demo-success" role="status" aria-live="polite">
                <h3>
                  <FiCheckCircle aria-hidden="true" /> Demande de démo envoyée
                </h3>
                <p>
                  Merci ! Notre équipe vient d'être notifiée par email et vous recontactera sous 2
                  jours ouvrés pour convenir d'un créneau.
                </p>
                <Link to="/espace-ecoles/inscription" className="secondary-action">
                  Compléter aussi ma demande d'inscription <FiArrowUpRight aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <form className="school-demo-form" onSubmit={handleDemoSubmit} noValidate>
                <label htmlFor="demo-school-name">
                  <span>Établissement</span>
                  <input
                    id="demo-school-name"
                    type="text"
                    value={demoForm.schoolName}
                    onChange={updateDemoField('schoolName')}
                    placeholder="Nom de votre école ou campus"
                    required
                    maxLength={200}
                  />
                </label>
                <div className="school-demo-row">
                  <label htmlFor="demo-first-name">
                    <span>Prénom</span>
                    <input
                      id="demo-first-name"
                      type="text"
                      value={demoForm.firstName}
                      onChange={updateDemoField('firstName')}
                      autoComplete="given-name"
                      required
                      maxLength={120}
                    />
                  </label>
                  <label htmlFor="demo-last-name">
                    <span>Nom</span>
                    <input
                      id="demo-last-name"
                      type="text"
                      value={demoForm.lastName}
                      onChange={updateDemoField('lastName')}
                      autoComplete="family-name"
                      required
                      maxLength={120}
                    />
                  </label>
                </div>
                <div className="school-demo-row">
                  <label htmlFor="demo-email">
                    <span>Email professionnel</span>
                    <input
                      id="demo-email"
                      type="email"
                      value={demoForm.email}
                      onChange={updateDemoField('email')}
                      placeholder="contact@ecole.fr"
                      autoComplete="email"
                      required
                      maxLength={254}
                    />
                  </label>
                  <label htmlFor="demo-phone">
                    <span>Téléphone (optionnel)</span>
                    <input
                      id="demo-phone"
                      type="tel"
                      value={demoForm.phone}
                      onChange={updateDemoField('phone')}
                      placeholder="06 12 34 56 78"
                      autoComplete="tel"
                      maxLength={40}
                    />
                  </label>
                </div>
                <label htmlFor="demo-message">
                  <span>Vos besoins / créneaux souhaités (optionnel)</span>
                  <textarea
                    id="demo-message"
                    value={demoForm.message}
                    onChange={updateDemoField('message')}
                    placeholder="Nombre de campus, formations visées, disponibilités…"
                    maxLength={2000}
                  />
                </label>
                {demoError && <p className="school-demo-error" role="alert">{demoError}</p>}
                <button
                  type="submit"
                  className="primary-action zelia-button--lime school-demo-submit"
                  disabled={demoSubmitting}
                >
                  {demoSubmitting ? 'Envoi de votre demande…' : 'Envoyer ma demande de démo'}
                  <FiArrowUpRight aria-hidden="true" />
                </button>
              </form>
            )}
          </div>
        </div>
      </Container>
    </main>
  )
}
