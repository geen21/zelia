import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import {
  buildFormationEditorialSummary,
  buildMapsSearchUrl,
  cleanBraceNote,
  getDiplomaFamily,
  getFormationSlug,
  getFormationTitle,
  getInitials,
  getStatusLabel,
  isApprentissage,
  parseFormationIdFromParam
} from '../../client/src/lib/formationDisplay.js'
import {
  DIRECTORY_PAGE_SIZE, directoryCountLabel, directoryPage, directoryPages, directoryPath,
  directorySeo, directorySessionLabel, formationHeading, formationPath, formationSeo, intakeLinks, requestedIntake
} from '../../client/src/lib/formationSeo.js'
import { normalizeExternalHttpUrl, withZeliaUtm } from '../../client/src/lib/outboundUrl.js'
import { canonicalFormationColumns, canonicalUrlsEnabled } from './formationCanonical.js'
import {
  PUBLIC_FORMATION_COLUMNS,
  deduplicateFormationRows,
  fetchCanonicalFormationRows,
  fetchDirectorySessions,
  fetchPublicFormation,
  queryWithRetry,
  withLatestSession
} from './formationSeoIndex.js'
import { withFormationDisplayFields } from './slug.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_DIST_DIR = resolve(__dirname, '..', '..', 'client', 'dist')
const ORIGIN = 'https://zelia.io'
const SITE_NAME = 'Zelia'
const LOCALE = 'fr_FR'
const DEFAULT_IMAGE = `${ORIGIN}/assets/images/logo-dark.png`
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATA_CACHE_TTL_MS = 15 * 60 * 1000
const DATA_CACHE_MAX_ENTRIES = 2000

function escHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function renderPublicShellHtml(content) {
  const year = new Date().getFullYear()
  return `<div class="zelia-ui zelia-ui--public" data-ui-surface="public">
  <div class="zelia-ui__public-content">
    <header class="public-header">
      <a class="public-header__skip" href="#zelia-public-content">Aller au contenu</a>
      <nav class="public-header__nav" aria-label="Navigation principale">
        <a href="/" class="public-header__logo" aria-label="Accueil Zélia"><img src="/static/images/logo-dark.png" alt="Zélia" width="581" height="188"></a>
        <button type="button" class="public-header__toggle" aria-expanded="false" aria-controls="public-header-menu" aria-label="Ouvrir le menu"><i class="ph ph-list" aria-hidden="true"></i></button>
        <div id="public-header-menu" class="public-header__links">
          <a href="/espace-ecoles" class="public-header__link">Écoles</a>
          <a href="/parents" class="public-header__link">Parents</a>
          <a href="/blog" class="public-header__link public-header__link--blog">Le blog</a>
          <a href="/metiers/" class="public-header__link">Métiers</a>
          <a href="/formations" class="public-header__link">Formations</a>
          <a href="/equipe" class="public-header__link">L'équipe</a>
          <a href="/login" class="public-header__link">Me connecter</a>
          <a href="/orientation" class="public-header__cta">Me découvrir <i class="ph ph-arrow-up-right" aria-hidden="true"></i></a>
        </div>
      </nav>
    </header>
    <div id="zelia-public-content" class="zelia-ui__public-main" tabindex="-1">${content}</div>
  </div>
  <footer class="public-footer">
    <div class="public-footer__container">
      <div class="public-footer__grid">
        <div class="public-footer__brand"><a href="/" aria-label="Accueil Zélia"><img src="/static/images/logo-dark.png" alt="Zélia" width="581" height="188"></a><p>Zélia t'aide à trouver les formations qui te correspondent et te met en relation directe avec les écoles adaptées à ton projet.</p></div>
        <div class="public-footer__column"><h2>Produit</h2><a href="/orientation">Commencer le parcours</a><a href="/metiers/">Métiers</a><a href="/formations">Formations</a><a href="/blog">Le blog</a><a href="/parents">Espace parents</a><a href="/equipe">L'équipe</a></div>
        <div class="public-footer__column"><h2>Établissements</h2><a href="/espace-ecoles">Devenir partenaire</a><a href="/espace-ecoles/connexion">Connexion école</a></div>
        <div class="public-footer__column"><h2>Légal</h2><a href="/legal/mentions-legales">Mentions légales</a><a href="/legal/conditions">CGU, CGV &amp; confidentialité</a><a href="mailto:nicolas.wiegele@zelia.io">Nous contacter</a></div>
      </div>
      <div class="public-footer__bottom">© ${year} Zélia. Tous droits réservés.</div>
    </div>
  </footer>
</div>`
}

export function injectFormationHead(templateHtml, {
  title,
  description,
  canonicalUrl,
  type = 'article',
  image,
  imageAlt,
  schema,
  noindex = false
}) {
  let out = templateHtml
  const resolvedImage = normalizeExternalHttpUrl(image) || DEFAULT_IMAGE

  out = out.replace(/<title>[^<]*<\/title>/, `<title>${escHtml(title)}</title>`)

  const descTag = `<meta name="description" content="${escHtml(description)}" data-rh="true" />`
  if (/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/.test(out)) {
    out = out.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, descTag)
  } else {
    out = out.replace('</head>', `    ${descTag}\n  </head>`)
  }

  if (canonicalUrl) {
    const canonicalTag = `<link rel="canonical" href="${escHtml(canonicalUrl)}" data-rh="true" />`
    if (/<link\s+rel="canonical"/.test(out)) {
      out = out.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/, canonicalTag)
    } else {
      out = out.replace('</head>', `    ${canonicalTag}\n  </head>`)
    }
  }

  if (noindex) {
    out = out.replace('</head>', '    <meta name="robots" content="noindex, nofollow" data-rh="true" />\n  </head>')
  }

  const ogTags = {
    'og:type': type,
    'og:title': title,
    'og:description': description,
    ...(canonicalUrl ? { 'og:url': canonicalUrl } : {}),
    'og:image': resolvedImage,
    'og:image:secure_url': resolvedImage,
    'og:image:alt': imageAlt || SITE_NAME,
    'og:site_name': SITE_NAME,
    'og:locale': LOCALE
  }
  for (const [prop, val] of Object.entries(ogTags)) {
    const tag = `<meta property="${prop}" content="${escHtml(val)}" data-rh="true" />`
    out = out.replace('</head>', `    ${tag}\n  </head>`)
  }

  const twitterTags = {
    'twitter:card': 'summary_large_image',
    'twitter:title': title,
    'twitter:description': description,
    ...(canonicalUrl ? { 'twitter:url': canonicalUrl } : {}),
    'twitter:image': resolvedImage,
    'twitter:image:alt': imageAlt || SITE_NAME
  }
  for (const [name, val] of Object.entries(twitterTags)) {
    const tag = `<meta name="${name}" content="${escHtml(val)}" data-rh="true" />`
    out = out.replace('</head>', `    ${tag}\n  </head>`)
  }

  if (schema) {
    const scriptTag = `<script type="application/ld+json" data-rh="true">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`
    out = out.replace('</head>', `    ${scriptTag}\n  </head>`)
  }

  return out
}

export function renderFormationBodyHtml(formation, related = []) {
  const title = formationHeading(formation)
  const years = intakeLinks(formation)
  const archive = formation.archive_year
  const yearLinks = years.map(({ year, current, path }) => current
    ? `<span aria-current="page">${escHtml(year)}</span>`
    : `<a href="${escHtml(path)}">${escHtml(year)}</a>`).join('')
  const initials = getInitials(formation.etab_nom || title)
  const statusLabel = getStatusLabel(formation.tc)
  const diplomaFamily = getDiplomaFamily(formation)
  const location = [formation.commune, formation.departement].filter(Boolean).join(', ')
  const apprentissage = isApprentissage(formation.app)
  const internat = cleanBraceNote(formation.int)
  const selection = cleanBraceNote(formation.aut)
  const filiere = Array.isArray(formation.fl) ? formation.fl.find(Boolean) : ''
  const modalites = Array.isArray(formation.tf) ? formation.tf.filter(Boolean) : []
  const summaryParagraphs = buildFormationEditorialSummary(formation)

  const etabUrl = normalizeExternalHttpUrl(formation.etab_url)
  const ficheUrl = normalizeExternalHttpUrl(formation.fiche)
  const datavizUrl = normalizeExternalHttpUrl(formation.dataviz)
  const facebookUrl = normalizeExternalHttpUrl(formation.facebook)
  const linkedinUrl = normalizeExternalHttpUrl(formation.linkedin)
  const youtubeUrl = normalizeExternalHttpUrl(formation.youtube)
  const imageUrl = normalizeExternalHttpUrl(formation.image)
  const mapsUrl = buildMapsSearchUrl(formation)
  const validEmail = formation.email && EMAIL_PATTERN.test(formation.email) ? formation.email : ''

  const badges = [
    statusLabel ? `<span class="fp-badge"><i class="ph ph-bank" aria-hidden="true"></i>${escHtml(statusLabel)}</span>` : '',
    diplomaFamily ? `<span class="fp-badge fp-badge--dark"><i class="ph ph-graduation-cap" aria-hidden="true"></i>${escHtml(diplomaFamily)}</span>` : '',
    apprentissage ? '<span class="fp-badge"><i class="ph ph-handshake" aria-hidden="true"></i>Alternance possible</span>' : '',
    formation.commune ? `<span class="fp-badge"><i class="ph ph-map-pin" aria-hidden="true"></i>${escHtml(formation.commune)}</span>` : ''
  ].filter(Boolean).join('')

  const externalLinks = [
    etabUrl ? `<a href="${escHtml(withZeliaUtm(etabUrl))}" target="_blank" rel="noopener noreferrer" class="fp-link-row"><i class="ph ph-globe" aria-hidden="true"></i>Site de l&#39;établissement<i class="ph ph-arrow-up-right ext" aria-hidden="true"></i></a>` : '',
    ficheUrl ? `<a href="${escHtml(withZeliaUtm(ficheUrl))}" target="_blank" rel="noopener noreferrer" class="fp-link-row"><i class="ph ph-file-text" aria-hidden="true"></i>Fiche officielle Parcoursup<i class="ph ph-arrow-up-right ext" aria-hidden="true"></i></a>` : '',
    datavizUrl ? `<a href="${escHtml(withZeliaUtm(datavizUrl))}" target="_blank" rel="noopener noreferrer" class="fp-link-row"><i class="ph ph-chart-bar" aria-hidden="true"></i>Statistiques d&#39;admission<i class="ph ph-arrow-up-right ext" aria-hidden="true"></i></a>` : '',
    mapsUrl ? `<a href="${escHtml(withZeliaUtm(mapsUrl))}" target="_blank" rel="noopener noreferrer" class="fp-link-row"><i class="ph ph-map-trifold" aria-hidden="true"></i>Voir sur la carte<i class="ph ph-arrow-up-right ext" aria-hidden="true"></i></a>` : ''
  ].filter(Boolean).join('')

  const relatedCards = related.map((item) => {
    const itemTitle = getFormationTitle(item)
    const itemSlug = getFormationSlug(item)
    const itemMeta = [item.etab_nom, item.commune].filter(Boolean).join(' · ')
    return `<a href="/formations/${escHtml(itemSlug)}" class="fp-mini-card ui-hover-lift"><div class="fp-mini-monogram">${escHtml(getInitials(item.etab_nom || itemTitle))}</div><div class="fp-mini-title">${escHtml(itemTitle)}</div><div class="fp-mini-meta"><i class="ph ph-map-pin" aria-hidden="true"></i>${escHtml(itemMeta)}</div></a>`
  }).join('')

  const hasContactCard = Boolean(imageUrl || formation.telephone || validEmail || facebookUrl || linkedinUrl || youtubeUrl)

  return `<div class="fp-page">
  <header class="fp-hero">
    <div class="ui-container container ui-enter">
      <nav class="fp-breadcrumb" aria-label="Fil d'Ariane">
        <a href="/">Accueil</a><span class="sep">/</span><a href="/formations">Formations</a><span class="sep">/</span><span class="current">${escHtml(title)}</span>
      </nav>
      <div class="fp-hero-top">
        <div class="fp-monogram" style="width:76px;height:76px;font-size:25.84px">${escHtml(initials)}</div>
        <div class="fp-hero-badges">${badges}</div>
      </div>
      <h1>${escHtml(title)}</h1>
      <p class="fp-hero-school"><i class="ph ph-buildings" aria-hidden="true"></i>${escHtml(formation.etab_nom || 'Établissement à préciser')}${location ? `<span class="dot">·</span>${escHtml(location)}` : ''}</p>
      ${years.length > 1 ? `<nav class="fp-intakes" aria-label="Rentrées Parcoursup"><strong>Rentrées</strong>${yearLinks}</nav>` : ''}
      ${archive ? `<p class="fp-note">Archive de la rentrée ${escHtml(archive)}. Les conditions d’admission et les coordonnées peuvent avoir changé.</p>` : ''}
      <div class="fp-hero-actions">
        ${archive
          ? `<a href="${escHtml(formationPath(formation, ''))}" class="fp-btn fp-btn--primary">Voir la rentrée ${escHtml(years[0].year)}</a>`
          : '<a href="#demande-informations" class="fp-btn fp-btn--primary"><i class="ph ph-envelope" aria-hidden="true"></i>Demande d’informations</a>'}
        ${ficheUrl ? `<a href="${escHtml(withZeliaUtm(ficheUrl))}" target="_blank" rel="noopener noreferrer" class="fp-btn fp-btn--ghost"><i class="ph ph-file-text" aria-hidden="true"></i>Voir la fiche Parcoursup</a>` : ''}
        <a href="/orientation" class="fp-btn fp-btn--ghost"><i class="ph ph-magic-wand" aria-hidden="true"></i>Est-ce fait pour moi ?</a>
      </div>
    </div>
  </header>
  <main class="fp-body">
    <div class="ui-container container">
      <div class="fp-grid">
        <div class="fp-main">
          <section class="fp-card">
            <h2><i class="ph ph-book-open-text" aria-hidden="true"></i>Présentation de la formation</h2>
            ${summaryParagraphs.map((p) => `<p>${escHtml(p)}</p>`).join('')}
          </section>
          <section class="fp-card">
            <h2><i class="ph ph-info" aria-hidden="true"></i>Informations clés</h2>
            <div class="fp-kv-grid">
              ${statusLabel ? `<div class="fp-kv"><div class="fp-kv-label"><i class="ph ph-bank" aria-hidden="true"></i>Statut</div><div class="fp-kv-value">${escHtml(statusLabel)}</div></div>` : ''}
              ${filiere ? `<div class="fp-kv"><div class="fp-kv-label"><i class="ph ph-stack" aria-hidden="true"></i>Filière</div><div class="fp-kv-value">${escHtml(filiere)}</div></div>` : ''}
              <div class="fp-kv"><div class="fp-kv-label"><i class="ph ph-handshake" aria-hidden="true"></i>Alternance</div><div class="fp-kv-value">${apprentissage ? 'Possible' : 'Non renseignée'}</div></div>
              ${formation.code_formation ? `<div class="fp-kv"><div class="fp-kv-label"><i class="ph ph-hash" aria-hidden="true"></i>Code formation</div><div class="fp-kv-value">${escHtml(formation.code_formation)}</div></div>` : ''}
              ${formation.annee ? `<div class="fp-kv"><div class="fp-kv-label"><i class="ph ph-calendar" aria-hidden="true"></i>Données</div><div class="fp-kv-value">Rentrée ${escHtml(formation.annee)}</div></div>` : ''}
            </div>
            ${modalites.length > 0 ? `<div class="fp-tag-row">${modalites.map((tag) => `<span class="fp-tag">${escHtml(tag)}</span>`).join('')}</div>` : ''}
            ${internat ? `<div class="fp-note" style="margin-top:16px"><i class="ph ph-moon-stars" aria-hidden="true"></i><span>${escHtml(internat)}</span></div>` : ''}
            ${selection ? `<div class="fp-note" style="margin-top:${internat ? 12 : 16}px"><i class="ph ph-seal-warning" aria-hidden="true"></i><span>${escHtml(selection)}</span></div>` : ''}
          </section>
          <section class="fp-card">
            <h2><i class="ph ph-buildings" aria-hidden="true"></i>Établissement</h2>
            <p><strong>${escHtml(formation.etab_nom || 'Établissement à préciser')}</strong>${location ? ` — ${escHtml(location)}${formation.region ? `, ${escHtml(formation.region)}` : ''}` : ''}</p>
            <div class="fp-links-list">${externalLinks}</div>
          </section>
          ${archive ? '' : `<section class="fp-card formation-info" id="demande-informations" aria-labelledby="formation-info-title">
            <h2 id="formation-info-title">Demande d’informations</h2>
            <p>Une question sur cette formation ? Écris à Zélia.</p>
            <form class="formation-info-fields" method="post" action="/api/formations/${escHtml(String(formation.id))}/request-info">
              <div class="formation-info-names">
                <label>Prénom<input name="firstName" required autocomplete="given-name" maxlength="80"></label>
                <label>Nom<input name="lastName" required autocomplete="family-name" maxlength="80"></label>
              </div>
              <label>Adresse e-mail<input name="email" type="email" required autocomplete="email" maxlength="254"></label>
              <label>Ta question (facultatif)<textarea name="message" rows="3" maxlength="2000"></textarea></label>
              <small>Sans ton accord, ta demande reste chez Zélia. Ton bilan d’orientation n’est pas joint.</small>
              <button type="submit" class="zelia-button">Envoyer ma demande</button>
            </form>
          </section>`}
        </div>
        <aside class="fp-aside">
          <div class="fp-card fp-cta-card">
            <h3>Pas sûr(e) que ce soit fait pour toi ?</h3>
            <p>Fais le test d&#39;orientation gratuit de Zélia et découvre les formations qui te correspondent vraiment.</p>
            <a href="/orientation" class="fp-btn fp-btn--primary"><i class="ph ph-sparkle" aria-hidden="true"></i>Lancer le test gratuit</a>
          </div>
          ${hasContactCard ? `<div class="fp-card"><h2><i class="ph ph-address-book" aria-hidden="true"></i>Contact</h2>${imageUrl ? `<div class="fp-contact-logo"><img src="${escHtml(imageUrl)}" alt="${escHtml(formation.etab_nom || 'Logo établissement')}" loading="lazy"></div>` : ''}<div class="fp-links-list">${formation.telephone ? `<a href="tel:${escHtml(formation.telephone)}" class="fp-link-row"><i class="ph ph-phone" aria-hidden="true"></i>${escHtml(formation.telephone)}</a>` : ''}${validEmail ? `<a href="mailto:${escHtml(validEmail)}" class="fp-link-row"><i class="ph ph-envelope" aria-hidden="true"></i>Contacter par email</a>` : ''}</div>${facebookUrl || linkedinUrl || youtubeUrl ? `<div class="fp-social-row">${facebookUrl ? `<a href="${escHtml(withZeliaUtm(facebookUrl))}" target="_blank" rel="noopener noreferrer" class="fp-social-btn" aria-label="Facebook"><i class="ph ph-facebook-logo" aria-hidden="true"></i></a>` : ''}${linkedinUrl ? `<a href="${escHtml(withZeliaUtm(linkedinUrl))}" target="_blank" rel="noopener noreferrer" class="fp-social-btn" aria-label="LinkedIn"><i class="ph ph-linkedin-logo" aria-hidden="true"></i></a>` : ''}${youtubeUrl ? `<a href="${escHtml(withZeliaUtm(youtubeUrl))}" target="_blank" rel="noopener noreferrer" class="fp-social-btn" aria-label="YouTube"><i class="ph ph-youtube-logo" aria-hidden="true"></i></a>` : ''}</div>` : ''}</div>` : ''}
          <div class="fp-card">
            <h2><i class="ph ph-map-pin" aria-hidden="true"></i>Localisation</h2>
            <p>${escHtml([formation.commune, formation.departement, formation.region].filter(Boolean).join(' · '))}</p>
            ${mapsUrl ? `<a href="${escHtml(withZeliaUtm(mapsUrl))}" target="_blank" rel="noopener noreferrer" class="fp-btn fp-btn--ghost" style="width:100%;justify-content:center"><i class="ph ph-map-trifold" aria-hidden="true"></i>Ouvrir dans Maps</a>` : ''}
          </div>
        </aside>
      </div>
      ${related.length > 0 ? `<section class="fp-related"><h2>Autres formations à ${escHtml(formation.etab_nom || '')}</h2><div class="fp-related-grid">${relatedCards}</div></section>` : ''}
    </div>
  </main>
</div>`
}

function renderNotFoundBodyHtml() {
  return renderPublicShellHtml('<div class="fp-page"><div class="fp-empty"><h1>Formation introuvable</h1><p>Cette formation n&#39;existe pas ou a été retirée. Explore les autres formations disponibles.</p><a href="/formations" class="fp-btn fp-btn--primary">Voir toutes les formations</a></div></div>')
}

function renderPage(template, seo, content, dataId, data) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c')
  return injectFormationHead(template, { ...seo, canonicalUrl: seo.url }).replace(
    '<div id="root"></div>',
    () => `<div id="root">${renderPublicShellHtml(content)}</div><script type="application/json" id="${dataId}">${json}</script>`
  )
}

function renderDirectory(page, { formations, total, offerCount }) {
  const cards = formations.map((row) => {
    const location = [row.commune, row.departement].filter(Boolean).join(', ')
    return `<a class="fp-result-card" href="${escHtml(formationPath(row))}">
      <span class="fp-tag fp-tag--dark">Rentrée ${escHtml(row.annee)}</span>
      <h3 class="fp-result-title">${escHtml(row.title)}</h3>
      <p class="fp-result-school">${escHtml(row.etab_nom)}</p>
      <p class="fp-result-location">${escHtml(location)}</p>
      <span class="fp-result-cta">Voir la formation</span>
    </a>`
  }).join('')
  const pages = directoryPages(page, total).map((n) => n === page
    ? `<span aria-current="page">${n}</span>`
    : `<a href="${directoryPath(n)}" aria-label="Page ${n}">${n}</a>`
  ).join(' ')
  return `<div class="fp-page">
    <header class="fp-hero fp-directory-hero"><div class="ui-container container">
      <h1>${directoryCountLabel(total)} <span class="fp-directory-title-mark">en France.</span></h1>
      <p>${directorySessionLabel(offerCount)}</p>
    </div></header>
    <main class="fp-directory-body"><div class="ui-container container">
      <p class="fp-directory-count">Page ${page} sur ${Math.ceil(total / DIRECTORY_PAGE_SIZE)}</p>
      <div class="fp-directory-grid">${cards}</div>
      ${pages ? `<nav class="fp-pagination" aria-label="Pages de formations">${pages}</nav>` : ''}
    </div></main>
  </div>`
}

export function createFormationSsrRouter({
  db,
  seoIndex = null,
  distDir = DEFAULT_DIST_DIR,
  templateHtml: fixedTemplateHtml = null,
  now = Date.now
}) {
  const router = express.Router()
  let templateCache = { html: null, mtimeMs: 0 }
  const dataCache = new Map()

  function getTemplateHtml() {
    if (fixedTemplateHtml) return fixedTemplateHtml
    const indexPath = resolve(distDir, 'index.html')
    if (!existsSync(indexPath)) {
      return '<!doctype html><html lang="fr"><head><meta charset="UTF-8" /><title>Zelia</title></head><body><div id="root"></div></body></html>'
    }
    const stat = statSync(indexPath)
    if (!templateCache.html || templateCache.mtimeMs !== stat.mtimeMs) {
      templateCache = { html: readFileSync(indexPath, 'utf8'), mtimeMs: stat.mtimeMs }
    }
    return templateCache.html
  }

  async function fetchRelatedFormations(schoolName, excludeId) {
    if (!schoolName) return []
    const { data, error } = await queryWithRetry(() => db
      .from('formation_france')
      .select(canonicalFormationColumns(PUBLIC_FORMATION_COLUMNS))
      .eq('etab_nom', schoolName)
      .order('annee', { ascending: false, nullsFirst: false })
      .order('id', { ascending: true })
      .limit(40)
    )
    if (error) {
      console.error('Related formations unavailable:', error.message)
      return []
    }
    if (!data?.length) return []
    const snapshot = seoIndex?.peekSnapshot() ?? await seoIndex?.getSnapshot()
    const related = new Map()
    for (const item of deduplicateFormationRows(data)) {
      const id = String(item.id)
      const anchor = snapshot?.canonicalByRowId.get(id) ?? id
      if (anchor === String(excludeId)) continue
      if (snapshot && (!snapshot.canonicalIdSet.has(anchor) || (snapshot.latestByCanonical.get(anchor) ?? anchor) !== id)) continue
      related.set(anchor, item)
      if (related.size === 6) break
    }
    const ids = [...related.keys()].filter((id) => String(related.get(id).id) !== id)
    if (ids.length) {
      const anchors = await fetchCanonicalFormationRows(db, ids)
      for (const anchor of anchors) {
        const id = String(anchor.id)
        related.set(id, withLatestSession(anchor, related.get(id)))
      }
    }
    return [...related.values()].map(withFormationDisplayFields)
  }

  function sendHtml(res, status, html, cacheControl) {
    res.removeHeader('Content-Security-Policy')
    res.status(status)
    res.set('Content-Type', 'text/html; charset=UTF-8')
    if (cacheControl) res.set('Cache-Control', cacheControl)
    res.send(html)
  }

  function unavailable(res, error) {
    console.error('Formation SSR error:', error)
    res.set('Retry-After', '60')
    return sendHtml(res, 503, '<!doctype html><html lang="fr"><head><meta charset="UTF-8" /><title>Service temporairement indisponible - Zelia</title></head><body><p>Service temporairement indisponible.</p></body></html>', 'no-store')
  }

  router.get('/formations', async (req, res) => {
    try {
      const search = new URL(req.originalUrl, ORIGIN).searchParams
      const page = directoryPage(search)
      if (page === 1 && search.has('page')) return res.redirect(301, `${ORIGIN}/formations`)
      const snapshot = await seoIndex.getSnapshot()
      const { sessions, sessionCount, availableYears } = snapshot
      if (!sessions.length) throw new Error('Empty formation catalogue')
      if (!page || page > Math.ceil(sessionCount / DIRECTORY_PAGE_SIZE)) {
        return sendHtml(res, 404, '<!doctype html><html lang="fr"><head><meta charset="UTF-8"><meta name="robots" content="noindex"><title>Page introuvable - Zélia</title></head><body><h1>Page introuvable</h1><a href="/formations">Voir les formations</a></body></html>', 'no-store')
      }
      const offset = (page - 1) * DIRECTORY_PAGE_SIZE
      const entries = sessions.slice(offset, offset + DIRECTORY_PAGE_SIZE)
      const rows = await fetchDirectorySessions(db, entries, 'id,nmc,nm,fl,tc,etab_nom,commune,departement,etab_uai,gta,annee')
      const data = {
        formations: rows.map(withFormationDisplayFields), total: sessionCount, sessionCount, offset,
        offerCount: snapshot.canonicalIds.length, availableYears
      }
      const html = renderPage(getTemplateHtml(), directorySeo(page), renderDirectory(page, data), 'zelia-directory-data', data)
      return sendHtml(res, 200, html, 'public, max-age=300')
    } catch (error) {
      return unavailable(res, error)
    }
  })

  router.get('/formations/:slug', async (req, res) => {
    try {
      const requestedSlug = String(req.params.slug || '').trim()
      const id = parseFormationIdFromParam(requestedSlug)
      const year = requestedIntake(new URL(req.originalUrl, ORIGIN).searchParams)
      const template = getTemplateHtml()

      const cacheKey = `${id}:${year}`
      const cached = dataCache.get(cacheKey)
      let resolvedPayload = cached && now() - cached.at < DATA_CACHE_TTL_MS ? cached.payload : null

      if (!resolvedPayload) {
        const result = id && year !== null && await fetchPublicFormation(db, seoIndex, id, year)
        if (!result) {
          const html = injectFormationHead(template, {
            title: 'Formation introuvable - Zelia',
            description: "Cette formation n'est plus disponible sur Zelia.",
            canonicalUrl: '',
            noindex: true
          }).replace('<div id="root"></div>', () => `<div id="root">${renderNotFoundBodyHtml()}</div>`)
          return sendHtml(res, 404, html, 'no-store')
        }

        const { requested, canonical } = result
        const formation = { ...withFormationDisplayFields(canonical), session_years: result.sessionYears }
        const related = canonical === requested && !formation.archive_year
          ? await fetchRelatedFormations(formation.etab_nom, formation.id)
          : []

        resolvedPayload = {
          requestedId: String(requested.id),
          canonicalId: String(formation.id),
          formation,
          related
        }

        if (dataCache.size >= DATA_CACHE_MAX_ENTRIES) {
          const oldestKey = dataCache.keys().next().value
          if (oldestKey !== undefined) dataCache.delete(oldestKey)
        }
        dataCache.set(cacheKey, { payload: resolvedPayload, at: now() })
      }

      const { formation, related, canonicalId, requestedId } = resolvedPayload
      const seo = formationSeo(formation)
      if (canonicalId !== requestedId || req.path.endsWith('/') || (year && !formation.archive_year) ||
          (!canonicalUrlsEnabled() && requestedSlug !== formation.slug)) {
        res.set('Cache-Control', 'public, max-age=3600')
        return res.redirect(301, seo.url)
      }

      const fullHtml = renderPage(template, {
        ...seo,
        image: formation.image,
        imageAlt: formation.etab_nom || getFormationTitle(formation)
      }, renderFormationBodyHtml(formation, related), 'zelia-formation-data', { formation, related })

      return sendHtml(res, 200, fullHtml, 'public, max-age=300, stale-while-revalidate=3600')
    } catch (error) {
      return unavailable(res, error)
    }
  })

  return router
}
