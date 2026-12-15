import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import SEO from '../components/SEO'
import { Container } from '../ui/Primitives.jsx'
import { formationsAPI } from '../lib/api'
import { trackSiteEvent } from '../lib/analytics.js'
import NotFound from './NotFound.jsx'
import './FormationPublic.css'
import {
  getFormationTitle,
  getDiplomaFamily,
  getStatusLabel,
  getInitials
} from '../lib/formationDisplay'
import {
  DIRECTORY_PAGE_SIZE, directoryCountLabel, directoryPage, directoryPages,
  directoryPath, directorySeo, directorySessionLabel, formationPath
} from '../lib/formationSeo.js'

function FormationCard({ formation }) {
  const title = getFormationTitle(formation)
  const statusLabel = getStatusLabel(formation.tc)
  const diplomaFamily = getDiplomaFamily(formation)
  const location = [formation.commune, formation.departement].filter(Boolean).join(', ')

  return (
    <Link to={formationPath(formation)} className="fp-result-card" onClick={() => trackSiteEvent('formation_selected', { formation_source: 'national' })}>
      <div className="fp-result-top">
        <div className="fp-result-monogram">
          {getInitials(formation.etab_nom || title)}
        </div>
        <div className="fp-result-badges">
          {formation.annee && <span className="fp-tag fp-tag--dark">Rentrée {formation.annee}</span>}
          {diplomaFamily && <span className="fp-tag fp-tag--dark">{diplomaFamily}</span>}
          {statusLabel && <span className="fp-tag">{statusLabel}</span>}
        </div>
      </div>
      <h3 className="fp-result-title">{title}</h3>
      <p className="fp-result-school">{formation.etab_nom || 'Établissement à préciser'}</p>
      {location && (
        <p className="fp-result-location"><i className="ph ph-map-pin" aria-hidden="true"></i>{location}</p>
      )}
      <span className="fp-result-cta">Voir la formation <i className="ph ph-arrow-right" aria-hidden="true"></i></span>
    </Link>
  )
}

export default function FormationsDirectory() {
  const { search } = useLocation()
  const page = directoryPage(search)
  if (!page) return <NotFound />
  return <DirectoryResults key={page} page={page} />
}

function DirectoryResults({ page }) {
  const pageOffset = (page - 1) * DIRECTORY_PAGE_SIZE
  const [initial] = useState(() => {
    const payload = document.getElementById('zelia-directory-data')
    if (!payload) return null
    const data = JSON.parse(payload.textContent)
    return data.offset === pageOffset ? data : null
  })
  const [q, setQ] = useState('')
  const [region, setRegion] = useState('')
  const [department, setDepartment] = useState('')
  const [year, setYear] = useState('')
  const [years, setYears] = useState(initial?.availableYears || [])
  const [items, setItems] = useState(initial?.formations || [])
  const [total, setTotal] = useState(initial?.total ?? null)
  const [offerCount, setOfferCount] = useState(initial?.offerCount)
  const [offset, setOffset] = useState(pageOffset + (initial?.formations.length || 0))
  const [loading, setLoading] = useState(!initial)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const requestId = useRef(0)
  const filtered = Boolean(q || region || department || year)
  const start = filtered ? 0 : pageOffset

  const runSearch = useCallback(async (nextOffset, append = false) => {
    const currentRequest = ++requestId.current
    if (append) setLoadingMore(true)
    else setLoading(true)
    setError('')

    let data = initial
    if (filtered || append || !initial) {
      const response = await formationsAPI.getAll({
        q: q || undefined,
        region: region || undefined,
        department: department || undefined,
        rentree: year || undefined,
        limit: DIRECTORY_PAGE_SIZE,
        offset: nextOffset
      }).catch(() => {
        if (currentRequest !== requestId.current) return
        trackSiteEvent('formation_search_failed', { formation_source: 'national', error_stage: 'search' })
        setError("La recherche n'a pas abouti. Réessaie avec d'autres critères.")
        if (!append) {
          setItems([])
          setTotal(null)
          setOfferCount(null)
        }
        setLoading(false)
        setLoadingMore(false)
      })
      if (!response || currentRequest !== requestId.current) return
      data = response.data
    }
    trackSiteEvent('formation_results_viewed', {
      formation_source: 'national', result_count: data.formations.length,
      has_query: Boolean(q.trim()), has_location: Boolean(region.trim() || department.trim()),
      action: append ? 'load_more' : 'search'
    })
    setItems((prev) => (append ? [...prev, ...data.formations] : data.formations))
    setTotal(data.total)
    setOfferCount(data.offerCount)
    if (data.availableYears) setYears(data.availableYears)
    setOffset(nextOffset + data.formations.length)
    setLoading(false)
    setLoadingMore(false)
  }, [q, region, department, year, filtered, initial])

  useEffect(() => {
    const timer = setTimeout(() => runSearch(start), q || region || department ? 450 : 0)
    return () => {
      clearTimeout(timer)
      requestId.current++
    }
  }, [runSearch, start, q, region, department])

  const hasMore = total != null && offset < total
  const pages = filtered ? [] : directoryPages(page, total)
  if (!filtered && !loading && total != null && page > 1 && !items.length) return <NotFound />

  return (
    <div className="fp-page">
      <SEO {...directorySeo(page)} />

      <header className="fp-hero fp-directory-hero">
        <Container className="container ui-enter">
          <div className="fp-directory-intro">
            <div>
              <nav className="fp-breadcrumb" aria-label="Fil d'Ariane">
                <Link to="/">Accueil</Link>
                <span className="sep">/</span>
                <span className="current">Formations</span>
              </nav>
              <h1>{directoryCountLabel(total)} <span className="fp-directory-title-mark">en France.</span></h1>
              <p>BTS, BUT, licences, écoles d&apos;ingénieurs, CPGE... Explore le catalogue complet des formations post-bac et trouve celle qui te correspond.</p>
              {!filtered && offerCount > 0 && <p>{directorySessionLabel(offerCount)}</p>}
            </div>
            <div className="fp-directory-art" aria-hidden="true">
              <span className="fp-directory-orbit" />
              <span className="fp-directory-art-card fp-directory-art-card--lime"><small>IUT</small><strong>BUT Informatique</strong></span>
              <span className="fp-directory-art-card fp-directory-art-card--pink"><small>École</small><strong>Bachelor Design</strong></span>
              <span className="fp-directory-art-card"><small>Lycée</small><strong>BTS Communication</strong></span>
              <span className="fp-directory-art-sticker">À toi de choisir</span>
            </div>
          </div>

          <div className="fp-search-bar">
            <input
              type="text"
              placeholder="Nom, école, code formation..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Rechercher une formation"
            />
            <input
              type="text"
              placeholder="Région"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              aria-label="Région"
            />
            <input
              type="text"
              placeholder="Département"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              aria-label="Département"
            />
            <select aria-label="Rentrée" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">Toutes les rentrées</option>
              {years.map((value) => <option key={value} value={value}>Rentrée {value}</option>)}
            </select>
            <button type="button" onClick={() => runSearch(start)} disabled={loading}>
              {loading ? <i className="ph ph-circle-notch fp-spin" aria-hidden="true"></i> : 'Rechercher'}
            </button>
          </div>
        </Container>
      </header>

      <main className="fp-directory-body">
        <Container className="container">
          {error && (
            <div className="fp-note" style={{ marginBottom: 24 }}>
              <i className="ph ph-warning" aria-hidden="true"></i>{error}
            </div>
          )}

          {loading ? (
            <div className="fp-skeleton-page" style={{ minHeight: '30vh' }}><div className="fp-spinner" /></div>
          ) : !items.length && error ? null : items.length === 0 ? (
            <div className="fp-empty" style={{ margin: '40px auto' }}>
              <h2>Aucune formation trouvée</h2>
              <p>Essaie d&apos;élargir ta recherche ou de modifier tes filtres.</p>
            </div>
          ) : (
            <>
              {total != null && (
                <p className="fp-directory-count">
                  {total.toLocaleString('fr-FR')} résultat{total === 1 ? '' : 's'}
                  {pages.length > 0 && ` · Page ${page} sur ${Math.ceil(total / DIRECTORY_PAGE_SIZE)}`}
                </p>
              )}
              <div className="fp-directory-grid">
                {items.map((item) => <FormationCard key={formationPath(item)} formation={item} />)}
              </div>
              {hasMore && (
                <div className="fp-load-more">
                  <button type="button" onClick={() => runSearch(offset, true)} disabled={loadingMore}>
                    {loadingMore ? 'Chargement...' : 'Charger plus de formations'}
                  </button>
                </div>
              )}
              {pages.length > 0 && (
                <nav className="fp-pagination" aria-label="Pages de formations">
                  {pages.map((n) => n === page
                    ? <span key={n} aria-current="page">{n}</span>
                    : <Link key={n} reloadDocument to={directoryPath(n)} aria-label={`Page ${n}`}>{n}</Link>
                  )}
                </nav>
              )}
            </>
          )}
        </Container>
      </main>
    </div>
  )
}
