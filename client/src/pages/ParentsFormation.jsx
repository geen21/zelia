import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FiArrowUpRight, FiCalendar, FiCheck, FiDownload, FiFileText, FiHelpCircle, FiLock, FiMessageCircle, FiShield, FiUsers } from 'react-icons/fi'
import SEO from '../components/SEO.jsx'
import { Container } from '../ui/Primitives.jsx'
import { parentKitAPI, parentTrainingAPI } from '../lib/api.js'
import { withZeliaUtm } from '../lib/outboundUrl.js'
import { trackSiteEvent } from '../lib/analytics.js'
import './ParentsFormation.css'

// Live session booking via Google Form (replaces Calendly; invite sent after slot selection).
const BOOKING_FORM_URL = 'https://forms.gle/8gD7Uyab8Xf31HgV7'
const ORIGINAL_PRICE_LABEL = '49,9 €'
const PROMO_PRICE_FALLBACK = '24,9 €'
const PROMO_OFFER_LABEL = 'Offre valable du 1 décembre au 30 décembre'
const DEFAULT_KIT_DOWNLOAD_URL = '/static/downloads/zelia-kit-allie-orientation.pdf'
const DEFAULT_KIT_FILE_NAME = "Zélia – Le kit de l'allié orientation.pdf"
const PARENTS_SURVEY_2026_URL = 'https://www.letudiant.fr/etudes/parcoursup/parcoursup-77-des-parents-anxieux-face-a-la-plateforme-selon-un-dondage-exclusif-l-etudiant-et-fcpe.html'
const PARENTS_SURVEY_2025_URL = 'https://www.letudiant.fr/lycee/lorientation-une-affaire-de-famille-de-confiance-et-de-fiabilite-selon-notre-sondage-exclusif.html'

const KIT_HIGHLIGHTS = [
  { value: '7', label: 'fiches pratiques' },
  { value: '8', label: 'dates Parcoursup 2027' },
  { value: '3', label: 'prompts IA prêts à copier' }
]

const STATS = [
  {
    value: '77 %',
    tone: 'lime',
    text: 'des parents ressentent de l’anxiété face à Parcoursup.',
    source: 'L’Étudiant × FCPE, mars 2026',
    method: 'Sondage en ligne auprès de 1 103 parents.',
    sourceUrl: PARENTS_SURVEY_2026_URL
  },
  {
    value: '70 %',
    tone: 'pink',
    text: 'des familles déclarent que la mère passe le plus de temps sur l’orientation.',
    source: 'L’Étudiant × FCPE, mars 2026',
    method: 'Sondage en ligne auprès de 1 103 parents.',
    sourceUrl: PARENTS_SURVEY_2026_URL
  },
  {
    value: '51 %',
    tone: 'pink',
    text: 'des parents ne savent pas vers qui se tourner pour parler d’orientation scolaire.',
    source: 'OpinionWay pour L’Étudiant, avril 2025',
    method: 'Échantillon représentatif de 649 parents.',
    sourceUrl: PARENTS_SURVEY_2025_URL
  }
]

const MODULES = [
  {
    title: 'Décoder', minutes: 7,
    topics: [
      ['À quoi sert d’étudier ?', 'Ce que les études peuvent encore apporter'],
      ['Générations Z et Alpha', 'Ce qui compte pour vos ados'],
      ['La parole aux jeunes', 'Leurs envies et leurs doutes'],
      ['Leurs peurs, votre rôle', 'Copilote, pas pilote']
    ]
  },
  {
    title: 'Le terrain', minutes: 11,
    topics: [
      ['Parcoursup 2027', 'Les dates à retenir'],
      ['Lire un diplôme', 'Diplôme national ou titre RNCP ?'],
      ['Fac, BTS, alternance', 'Les voies trop souvent oubliées'],
      ['Salons et portes ouvertes', 'Y aller avec un plan']
    ]
  },
  {
    title: 'Le monde qui les attend', minutes: 11,
    topics: [
      ['Ce qui recrute', 'Où sont les emplois ?'],
      ['Ce que ça paie', 'Comprendre les chiffres des salaires'],
      ['Ses passions', 'Des compétences déjà en germe'],
      ['Les idées reçues', 'Faire le tri entre le vrai et le faux']
    ]
  },
  {
    title: 'Les outils', minutes: 6,
    topics: [
      ['L’intelligence artificielle', 'Un assistant, pas un conseiller'],
      ['Le test Zélia', 'Des pistes selon ses réponses'],
      ['Les sources fiables', 'Les sites à garder sous la main'],
      ['Les infox', 'Apprendre à les repérer']
    ]
  },
  {
    title: 'Le dialogue', minutes: 10,
    topics: [
      ['Les pièges à éviter', 'En parler sans se braquer'],
      ['Les bonnes phrases', 'Celles qui ouvrent la discussion'],
      ['Les angles morts', 'Budget, mobilité, santé'],
      ['Le plan à 30 jours', 'Quoi faire, et quand']
    ]
  }
]

const SITUATIONS = [
  {
    Icon: FiMessageCircle,
    title: 'Le mur du silence',
    text: 'Dès que vous abordez le sujet « Que veux-tu faire plus tard ? », la discussion se bloque ou finit en dispute.'
  },
  {
    Icon: FiUsers,
    title: 'Le sentiment de désarroi',
    text: "Il est difficile d'obtenir un accompagnement individualisé, alors que chaque enfant a ses propres questions et son propre rythme."
  },
  {
    Icon: FiHelpCircle,
    title: 'La jungle administrative',
    text: 'Entre les vœux, les sous-vœux et la lettre de motivation, le système Parcoursup vous paraît obscur et anxiogène.'
  }
]

function PromoPriceSummary({ formattedPrice }) {
  const displayPrice = formattedPrice || PROMO_PRICE_FALLBACK
  return (
    <div className="parents-promo-price">
      <div className="parents-price-line">
        <s className="parents-price-original" aria-label={`Ancien prix ${ORIGINAL_PRICE_LABEL}`}>{ORIGINAL_PRICE_LABEL}</s>
        <strong className="parents-price-value">{displayPrice}</strong>
      </div>
      <span className="parents-promo-validity">{PROMO_OFFER_LABEL}</span>
    </div>
  )
}

function scrollToSection(id, behavior = 'smooth') {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // Cancel an interrupted smooth scroll before starting the next anchor navigation.
  window.scrollTo({ top: window.scrollY, behavior: 'instant' })
  document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'instant' : behavior, block: 'start' })
}

function scrollToInscription(behavior = 'smooth') {
  scrollToSection('inscription', behavior)
}

function normalizePhone(value) {
  return String(value ?? '')
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function isValidPhone(value) {
  const normalized = normalizePhone(value)
  if (!normalized) return false
  const digits = normalized.replace(/\D/g, '')
  return /^[+\d\s().-]+$/.test(normalized) && digits.length >= 6 && digits.length <= 20
}

export default function ParentsFormation() {
  const [searchParams] = useSearchParams()
  const verifyingRef = useRef(false)
  const bookingTrackedRef = useRef(false)

  const [config, setConfig] = useState(null)
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '' })
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [banner, setBanner] = useState(null)
  const [paid, setPaid] = useState(false)
  const [kitForm, setKitForm] = useState({ firstName: '', lastName: '', email: '', phone: '', consent: false })
  const [kitSubmitting, setKitSubmitting] = useState(false)
  const [kitError, setKitError] = useState('')
  const [kitResult, setKitResult] = useState(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { data } = await parentTrainingAPI.getConfig()
        if (!cancelled) setConfig(data)
      } catch (err) {
        console.error('Unable to load parent-training config', err)
      }
    })()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const checkout = searchParams.get('checkout')
    const sessionId = searchParams.get('session_id')

    if (checkout === 'cancelled') {
      trackSiteEvent('parent_training_checkout_cancelled')
      setBanner({ tone: 'info', text: 'Paiement annulé. Vous pouvez réessayer quand vous le souhaitez.' })
      return
    }

    if (!sessionId || verifyingRef.current) return
    verifyingRef.current = true
    setBanner({ tone: 'info', text: 'Vérification de votre paiement en cours…' })

    ;(async () => {
      try {
        const { data } = await parentTrainingAPI.verifySession(sessionId)
        if (data?.paid) {
          if (sessionStorage.getItem('parent_training_tracked_payment') !== sessionId) {
            trackSiteEvent('parent_training_payment_confirmed')
            sessionStorage.setItem('parent_training_tracked_payment', sessionId)
          }
          setPaid(true)
          setBanner({ tone: 'success', text: 'Paiement confirmé ! Bienvenue dans la formation Zélia.' })
        } else {
          trackSiteEvent('parent_training_payment_pending')
          setBanner({ tone: 'warning', text: 'Paiement en attente ou incomplet. Si le débit apparaît sur votre compte, contactez-nous.' })
        }
      } catch (err) {
        trackSiteEvent('parent_training_payment_failed', { error_stage: 'verify' })
        console.error('Parent training payment verification failed', err)
        setBanner({ tone: 'error', text: 'Impossible de vérifier le paiement. Contactez-nous si besoin : nicolas.wiegele@zelia.io' })
      }
    })()
  }, [searchParams])

  const formattedPrice = useMemo(() => {
    if (!config?.priceAmount || config.priceAmount <= 0) return PROMO_PRICE_FALLBACK
    if (config.priceAmount === 2490 && (config.priceCurrency || 'eur').toLowerCase() === 'eur') {
      return PROMO_PRICE_FALLBACK
    }
    try {
      return new Intl.NumberFormat('fr-FR', {
        style: 'currency',
        currency: (config.priceCurrency || 'eur').toUpperCase()
      }).format(config.priceAmount / 100)
    } catch {
      return `${(config.priceAmount / 100).toFixed(2)} ${(config.priceCurrency || 'EUR').toUpperCase()}`
    }
  }, [config])

  useEffect(() => {
    if (!banner) return
    let cancelled = false
    // Payment status, price and fonts can all change the anchor's position.
    document.fonts.ready.then(() => {
      if (!cancelled) scrollToInscription('instant')
    })
    return () => { cancelled = true }
  }, [banner, paid, formattedPrice])

  const updateField = (field) => (event) => {
    const { value } = event.target
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitting) return
    setFormError('')

    const firstName = form.firstName.trim()
    const lastName = form.lastName.trim()
    const email = form.email.trim()

    if (!firstName || !lastName || !email) {
      setFormError('Merci de renseigner votre prénom, nom et email.')
      return
    }

    setSubmitting(true)
    trackSiteEvent('parent_training_checkout_started')
    try {
      const { data } = await parentTrainingAPI.checkout({ firstName, lastName, email })
      if (data?.url) {
        trackSiteEvent('parent_training_checkout_redirected')
        window.location.href = withZeliaUtm(data.url)
        return
      }
      throw new Error('Missing checkout url')
    } catch (err) {
      trackSiteEvent('parent_training_checkout_failed', { error_stage: 'checkout' })
      console.error('Parent training checkout failed', err)
      const message = err.response?.data?.error || 'Impossible de lancer le paiement. Merci de réessayer dans quelques instants.'
      setFormError(message)
      setSubmitting(false)
    }
  }

  const updateKitField = (field) => (event) => {
    const value = field === 'consent' ? event.target.checked : event.target.value
    setKitForm((prev) => ({ ...prev, [field]: value }))
  }

  const handleKitSubmit = async (event) => {
    event.preventDefault()
    if (kitSubmitting) return
    setKitError('')

    const firstName = kitForm.firstName.trim()
    const lastName = kitForm.lastName.trim()
    const email = kitForm.email.trim()
    const phone = normalizePhone(kitForm.phone)

    if (!firstName || !lastName || !email) {
      setKitError('Merci de renseigner votre prénom, nom et adresse e-mail.')
      return
    }
    if (!isValidPhone(phone)) {
      setKitError('Merci de renseigner un numéro de téléphone valide.')
      return
    }
    if (!kitForm.consent) {
      setKitError('Merci de cocher la case pour recevoir le kit et nos conseils orientation.')
      return
    }

    setKitSubmitting(true)
    trackSiteEvent('parent_kit_submit_started')
    try {
      const { data } = await parentKitAPI.submitLead({
        firstName,
        lastName,
        email,
        phone,
        consent: true,
        source: 'parents_page'
      })
      const downloadUrl = data?.downloadUrl || DEFAULT_KIT_DOWNLOAD_URL
      const fileName = data?.fileName || DEFAULT_KIT_FILE_NAME
      setKitResult({
        downloadUrl,
        fileName,
        emailSent: Boolean(data?.emailSent),
        email
      })
      trackSiteEvent('parent_kit_download_unlocked')
    } catch (err) {
      trackSiteEvent('parent_kit_submit_failed')
      console.error('Parent kit lead submission failed', err)
      const message = err.response?.data?.error || err.response?.data?.message || 'Impossible d’envoyer votre demande pour le moment. Merci de réessayer.'
      setKitError(message)
    } finally {
      setKitSubmitting(false)
    }
  }

  return (
    <main className="parents-landing">
      <SEO
        title="Retrouvez le dialogue avec votre enfant | Formation parents Zélia"
        description="Une formation d'une heure pour les parents de lycéens : devenez un allié orientation, retrouvez le dialogue et accompagnez votre ado sans conflit. Satisfait ou remboursé sous 14 jours."
        url="https://zelia.io/parents"
        type="website"
      />

      <Container as="section" className="parents-hero ui-enter" id="parents-content" tabIndex={-1} aria-labelledby="parents-title">
        <div className="parents-hero-copy">
          <span className="parents-eyebrow"><FiUsers aria-hidden="true" /> Formation pour les parents</span>
          <h1 id="parents-title">
            La méthode pas-à-pas pour <span className="parents-title-mark">les parents de lycéens</span>{' '}
          </h1>
          <p className="parents-hero-lead">
            Une formation pensée pour les parents et conçue avec eux, pour accompagner leur ado avec des repères simples et concrets.
          </p>
          <div className="parents-hero-actions">
            <a className="primary-action zelia-button--lime parents-hero-cta" href="#programme">
              Découvrir le programme <FiArrowUpRight aria-hidden="true" />
            </a>
          </div>
        </div>
        <div className="parents-hero-media">
          <div className="parents-video">
            <iframe
              width="560"
              height="315"
              src="https://www.youtube.com/embed/__cJzw_RYnM?si=pdYeNzrpT6uN0tOO"
              title="Présentation de la formation Zélia pour les parents"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
              loading="lazy"
            />
          </div>
        </div>
      </Container>

      <section className="parents-kit-band" id="kit-allie" aria-labelledby="parents-kit-title">
        <Container className="parents-section parents-kit-grid">
          <div className="parents-kit-copy">
            <span className="parents-kit-eyebrow">KIT GRATUIT · PARENTS DE LYCÉENS</span>
            <h2 className="parents-kit-title" id="parents-kit-title">Le kit de l'allié orientation.</h2>
            <p className="parents-kit-lead">
              7 fiches pratiques pour accompagner votre ado, de la seconde jusqu'aux réponses Parcoursup.
              Les dates, les bonnes questions, les bons mots. Gratuit, en PDF, prêt à imprimer.
            </p>
            <dl className="parents-kit-metrics" aria-label="Contenu du kit">
              {KIT_HIGHLIGHTS.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd className="parents-kit-metric-value">{item.value}</dd>
                </div>
              ))}
            </dl>
            <div className="parents-kit-preview" aria-hidden="true">
              <span className="parents-kit-preview-badge">PDF gratuit</span>
              <div className="parents-kit-preview-copy">
                <span className="parents-kit-preview-kicker">KIT PARENTS · 2026-2027</span>
                <strong>Le kit de l'allié orientation.</strong>
                <span className="parents-kit-preview-meta">7 fiches · zélia</span>
              </div>
              <div className="parents-kit-preview-art">
                <FiFileText />
              </div>
            </div>
          </div>

          <div className="parents-kit-card">
            <span className="parents-kit-pill">TÉLÉCHARGEMENT GRATUIT</span>
            {kitResult ? (
              <div className="parents-kit-success" role="status">
                <h3>Votre kit est prêt !</h3>
                <p>
                  {kitResult.emailSent
                    ? `Le lien de téléchargement vient aussi d'être envoyé à ${kitResult.email}.`
                    : 'Cliquez ci-dessous pour télécharger immédiatement votre PDF.'}
                </p>
                <a
                  href={kitResult.downloadUrl}
                  download={kitResult.fileName}
                  className="primary-action zelia-button--lime parents-kit-submit"
                >
                  <FiDownload aria-hidden="true" />
                  Télécharger le kit (PDF)
                </a>
                <p className="parents-kit-footnote">7 fiches pratiques · Prêt à imprimer · 100% gratuit</p>
              </div>
            ) : (
              <>
                <h3>Recevez le kit dans votre boîte mail.</h3>
                <form className="parents-kit-form" onSubmit={handleKitSubmit} noValidate>
                  <label htmlFor="kit-first-name">
                    <span>Prénom</span>
                    <input
                      id="kit-first-name"
                      type="text"
                      value={kitForm.firstName}
                      onChange={updateKitField('firstName')}
                      autoComplete="given-name"
                      required
                    />
                  </label>
                  <label htmlFor="kit-last-name">
                    <span>Nom</span>
                    <input
                      id="kit-last-name"
                      type="text"
                      value={kitForm.lastName}
                      onChange={updateKitField('lastName')}
                      autoComplete="family-name"
                      required
                    />
                  </label>
                  <label htmlFor="kit-email">
                    <span>E-mail</span>
                    <input
                      id="kit-email"
                      type="email"
                      placeholder="vous@exemple.fr"
                      value={kitForm.email}
                      onChange={updateKitField('email')}
                      autoComplete="email"
                      required
                    />
                  </label>
                  <label htmlFor="kit-phone">
                    <span>Téléphone</span>
                    <input
                      id="kit-phone"
                      type="tel"
                      placeholder="06 12 34 56 78"
                      value={kitForm.phone}
                      onChange={updateKitField('phone')}
                      autoComplete="tel"
                      required
                    />
                  </label>
                  <label className="parents-kit-consent" htmlFor="kit-consent">
                    <input
                      id="kit-consent"
                      type="checkbox"
                      checked={kitForm.consent}
                      onChange={updateKitField('consent')}
                      required
                    />
                    <span>J'accepte de recevoir le kit et les conseils orientation de Zélia par e-mail et SMS. Désinscription en un clic.</span>
                  </label>
                  {kitError && <p className="parents-kit-error" role="alert">{kitError}</p>}
                  <button type="submit" className="primary-action zelia-button--lime parents-kit-submit" disabled={kitSubmitting}>
                    {kitSubmitting ? 'Préparation de votre kit…' : 'Recevoir mon kit'}
                    <FiDownload aria-hidden="true" />
                  </button>
                </form>
                <p className="parents-kit-footnote">Gratuit · Aucun spam · Déjà 1 500 élèves orientés en France</p>
              </>
            )}
          </div>
        </Container>
      </section>

      <Container as="section" className="parents-section parents-program" id="programme" aria-labelledby="parents-program-title">
        <div className="parents-section-heading">
          <span className="parents-eyebrow">L’allié orientation · Formation parents</span>
          <h2 className="parents-section-title" id="parents-program-title">La formation en une page.</h2>
        </div>
        <div className="parents-program-sources">
          <strong>Elle s’appuie sur :</strong>
          <ul><li>Des retours du terrain</li><li>La parole des jeunes</li><li>Des sources publiques</li></ul>
        </div>
        <ol className="parents-modules-grid">
          {MODULES.map((module, index) => (
            <li key={module.title} className="zelia-card parents-module-card ui-hover-lift">
              <div className="parents-module-top">
                <span className="parents-module-number" aria-hidden="true">0{index + 1}</span>
                <span className="parents-module-time">{module.minutes} min</span>
              </div>
              <h3>{module.title}</h3>
              <ul>
                {module.topics.map(([title, detail]) => (
                  <li key={title}><strong>{title}</strong><span>{detail}</span></li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <p className="parents-program-format"><strong>Le format</strong><span>1 h en direct, en visio · 15 min de questions incluses · le kit de l’allié offert</span></p>
      </Container>

      <Container as="section" className="parents-section parents-registration" id="inscription" aria-labelledby="parents-registration-title">
        <div className="parents-section-heading">
          <span className="parents-eyebrow">Tu passes à l'action ?</span>
          <h2 className="parents-section-title" id="parents-registration-title">Accéder à la formation</h2>
        </div>

        {banner && (
          <div className={`parents-banner tone-${banner.tone}`} role={banner.tone === 'error' ? 'alert' : 'status'}>{banner.text}</div>
        )}

        {config && config.enabled === false && (
          <div className="parents-banner tone-warning">
            Le paiement n'est pas encore configuré. Merci de réessayer plus tard.
          </div>
        )}

        {paid ? (
          <div className="zelia-card parents-confirmation">
            <span className="parents-eyebrow"><FiCheck aria-hidden="true" /> Inscription confirmée</span>
            <h3>Merci, votre accès à la formation est validé !</h3>
            <p>
              Choisissez votre créneau d'une heure directement via ce formulaire. Nous vous
              enverrons votre invitation par email juste après votre réservation :
            </p>
            <a
              href={withZeliaUtm(BOOKING_FORM_URL)}
              target="_blank"
              rel="noopener noreferrer"
              className="primary-action zelia-button--lime parents-booking-link"
              onClick={() => {
                if (bookingTrackedRef.current) return
                bookingTrackedRef.current = true
                trackSiteEvent('parent_training_booking_completed')
              }}
            >
              <FiCalendar aria-hidden="true" />
              Choisir mon créneau d'une heure
              <FiArrowUpRight aria-hidden="true" />
            </a>
          </div>
        ) : (
          <div className="parents-registration-grid">
            <div className="parents-registration-details">
              <h3>Votre prochaine étape, en toute simplicité.</h3>
              <ol className="parents-registration-steps">
                <li><span>01</span><div><strong>Inscrivez-vous</strong><p>Renseignez vos coordonnées et réglez votre formation par carte bancaire.</p></div></li>
                <li><span>02</span><div><strong>Choisissez votre créneau</strong><p>Après le règlement, réservez votre session d'une heure via notre formulaire dédié ; vous recevez ensuite votre invitation.</p></div></li>
                <li><span>03</span><div><strong>Avancez avec les bons outils</strong><p>Une méthode, un plan d'action et un groupe WhatsApp pour continuer à échanger.</p></div></li>
              </ol>
              <div className="parents-registration-guarantee"><FiShield aria-hidden="true" /><span>100% satisfait ou remboursé sous 14 jours.</span></div>
            </div>
            <form className="zelia-card parents-pricing-card" onSubmit={handleSubmit}>
              <div className="parents-price-heading">
                <span className="parents-eyebrow">Formation Zélia — Parents</span>
                <PromoPriceSummary formattedPrice={formattedPrice} />
                <p>Une heure en direct, selon vos disponibilités.</p>
              </div>
              <div className="identity-form-grid">
                <label>
                  <span>Prénom</span>
                  <input type="text" value={form.firstName} onChange={updateField('firstName')} autoComplete="given-name" required />
                </label>
                <label>
                  <span>Nom</span>
                  <input type="text" value={form.lastName} onChange={updateField('lastName')} autoComplete="family-name" required />
                </label>
                <label>
                  <span>Email</span>
                  <input type="email" value={form.email} onChange={updateField('email')} autoComplete="email" required />
                </label>
              </div>
              {formError && <p className="identity-error" role="alert">{formError}</p>}
              <button type="submit" className="primary-action zelia-button--lime identity-submit" disabled={submitting}>
                {submitting ? 'Redirection vers le paiement…' : "Je m'inscris et je paie"}
                <FiArrowUpRight aria-hidden="true" />
              </button>
              <p className="parents-price-note"><FiLock aria-hidden="true" /> Paiement sécurisé par carte bancaire via Stripe. Accès immédiat après paiement.</p>
              <p className="parents-price-note">Le choix du créneau d'une heure se fait juste après le règlement.</p>
            </form>
          </div>
        )}
      </Container>

      <section className="parents-diagnosis" id="constat" aria-labelledby="parents-constat-title">
        <Container className="parents-section">
          <div className="parents-section-heading">
            <span className="parents-eyebrow">Comprendre avant d'agir</span>
            <h2 className="parents-section-title" id="parents-constat-title">Le vrai constat</h2>
          </div>
          <div className="parents-stats-grid">
            {STATS.map((stat) => (
              <div key={stat.value} className={`parents-stat-card tone-${stat.tone}`}>
                <span className="parents-stat-value">{stat.value}</span>
                <p>{stat.text}</p>
                <span className="parents-stat-method">{stat.method}</span>
                <a
                  className="parents-stat-source"
                  href={withZeliaUtm(stat.sourceUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Source : {stat.source}
                </a>
              </div>
            ))}
          </div>
          <h3 className="parents-situations-title">Reconnaissez-vous votre quotidien de parent dans l'une de ces situations ?</h3>
          <div className="parents-situations-grid">
            {SITUATIONS.map(({ Icon, ...situation }) => (
              <div key={situation.title} className="zelia-card parents-situation-card ui-hover-lift">
                <Icon className="parents-card-icon" aria-hidden="true" />
                <h4>{situation.title}</h4>
                <p>{situation.text}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <Container as="section" className="parents-section parents-outcome" id="plan-action" aria-labelledby="parents-plan-title">
        <span className="parents-eyebrow"><FiCheck aria-hidden="true" /> Et après la formation ?</span>
        <h2 className="parents-section-title" id="parents-plan-title">Votre plan d'action</h2>
        <p className="parents-section-copy">
          Vous obtenez un plan d'action clair, une analyse et des méthodes. Vous rejoignez un groupe
          WhatsApp avec d'autres parents, pour échanger sur vos craintes et obtenir des conseils
          pratiques entre pairs.
        </p>
      </Container>

      <footer className="parents-footer">
        <p>Une question sur la formation ?</p>
        <p>
          <strong>Nicolas Wiegele</strong> — Dirigeant de Zélia —{' '}
          <a href="mailto:nicolas.wiegele@zelia.io">nicolas.wiegele@zelia.io</a>
        </p>
      </footer>
    </main>
  )
}
