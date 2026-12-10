import React, { useEffect, useRef, useState, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../lib/supabase'
import apiClient from '../lib/api'
import { withZeliaUtm } from '../lib/outboundUrl.js'
import './Emplois.css'

export default function Emplois(){
	const [q, setQ] = useState('')
	const [typecontrat, setTypecontrat] = useState('')
	const [alternance, setAlternance] = useState('')
	const [page, setPage] = useState(1)
	const [items, setItems] = useState([])
	const [total, setTotal] = useState(0)
	const [hasMore, setHasMore] = useState(true)
	const [selected, setSelected] = useState([]) // stores row unique keys
	const [openMenuId, setOpenMenuId] = useState(null) // stores row unique key
	const [mapPoint, setMapPoint] = useState(null) // { lat: number, lon: number, title }
	const [loading, setLoading] = useState(false)
	const [recommendedOnly, setRecommendedOnly] = useState(false)
	// page size derived from toggle; no separate state needed
	const [jobRecs, setJobRecs] = useState(null) // [{title, skills:[]}, ...]
	const [recoLoading, setRecoLoading] = useState(false)
	const mapDialogRef = useRef(null)
	const mapTriggerRef = useRef(null)

	useEffect(() => {
		const dialog = mapDialogRef.current
		if (!mapPoint || !dialog) return
		mapTriggerRef.current = document.activeElement
		if (!dialog.open) dialog.showModal()
		return () => {
			if (dialog.open) dialog.close()
			mapTriggerRef.current?.focus?.()
		}
	}, [mapPoint])
	// Helpers
	const sanitizeValue = (v) => {
		if (v === null || v === undefined) return undefined
		const s = String(v).trim()
		if (!s) return undefined
		const lower = s.toLowerCase()
		if (lower === 'nan' || lower === 'null' || lower === 'undefined') return undefined
		return s
	}

	const getRowKey = (it, idx) => {
		const urlOrigine = sanitizeValue(it.origine_offre_url_origine ?? it.origineoffre_urlorigine)
		const urlPostulation = sanitizeValue(it.contact_url_postulation ?? it.contact_urlpostulation)
		const rome = sanitizeValue(it.romecode)
		const id = sanitizeValue(it.id) ?? `row-${idx}`
		const base = [id, urlOrigine, urlPostulation, rome].filter(Boolean).join('|')
		return base || `row-${idx}`
	}

	async function load(p = page){
		const effectivePageSize = recommendedOnly ? 50 : 20
		setLoading(true)
		try {
			// Use the same RPC function as Level 9 (search_metiers)
			const { data, error } = await supabase.rpc('search_metiers', {
				search_term: q || null,
				p_typecontrat: typecontrat || null,
				p_alternance: alternance === 'true' ? true : (alternance === 'false' ? false : null),
				p_location: null, // Emplois.jsx doesn't seem to have a location filter input in the state shown
				p_limit: effectivePageSize,
				p_offset: (p - 1) * effectivePageSize
			})

			if (error) throw error

			const items = data || []
			setItems(items)
			// RPC doesn't return total/has_more, but we can infer hasMore if full page returned
			setHasMore(items.length === effectivePageSize)
			if (p === 1 && items.length < effectivePageSize) setTotal(items.length) // partial guess
			// Note: 'total' count is not returned by optimal RPC. 
			// We can preserve old total if we have it, or set to a placeholder if needed.
			setPage(p)
			setSelected([])
			setOpenMenuId(null)
		} catch (err) {
            console.error('Job search error', err)
            setItems([])
        } finally {
			setLoading(false)
		}
	}

	// Fetch current user's recommendations (jobs)
	async function ensureJobRecommendations(){
		if (jobRecs) return
		setRecoLoading(true)
		try{
			const { data } = await apiClient.get('/analysis/my-results')
			const recs = data?.results?.jobRecommendations
			if (Array.isArray(recs)) setJobRecs(recs)
		} catch(err) {
			// silently ignore if results not available yet (404)
		} finally {
			setRecoLoading(false)
		}
	}

	// Text normalization utility
	const normalize = (s) => {
		if (!s) return ''
		return String(s)
			.toLowerCase()
			.normalize('NFD')
			.replace(/\p{Diacritic}+/gu,'')
			.replace(/[^a-z0-9\s]/g,' ')
			.replace(/\s+/g,' ')
			.trim()
	}

	// Naive tokenizer with simple plural trimming (helps "techniques" ~ "technique")
	const tokens = (s) => {
		const base = normalize(s)
		if (!base) return []
		return base
			.split(' ')
			.filter(Boolean)
			.map(t => t.endsWith('s') ? t.slice(0, -1) : t)
	}

	// Token set Jaccard similarity
	const jaccard = (aStr, bStr) => {
		const a = new Set(tokens(aStr))
		const b = new Set(tokens(bStr))
		if (a.size===0 || b.size===0) return 0
		let inter = 0
		a.forEach(t=>{ if (b.has(t)) inter++ })
		return inter / (a.size + b.size - inter)
	}

	// Score a job item against recommendations
	const scoreJobItem = (it) => {
		if (!Array.isArray(jobRecs) || jobRecs.length===0) return 0
		const title = sanitizeValue(it.intitule)
		const rome = sanitizeValue(it.romecode)
		const baseText = [title, rome].filter(Boolean).join(' ')
		let best = 0
		for (const rec of jobRecs){
			const titleSim = jaccard(baseText, rec.title)
			let skillsBoost = 0
			if (Array.isArray(rec.skills)){
				for (const sk of rec.skills){
					const s = jaccard(baseText, sk)
					// weight each skill lightly
					skillsBoost = Math.max(skillsBoost, s)
				}
			}
			const score = titleSim*0.8 + skillsBoost*0.2
			if (score>best) best = score
		}
		return best
	}

    const clientSideFilteredItems = items;

	// Debounce every search trigger and fetch recommendations before filtering by them.
	useEffect(() => {
		let cancelled = false
		const timer = setTimeout(async () => {
			if (recommendedOnly) await ensureJobRecommendations()
			if (!cancelled) await load(1)
		}, 600)
		return () => {
			cancelled = true
			clearTimeout(timer)
		}
	}, [q, typecontrat, alternance, recommendedOnly])

	const allChecked = items.length>0 && selected.length === items.length
	const toggleAll = () => {
		setSelected(allChecked ? [] : items.map((it, idx)=>getRowKey(it, idx)))
	}
	const toggleOne = (rowKey) => {
		setSelected(prev => prev.includes(rowKey) ? prev.filter(x=>x!==rowKey) : [...prev, rowKey])
	}

	// Compute filtered view when recommendedOnly is enabled
	const displayItems = React.useMemo(()=>{
		if (!recommendedOnly || recoLoading || !Array.isArray(jobRecs) || jobRecs.length===0) return clientSideFilteredItems
		return clientSideFilteredItems
			.map(it=>({ it, score: scoreJobItem(it) }))
			.filter(x=>x.score >= 0.1)
			.sort((a,b)=>b.score-a.score)
			.map(x=>x.it)
	}, [clientSideFilteredItems, recommendedOnly, jobRecs, recoLoading, scoreJobItem])

	const onToggleRecommended = () => {
		setRecommendedOnly(prev => !prev)
	}

	return (
		<div className="zelia-jobs ui-enter">
			<header className="zelia-page-intro">
				<h1>Métiers</h1>
				<p>Offres et fiches métiers</p>
			</header>

			{/* Filters */}
			<section className="zelia-card jobs-filter-card" aria-label="Filtres des offres">
				<div className="jobs-filters">
					<div className="jobs-field">
						<label htmlFor="job-search">Recherche</label>
						<div className="zelia-search-field">
							<i className="ph ph-magnifying-glass" aria-hidden="true"></i>
							<input id="job-search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Intitulé, secteur, code ROME..." />
						</div>
					</div>
					<div className="jobs-field">
						<label htmlFor="job-contract">Type de contrat</label>
						<input id="job-contract" value={typecontrat} onChange={e=>setTypecontrat(e.target.value)} placeholder="ex: CDI" />
					</div>
					<div className="jobs-field">
						<label htmlFor="job-alternance">Alternance</label>
						<select id="job-alternance" value={alternance} onChange={e=>setAlternance(e.target.value)}>
							<option value="">Tous</option>
							<option value="true">Oui</option>
							<option value="false">Non</option>
						</select>
					</div>
					<div className="jobs-filter-actions">
						<button
							className={`jobs-recommended${recommendedOnly ? ' is-active' : ''}`}
							onClick={onToggleRecommended}
							disabled={loading || recoLoading}
							title="Filtrer par recommandations"
							aria-pressed={recommendedOnly}
						>
							{recoLoading ? <i className="ph ph-circle-notch is-spinning" aria-hidden="true"></i> : <i className="ph ph-magic-wand jobs-wand" aria-hidden="true"></i>}
							<span>Pour moi</span>
						</button>
						<button className="zelia-button" disabled={loading} onClick={()=>load(1)}>
							{loading ? (<span className="jobs-button-loading"><i className="ph ph-circle-notch is-spinning" aria-hidden="true"></i>Chargement...</span>) : 'Rechercher'}
						</button>
					</div>
				</div>
			</section>

			{/* Table */}
			<div className="zelia-card zelia-card--flush jobs-results-card">
				<div className="jobs-table-wrap">
					<table className="jobs-table">
						<thead>
							<tr>
								<th className="jobs-check-cell"><input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Sélectionner toutes les offres" /></th>
								<th>Logo</th>
								<th>Intitulé</th>
								<th>Contrat</th>
								<th>Lieu</th>
								<th>Entreprise</th>
								<th className="jobs-actions-cell">Actions</th>
							</tr>
						</thead>
							<tbody>
								{loading && (
									<tr>
										<td colSpan={7} className="jobs-table-state">
											<span className="jobs-button-loading"><i className="ph ph-circle-notch is-spinning" aria-hidden="true"></i>Chargement des résultats…</span>
										</td>
									</tr>
								)}
								{displayItems.map((it, idx) => {
									// Data mapping with sanitation and fallbacks
									const logo = sanitizeValue(it.entreprise_logo)
									const typecontratVal = it.type_contrat || it.typecontrat
									const lieu = it.lieu_travail_libelle || it.lieutravail_libelle || it.lieu
									const entreprise = it.entreprise_nom || it.entreprise
									const urlOrigine = sanitizeValue(it.origine_offre_url_origine || it.origineoffre_urlorigine)
									const urlPostulation = sanitizeValue(it.contact_url_postulation || it.contact_urlpostulation)
									const latRaw = sanitizeValue(it.lieu_travail_latitude ?? it.lieutravail_latitude)
									const lonRaw = sanitizeValue(it.lieu_travail_longitude ?? it.lieutravail_longitude)
									const latNum = latRaw !== undefined ? parseFloat(latRaw) : undefined
									const lonNum = lonRaw !== undefined ? parseFloat(lonRaw) : undefined
									const hasCoords = Number.isFinite(latNum) && Number.isFinite(lonNum)

									const rowKey = getRowKey(it, idx)
									return (
									<tr key={rowKey}>
										<td className="jobs-check-cell"><input type="checkbox" checked={selected.includes(rowKey)} onChange={()=>toggleOne(rowKey)} aria-label={`Sélectionner ${sanitizeValue(it.intitule) || 'cette offre'}`} /></td>
										<td>
											<img src={logo || "/static/images/logo-dark.png"} alt="" className="jobs-company-logo" onError={(e)=>{ e.currentTarget.onerror=null; e.currentTarget.src='/static/images/logo-dark.png' }} />
										</td>
										<td className="jobs-title-cell">{sanitizeValue(it.intitule) || 'Intitulé non renseigné'}</td>
										<td>{typecontratVal ? <span className="jobs-contract"><i className="ph ph-file-text" aria-hidden="true"></i>{typecontratVal}</span> : '-'}</td>
										<td>{(sanitizeValue(lieu)) || 'Lieu non renseigné'}</td>
										<td>
											<span className="jobs-company">
												<i className="ph ph-buildings" aria-hidden="true"></i>
												<span>{(sanitizeValue(entreprise)) || "Pas de nom d'entreprise"}</span>
											</span>
										</td>
										<td className="jobs-actions-cell">
											<button className="jobs-menu-trigger" aria-label="Actions" aria-expanded={openMenuId === rowKey} onClick={()=> setOpenMenuId(openMenuId===rowKey?null:rowKey)}>
												<i className="ph ph-dots-three-vertical" aria-hidden="true"></i>
											</button>
											{openMenuId===rowKey && (
												<div className="jobs-menu">
													<ul>
														{urlOrigine && (
															<li>
																<a href={withZeliaUtm(urlOrigine)} target="_blank" rel="noreferrer">
																	<i className="ph ph-arrow-up-right" aria-hidden="true"></i>
																	<span>Postuler (site d'origine)</span>
																</a>
															</li>
														)}
														{urlPostulation && (
															<li>
																<a href={withZeliaUtm(urlPostulation)} target="_blank" rel="noreferrer">
																	<i className="ph ph-paper-plane-tilt" aria-hidden="true"></i>
																	<span>Contacter</span>
																</a>
															</li>
														)}
														{hasCoords && (
															<li>
																<button type="button" onClick={()=> setMapPoint({ lat: latNum, lon: lonNum, title: it.intitule || entreprise || 'Localisation' })}>
																	<i className="ph ph-map-pin" aria-hidden="true"></i>
																	<span>Voir sur la carte</span>
																</button>
															</li>
														)}
													</ul>
												</div>
											)}
										</td>
									</tr>
									)
								})}
							{displayItems.length===0 && !loading && (
								<tr>
										<td className="jobs-table-state" colSpan={7}>Aucun résultat</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			</div>

		{/* Map Modal */}
		{mapPoint && createPortal(
			<dialog
				ref={mapDialogRef}
				className="jobs-modal-backdrop"
				aria-label={mapPoint.title}
				onCancel={(event) => {
					event.preventDefault()
					setMapPoint(null)
				}}
				onClick={(event) => {
					if (event.target === event.currentTarget) setMapPoint(null)
				}}
			>
				<div className="jobs-modal">
					<div className="jobs-modal-head">
						<h3>{mapPoint.title}</h3>
						<button type="button" onClick={()=>setMapPoint(null)} aria-label="Fermer" autoFocus>
							<i className="ph ph-x" aria-hidden="true"></i>
						</button>
					</div>
					<div>
						<iframe
							title="map"
							className="jobs-map"
							src={`https://www.openstreetmap.org/export/embed.html?bbox=${Number(mapPoint.lon)-0.05}%2C${Number(mapPoint.lat)-0.05}%2C${Number(mapPoint.lon)+0.05}%2C${Number(mapPoint.lat)+0.05}&layer=mapnik&marker=${mapPoint.lat}%2C${mapPoint.lon}`}
							allowFullScreen
						></iframe>
						<div className="jobs-modal-actions">
							<a className="zelia-button zelia-button--secondary" target="_blank" rel="noreferrer" href={withZeliaUtm(`https://www.openstreetmap.org/?mlat=${mapPoint.lat}&mlon=${mapPoint.lon}#map=12/${mapPoint.lat}/${mapPoint.lon}`)}>
								<i className="ph ph-arrow-up-right" aria-hidden="true"></i>
								<span>Ouvrir dans OpenStreetMap</span>
							</a>
						</div>
					</div>
				</div>
			</dialog>,
			document.querySelector('.zelia-ui') || document.body
		)}

			{/* Pagination */}
			<div className="jobs-pagination">
				<span>{displayItems.length} résultats{recommendedOnly ? ' (recommandés)' : ''}</span>
				<div>
					<button className="zelia-button zelia-button--secondary" disabled={page<=1} onClick={()=>load(page-1)}>Précédent</button>
					<button className="zelia-button" disabled={!hasMore} onClick={()=>load(page+1)}>Suivant</button>
				</div>
			</div>
		</div>
	)
}
