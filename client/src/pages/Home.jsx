import React, { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FiArrowRight, FiCheck, FiShare2 } from 'react-icons/fi'
import SEO from '../components/SEO'
import { Container } from '../ui/Primitives.jsx'
import BlogCover from './blog/BlogCover'
import { latestEditorialCards } from './blog/blogPostCards.js'
import { HOME_SEO_DESCRIPTION, HOME_SEO_TITLE, ZELIA_HERO_MASCOT_MOBILE_SRC, ZELIA_HERO_MASCOT_SRC, ZELIA_MASCOT_SRC } from '../lib/brandAssets.js'
import { trackSiteEvent } from '../lib/analytics.js'
import './blog/blog-editorial.css'
import './Home.css'

const HomePersonaPreview = lazy(() => import('../components/HomePersonaPreview.jsx'))

const examples = [
  ['Lycée agricole', 'BTSA Productions animales', 'lime'],
  ['CFA', 'BTS Systèmes constructifs bois', 'white'],
  ['IUT', 'BUT Génie civil', 'white'],
  ['Lycée', 'BTS Électrotechnique', 'pink'],
  ['École', 'Bachelor Sport', 'white'],
  ['Lycée maritime', 'BTSA Aquaculture', 'lime'],
  ['Lycée', 'BTS MCO', 'pink'],
  ['École d’art', 'DN MADE Graphisme', 'white'],
  ['Université', 'Licence Géographie', 'white']
]

const comparisons = [
  ['Te fait chercher seul, 40 onglets ouverts', 'Elle trouve des pistes, toi tu tries'],
  ['« Tu veux faire quoi plus tard ? »', 'Je commence par ce que tu aimes'],
  ['Te noie sous les fiches', 'Tu reçois une sélection à explorer'],
  ['Te laisse attendre des réponses', 'Tu choisis les partenaires qui peuvent te rappeler']
]

const outcomes = [
  ['Ta carte de profil', 'Je te révèle ta personnalité et tes points forts.'],
  ['Des idées de métiers', 'Les études et les métiers qui te correspondent.'],
  ['Les écoles viennent à toi', 'zélia te présente des formations selon ton profil et là où tu veux étudier.'],
  ['C’est toi qui choisis', 'Parmi les formations proposées, tu décides quelles écoles partenaires peuvent te contacter.']
]

const faqs = [
  { q: 'Vous vendez mes données ?', a: 'Non. Aimer une formation ne transmet rien. C’est toi qui confirmes ta demande avant que tes coordonnées facultatives soient transmises aux partenaires que tu as choisis.' },
  { q: 'C’est vraiment gratuit ?', a: 'Oui. Le test, ta carte, ton analyse de personnalité et les pistes de métiers et de formations sont gratuits.' },
  { q: 'Combien d’écoles peuvent me contacter ?', a: 'Tu choisis les écoles partenaires que tu souhaites solliciter. Tu peux n’en choisir aucune. Une sélection ne garantit pas qu’une école t’appellera.' },
  { q: 'Pourquoi créer un compte ?', a: 'Pour retrouver ton bilan et tes choix. Tu peux renseigner ton téléphone à l’inscription, mais ce champ reste facultatif.' },
  { q: 'Je suis déjà en études, ça marche pour moi ?', a: 'Oui. Le parcours t’aide aussi à faire le point sur ce que tu aimes et à explorer une autre voie.' },
  { q: 'Vous êtes un établissement ?', a: 'L’espace écoles explique comment devenir partenaire et recevoir les demandes des élèves qui ont choisi vos formations.' }
]

function MascotScene() {
  return (
    <div className="zelia-home-avatar-scene">
      <div className="home-orbit" aria-hidden="true" />
      <picture className="zelia-home-avatar-frame">
        <source media="(max-width: 600px)" srcSet={ZELIA_HERO_MASCOT_MOBILE_SRC} type="image/webp" />
        <source srcSet={ZELIA_HERO_MASCOT_SRC} type="image/webp" />
        <img className="zelia-home-avatar" src={ZELIA_MASCOT_SRC} alt="La mascotte zélia, aux cheveux violets et aux lunettes rondes"
          width="420" height="520" fetchpriority="high" />
      </picture>
      <div className="home-orbit-cards" aria-hidden="true">
        {examples.map(([kind, title, tone]) => (
          <div className={`home-orbit-card home-orbit-card--${tone}`} key={title}><small>{kind}</small><strong>{title}</strong></div>
        ))}
      </div>
    </div>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const location = useLocation()
  const heroRef = useRef(null)
  const finalRef = useRef(null)
  const personaRef = useRef(null)
  const [shareStatus, setShareStatus] = useState('')
  const [showMobileCta, setShowMobileCta] = useState(false)
  const [showPersona, setShowPersona] = useState(false)

  const shareLanding = async () => {
    const shareData = {
      title: 'zélia',
      text: 'Découvre zélia pour mieux te connaître et préparer sereinement ton futur.',
      url: window.location.href
    }

    setShareStatus('')
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share(shareData)
        trackSiteEvent('share', { content_type: 'home', method: 'native' })
        setShareStatus('Merci de faire découvrir zélia !')
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`)
        trackSiteEvent('share', { content_type: 'home', method: 'clipboard' })
        setShareStatus('Lien copié ! À toi de le partager.')
      } else {
        window.prompt('Copie ce lien pour le partager :', shareData.url)
      }
    } catch (shareError) {
      if (shareError?.name !== 'AbortError') {
        console.warn('Landing share failed', shareError)
        setShareStatus("Le partage n'a pas fonctionné. Tu peux copier l'adresse de cette page.")
      }
    }
  }

  useEffect(() => {
    let active = true
    ;(async () => {
      const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''))
      if (hashParams.get('access_token')) {
        navigate(`/auth/callback${location.hash}`, { replace: true })
        return
      }

      const storedToken = localStorage.getItem('supabase_auth_token') || localStorage.getItem('token')
      const hasSupabaseStorage = Object.keys(localStorage).some((key) => key.startsWith('sb-') && key.endsWith('-auth-token'))
      if (!storedToken && !hasSupabaseStorage) return

      let sessionToken
      try {
        const { supabase } = await import('../lib/supabase')
        const { data, error } = await supabase.auth.getSession()
        if (error) throw error
        sessionToken = data.session?.access_token
      } catch (error) {
        console.warn('Landing session check failed', error)
      }
      if (!active) return
      if (storedToken || sessionToken) {
        if (sessionToken) localStorage.setItem('supabase_auth_token', sessionToken)
        navigate('/app', { replace: true })
      }
    })()
    return () => { active = false }
  }, [location.hash, navigate])

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setShowPersona(true)
        observer.disconnect()
      }
    }, { rootMargin: '400px 0px' })
    observer.observe(personaRef.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const hero = heroRef.current
    const final = finalRef.current
    const mobile = window.matchMedia('(max-width: 600px)')
    let visible = false
    const update = () => {
      const next = mobile.matches && hero.getBoundingClientRect().bottom <= 0 && final.getBoundingClientRect().top >= window.innerHeight
      if (next === visible) return
      visible = next
      setShowMobileCta(next)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [])

  return (
    <div className="zelia-home">
      <SEO title={HOME_SEO_TITLE} description={HOME_SEO_DESCRIPTION} url="https://zelia.io/" />
      <main id="landing-content" tabIndex={-1}>
        <section className="home-band home-hero" ref={heroRef} aria-labelledby="landing-title">
          <Container className="zelia-home-container home-split ui-enter">
            <div className="home-copy">
              <h1 id="landing-title">Avec zélia, ce sont les <span>écoles qui viennent à toi.</span></h1>
              <p>Fini de galérer à chercher la bonne formation. Tu fais le test, je te révèle ton profil et je te présente les écoles qui te correspondent. Toi, tu choisis.</p>
              <ul className="home-proof" aria-label="Les repères du parcours">
                <li>Environ 5 minutes</li><li>20 questions + 6 préférences</li><li>100 % gratuit</li>
              </ul>
              <Link to="/orientation?nouveau=1" className="zelia-button zelia-button--lime home-hero-cta">Commencer ! <FiArrowRight aria-hidden="true" /></Link>
            </div>
            <MascotScene />
          </Container>
        </section>

        <div className="home-ribbon">
          <Container as="ul" className="zelia-home-container"><li>Les formations viennent à toi</li><li>BTS, BUT, licences et plus</li><li>Tu choisis qui te contacte</li></Container>
        </div>

        <section className="home-band home-dark" id="systeme" aria-labelledby="home-systeme-title">
          <Container className="zelia-home-container home-split">
            <div className="home-copy">
              <h2 id="home-systeme-title">T’es pas perdu. <span>C’est le système qui est mal foutu.</span></h2>
              <p>Le système te demande de choisir ta voie avec des flyers plein les mains, des fiches interminables et des écoles qui ne répondent pas toujours. Ce n’est pas à toi de tout démêler.</p>
            </div>
            <table className="home-comparison">
              <caption className="home-visually-hidden">Le parcours habituel et le parcours zélia</caption>
              <thead><tr><th scope="col">Le système</th><th scope="col">Avec zélia</th></tr></thead>
              <tbody>{comparisons.map(([before, after]) => <tr key={before}><td>{before}</td><td>{after}</td></tr>)}</tbody>
            </table>
          </Container>
        </section>

        <section className="home-band" id="comment" aria-labelledby="home-how-title">
          <Container className="zelia-home-container">
            <div className="home-copy">
              <h2 id="home-how-title">Comment ça marche</h2>
              <p>Avant, tu cherchais les écoles. <strong>Maintenant, ce sont elles qui te trouvent.</strong></p>
            </div>
            <div className="home-how">
              <div className="zelia-card home-how-questions ui-enter">
                <h3>Réponds à 20 questions</h3>
                <p>zélia apprend à te connaître avec un quiz rapide et sans prise de tête. Ensuite, tu indiques tes préférences pour la suite.</p>
                <blockquote>« Je préfère démonter un objet plutôt que lire sa notice. »</blockquote>
                <p>Pas de bonne réponse, juste la tienne.</p>
              </div>
              <FiArrowRight className="home-how-arrow" aria-hidden="true" />
              <div className="zelia-card home-how-results ui-enter">
                <h3>Découvre ton profil</h3>
                <dl>{outcomes.map(([label, detail]) => <div key={label}><dt><FiCheck aria-hidden="true" />{label}</dt><dd>{detail}</dd></div>)}</dl>
              </div>
            </div>
          </Container>
        </section>

        <section className="home-band home-violet" id="choix" aria-labelledby="home-choice-title">
          <Container className="zelia-home-container">
            <div className="home-copy">
              <h2 id="home-choice-title">Tu choisis qui peut te contacter.</h2>
              <p>Mettre un cœur à une formation ne transmet rien. Tu gardes la main jusqu’à la confirmation.</p>
            </div>
            <div className="home-pair">
              <article className="zelia-card home-contact-card ui-hover-lift">
                <h3>Les écoles partenaires, si tu dis oui</h3>
                <p>Si tu valides au moins une offre partenaire, tu peux laisser ton numéro aux écoles choisies pour qu’elles te rappellent.</p>
              </article>
              <article className="zelia-card home-contact-card ui-hover-lift">
                <h3>Les autres formations, à explorer</h3>
                <p>Retrouve les pistes du catalogue dans ton bilan. Tu confirmes ensuite les écoles que tu souhaites solliciter.</p>
              </article>
            </div>
          </Container>
        </section>

        <section className="home-band" id="carte" aria-labelledby="home-persona-title">
          <Container className="zelia-home-container home-split">
            <div className="home-copy">
              <h2 id="home-persona-title">Et toi, c’est quoi ta carte zélia ?</h2>
              <p>Ton profil prend la forme d’une carte avec tes points forts et les domaines qui peuvent te plaire. Garde-la pour toi ou partage-la.</p>
              <Link to="/orientation?nouveau=1" className="zelia-button zelia-button--lime">Découvrir ma carte <FiArrowRight aria-hidden="true" /></Link>
            </div>
            <div className="home-persona" ref={personaRef}>
              <p className="home-persona-label">Exemple de carte dans le bilan</p>
              {showPersona && (
                <Suspense fallback={<p role="status">Chargement de la carte…</p>}>
                  <HomePersonaPreview />
                </Suspense>
              )}
            </div>
          </Container>
        </section>

        <section className="home-band home-lime" id="reorientation" aria-labelledby="home-reorientation-title">
          <Container className="zelia-home-container home-inline">
            <div className="home-copy">
              <h2 id="home-reorientation-title">Changer de voie, c’est une info. Pas un échec.</h2>
              <p>Ta licence ou ton BTS ne te ressemble pas ? Tu peux refaire le point et explorer d’autres formations.</p>
            </div>
            <Link to="/orientation?nouveau=1" className="zelia-button">Je me réoriente <FiArrowRight aria-hidden="true" /></Link>
          </Container>
        </section>

        <section className="home-band zelia-home-blog" id="blog" aria-labelledby="landing-blog-title">
          <Container className="zelia-home-container">
            <div className="home-inline home-section-heading">
              <div className="home-copy"><h2 id="landing-blog-title">Le système, expliqué cash.</h2><p>Des repères pour comprendre l’orientation sans te perdre dans les détails.</p></div>
              <Link to="/blog" className="zelia-button zelia-button--secondary">Voir tous les articles <FiArrowRight aria-hidden="true" /></Link>
            </div>
            <div className="zelia-home-blog-grid">
              {latestEditorialCards.map((post) => (
                <article key={post.slug} className="zelia-home-blog-card ui-hover-lift" style={{ '--accent': post.accent, '--accent-soft': post.accentSoft }}>
                  <Link to={`/blog/${post.slug}`} aria-labelledby={`landing-post-${post.slug}`}>
                    <BlogCover post={post} />
                    <div className="zelia-home-blog-body">
                      <h3 id={`landing-post-${post.slug}`}>{post.title}</h3>
                      <span className="zelia-home-blog-meta">{post.readingTime} de lecture <FiArrowRight aria-hidden="true" /></span>
                    </div>
                  </Link>
                </article>
              ))}
            </div>
          </Container>
        </section>

        <section className="home-band home-audiences" aria-label="Parents et établissements">
          <Container className="zelia-home-container home-pair">
            <article className="zelia-card home-audience home-audience--parents ui-hover-lift">
              <h2>Vous voulez aider sans que ça finisse en dispute au dîner ?</h2>
              <p>Une formation pas à pas pour accompagner votre enfant au lycée.</p>
              <Link to="/parents" className="zelia-button zelia-button--secondary">Découvrir la formation parents</Link>
            </article>
            <article className="zelia-card home-audience home-audience--schools ui-hover-lift">
              <h2>Arrêtez de chercher des candidats. Faites-vous trouver.</h2>
              <p>Recevez les demandes des élèves qui ont choisi vos formations et accepté d’être recontactés.</p>
              <Link to="/espace-ecoles" className="zelia-button zelia-button--secondary">Devenir école partenaire</Link>
            </article>
          </Container>
        </section>

        <section className="home-band home-faq" id="faq" aria-labelledby="landing-faq-title">
          <Container className="zelia-home-container">
            <h2 id="landing-faq-title">Ce que tout le monde demande</h2>
            {faqs.map(({ q, a }) => (
              <details className="home-faq-item" key={q}>
                <summary>{q}</summary>
                <p>{a}{q === 'Vous êtes un établissement ?' && <> <Link to="/espace-ecoles">Accéder à l’espace écoles</Link>.</>}</p>
              </details>
            ))}
          </Container>
        </section>

        <section className="home-band home-dark home-final" ref={finalRef} aria-labelledby="home-final-title">
          <Container className="zelia-home-container home-copy">
            <h2 id="home-final-title">Arrête de chercher. <span>Fais-toi trouver.</span></h2>
            <p>Un parcours gratuit pour y voir plus clair et des formations à explorer à ton rythme.</p>
            <div className="home-actions">
              <Link to="/orientation?nouveau=1" className="zelia-button zelia-button--lime">Je commence maintenant <FiArrowRight aria-hidden="true" /></Link>
              <button type="button" onClick={shareLanding} className="zelia-button zelia-button--secondary"><FiShare2 aria-hidden="true" />Partager à un proche</button>
            </div>
            <p className="home-share-status" role="status">{shareStatus}</p>
          </Container>
        </section>
      </main>
      {showMobileCta && <div className="home-mobile-cta"><Link to="/orientation?nouveau=1" className="zelia-button zelia-button--lime">Commencer ! <FiArrowRight aria-hidden="true" /></Link></div>}
    </div>
  )
}
