import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { orientationAPI, usersAPI } from '../lib/api.js'
import { isPartnerFormation } from '../lib/adminSelections.js'
import { isSavedAnalysis, readAttempt } from '../lib/orientationAttempt.js'
import PersonaRevealCard from '../components/PersonaRevealCard.jsx'
import OrientationPersonalityAnalysis from '../components/OrientationPersonalityAnalysis.jsx'
import OrientationResultsFeedback from '../components/OrientationResultsFeedback.jsx'
import { readPersonalitySections } from '../lib/orientationPersonality.js'
import { withZeliaUtm } from '../lib/outboundUrl.js'
import './Results.css'

export default function Results() {
	const navigate = useNavigate()
	const [analysisData, setAnalysisData] = useState(null)
	const [orientationSelections, setOrientationSelections] = useState([])
	const [selectionReadError, setSelectionReadError] = useState(false)
	const [loading, setLoading] = useState(true)
	const [awaitingPreparation, setAwaitingPreparation] = useState(false)
	const [error, setError] = useState('')
	const [readIndex, setReadIndex] = useState(0)
	const [resultAttemptId, setResultAttemptId] = useState(null)

	useEffect(() => {
		let cancelled = false
		loadExistingResults(() => cancelled)
		return () => { cancelled = true }
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [readIndex])

	const hasUsableResultBlock = (data) => {
		if (!data || typeof data !== 'object') return false
		return Boolean(
			(data.personalityAnalysis && String(data.personalityAnalysis).trim()) ||
			(data.skillsAssessment && String(data.skillsAssessment).trim()) ||
			(Array.isArray(data.jobRecommendations) && data.jobRecommendations.length > 0) ||
			(Array.isArray(data.studyRecommendations) && data.studyRecommendations.length > 0)
		)
	}

	const hasUsableResults = (data) => {
		if (!data || typeof data !== 'object') return false
		return hasUsableResultBlock(Object.hasOwn(data, 'inscriptionResults') ? data.inscriptionResults : data)
	}

	const cleanCandidateText = (value, maxLength = 180) => {
		if (value === undefined || value === null) return ''
		const text = String(value).replace(/\s+/g, ' ').trim()
		if (!text) return ''
		return text.length > maxLength ? `${text.slice(0, maxLength - 1).trim()}...` : text
	}

	const firstText = (...values) => {
		for (const value of values) {
			const text = cleanCandidateText(value, 240)
			if (text) return text
		}
		return ''
	}

	const parseMaybeJson = (value) => {
		if (!value || typeof value !== 'string') return null
		try {
			return JSON.parse(value)
		} catch {
			return null
		}
	}

	const normalizeExtraInfoEntries = (response) => {
		if (Array.isArray(response?.data?.entries)) return response.data.entries
		if (Array.isArray(response?.data)) return response.data
		if (Array.isArray(response)) return response
		return []
	}

	const normalizeExternalHref = (value) => {
		const href = String(value || '').trim()
		if (!href) return ''
		if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href)) return href
		if (/^www\./i.test(href)) return `https://${href}`
		return ''
	}

	const normalizeOrientationSelection = (candidate, index) => {
		if (typeof candidate === 'string') {
			const title = cleanCandidateText(candidate)
			return title ? { id: `selection-${index}`, type: 'selection', typeLabel: 'Résultat', title, subtitle: '', description: '', tags: [], link: '', linkLabel: '' } : null
		}

		if (!candidate || typeof candidate !== 'object') return null

		const raw = candidate.raw && typeof candidate.raw === 'object' ? candidate.raw : {}
		const detail = candidate.detail && typeof candidate.detail === 'object' ? candidate.detail : {}
		const sourceTable = firstText(candidate.sourceTable, candidate.source_table, raw.sourceTable, raw.source_table).toLowerCase()
		const type = firstText(candidate.type, raw.type).toLowerCase()
		const isMetier = type === 'metier' || sourceTable.includes('metiers')
		const isFormation = !isMetier
		const partner = isFormation && isPartnerFormation({ ...candidate, sourceTable })
		if (isFormation && candidate.requestMoreInformation === false) return null
		const rawNm = Array.isArray(raw.nm) ? raw.nm.find(Boolean) : raw.nm
		const compactFormationTitle = isFormation && !detail.title && !rawNm && (!candidate.schoolName || candidate.schoolName === candidate.title) && candidate.subtitle
			? String(candidate.subtitle).split(' - ')[0]
			: ''

		const title = cleanCandidateText(firstText(
			detail.title,
			rawNm,
			candidate.formation_name,
			raw.formation_name,
			compactFormationTitle,
			candidate.title,
			candidate.name,
			raw.nmc,
			raw.intitule
		), 160)

		const subtitle = cleanCandidateText(firstText(
			detail.subtitle,
			compactFormationTitle ? candidate.title : '',
			candidate.subtitle,
			candidate.schoolName,
			candidate.school,
			raw.etab_nom,
			raw.school_name,
			candidate.city,
			raw.commune
		), 220)

		const tags = [
			...(Array.isArray(detail.tags) ? detail.tags : []),
			candidate.source,
			candidate.region,
			raw.region,
			isFormation && candidate.matchScore ? `${candidate.matchScore}% match` : ''
		]
			.map((tag) => cleanCandidateText(tag, 48))
			.filter(Boolean)
			.filter((tag, tagIndex, allTags) => allTags.findIndex((item) => item.toLowerCase() === tag.toLowerCase()) === tagIndex)
			.slice(0, 4)

		return {
			id: firstText(candidate.id, candidate.rawId, raw.id) || `selection-${index}`,
			type: isMetier ? 'metier' : 'formation',
			typeLabel: cleanCandidateText(detail.typeLabel || (isMetier ? 'Métier' : partner ? 'Formation partenaire' : 'Formation'), 60),
			highlightPartner: partner && (raw.highlight_in_results ?? candidate.highlight_in_results) !== false,
			title,
			subtitle,
			description: cleanCandidateText(detail.description || candidate.description || raw.description, 320),
			matchReason: cleanCandidateText(candidate.matchReason, 240),
			tags,
			link: normalizeExternalHref(detail.link || candidate.link || raw.etab_url || raw.fiche || raw.contact_urlpostulation),
			linkLabel: cleanCandidateText(detail.linkLabel || candidate.linkLabel || (isMetier ? 'Voir l’offre' : 'Voir la fiche'), 40)
		}
	}

	const normalizeOrientationSelections = (value) => {
		const parsed = Array.isArray(value) ? value : parseMaybeJson(value)
		const candidates = Array.isArray(parsed)
			? parsed
			: Array.isArray(parsed?.candidates)
				? parsed.candidates
				: []

		return candidates
			.map(normalizeOrientationSelection)
			.filter((candidate) => candidate && candidate.title)
	}

	const fetchOrientationSelections = async (attemptId) => {
		const response = await usersAPI.getExtraInfo({ timeout: 10000 })
		const entries = normalizeExtraInfoEntries(response)
		const finalEntry = entries.find((entry) => String(entry?.question_id || '').toLowerCase() === 'orientation_final_selection')
		const parsed = parseMaybeJson(finalEntry?.answer_text)
		const remoteCandidates = Array.isArray(parsed) ? parsed : parsed?.candidates
		if (finalEntry && !Array.isArray(remoteCandidates)) throw new Error('Invalid saved selection')

		return Array.isArray(remoteCandidates)
			? normalizeOrientationSelections(remoteCandidates.filter((candidate) => !attemptId || candidate?.attemptId === attemptId))
			: []
	}

	const loadExistingResults = async (cancelled) => {
		setLoading(true)
		setAwaitingPreparation(false)
		setError('')
		setSelectionReadError(false)
		setAnalysisData(null)
		setOrientationSelections([])
		setResultAttemptId(null)

		try {
			let { data } = await orientationAPI.getResults({ currentOrientation: true, optional: true })
			if (!cancelled()) setResultAttemptId(data?.attempt?.id || null)
			if (cancelled()) return
			if (data.attempt?.id) data = await readAttempt(orientationAPI, data.attempt.id, data)
			if (cancelled()) return
			if (data.attempt && (data.attempt.status !== 'saved' || !isSavedAnalysis(data.results?.inscriptionResults))) {
				if (data.attempt.status === 'submitted') setAwaitingPreparation(true)
				else setError('Ton bilan n’est pas disponible. Reprends le parcours pour vérifier sa préparation.')
				return
			}
			const stored = sanitizeResultsForDisplay(data.results)
			if (hasUsableResults(stored)) {
				setAnalysisData(stored)
				setLoading(false)
			}
			const selections = await fetchOrientationSelections(data.attempt?.id).catch((err) => {
				if (!hasUsableResults(stored) || err.response?.status === 401) throw err
				if (!cancelled()) setSelectionReadError(true)
				return []
			})
			if (!cancelled()) setOrientationSelections(selections)
		} catch (err) {
			if (!cancelled() && err.response?.status !== 404) setError(err.response?.status === 401
				? 'Utilisateur non authentifié' : 'Impossible de relire tes résultats pour le moment.')
		} finally {
			if (!cancelled()) setLoading(false)
		}
	}

	const looksLikeStudyTitle = (value) => {
		const text = (value || '').trim()
		if (!text) return false
		return /^(CAP|BTS|BUT|DUT|Licence|Bachelor|Master|Concours|Classe préparatoire|Prépa|École|Ecole|Baccalauréat|Bac pro|DN MADE|DEUST|DCG|DSCG)\b/i.test(text)
	}

	const normalizeStudyRecommendations = (studies) => {
		if (!Array.isArray(studies)) return []

		const normalized = []
		for (const study of studies) {
			const degree = (typeof study === 'string' ? study : study?.degree || study?.diploma || study?.title || '').trim()
			const type = (study?.type || study?.study_type || study?.label || '').trim()

			if (!degree) continue
			if (study.signalId || study.matchReason) {
				normalized.push({ degree, type, matchReason: cleanCandidateText(study.signalIds ? study.signalLabel : study.matchReason, 160) })
				continue
			}

			normalized.push({
				degree,
				type: looksLikeStudyTitle(type) ? '' : type
			})

			if (type && looksLikeStudyTitle(type)) {
				normalized.push({
					degree: type,
					type: ''
				})
			}
		}

		return normalized
			.filter((study, index, array) => array.findIndex((candidate) => candidate.degree === study.degree && candidate.type === study.type) === index)
			.slice(0, 6)
	}

	const normalizeSkillValues = (...values) => {
		return values
			.flatMap((value) => {
				if (Array.isArray(value)) return value
				if (typeof value === 'string') return value.split(/[;,•·]/)
				return []
			})
			.map((value) => cleanCandidateText(value, 54))
			.filter(Boolean)
			.filter((value, index, array) => array.findIndex((candidate) => candidate.toLowerCase() === value.toLowerCase()) === index)
			.slice(0, 5)
	}

	const normalizeJobRecommendation = (job) => {
		if (!job) return null

		const title = typeof job === 'string'
			? cleanCandidateText(job, 120)
			: cleanCandidateText(firstText(job.title, job.name, job.label, job.metier, job.intitule), 120)

		if (!title) return null

		return {
			title,
			matchReason: cleanCandidateText(job.signalLabel, 160),
			training: cleanCandidateText(job.training, 160),
			skills: typeof job === 'object'
				? normalizeSkillValues(job.skills, job.competences, job.tags, job.focus)
				: []
		}
	}

	const getFinalSelectionJobRecommendations = () => {
		return orientationSelections
			.filter((selection) => selection.type === 'metier')
			.map((selection) => normalizeJobRecommendation({
				title: selection.title,
				skills: selection.tags
			}))
			.filter(Boolean)
			.slice(0, 6)
	}

	const getFinalSelectionStudyRecommendations = () => {
		return orientationSelections
			.filter((selection) => selection.type === 'formation')
			.map((selection) => ({
				degree: cleanCandidateText(selection.title, 160),
				type: firstText(selection.description, selection.subtitle)
			}))
			.filter((study) => study.degree)
			.filter((study, index, array) => array.findIndex((candidate) => candidate.degree.toLowerCase() === study.degree.toLowerCase()) === index)
			.slice(0, 6)
	}

	const buildOrientationDisplayData = (data) => {
		if (!data) return data

		const finalJobs = getFinalSelectionJobRecommendations()
		const finalStudies = getFinalSelectionStudyRecommendations()
		const fallbackJobs = Array.isArray(data.jobRecommendations)
			? data.jobRecommendations.map(normalizeJobRecommendation).filter(Boolean).slice(0, 6)
			: []
		const fallbackStudies = normalizeStudyRecommendations(data.studyRecommendations)

		return {
			...data,
			jobRecommendations: finalJobs.length ? finalJobs : fallbackJobs,
			studyRecommendations: finalStudies.length ? finalStudies : fallbackStudies
		}
	}

	const sanitizeResultsForDisplay = (results) => {
		if (!results || typeof results !== 'object') return results
		const clone = { ...results }
		const isMbti = !clone.inscriptionResults && /\(([IE][NS][FT][JP])\)/i.test(clone.personalityType || '')
		if (Array.isArray(clone.jobRecommendations)) {
			// Filter out items that look like conversational preambles
			clone.jobRecommendations = clone.jobRecommendations.filter(job => {
				const title = (job?.title || '').trim()
				if (title.startsWith('Voici') || title.endsWith(':') || (title.length > 50 && title.toLowerCase().includes('recommandations'))) {
					return false
				}
				return true
			})
			clone.jobRecommendations = clone.jobRecommendations.slice(0, 6)
		} else {
			clone.jobRecommendations = []
		}

		if (Array.isArray(clone.studyRecommendations)) {
			clone.studyRecommendations = clone.studyRecommendations.filter(study => {
				const degree = (study?.degree || '').trim()
				if (degree.startsWith('Voici') || degree.endsWith(':') || (degree.length > 50 && degree.toLowerCase().includes('recommandations'))) {
					return false
				}
				return true
			})
			clone.studyRecommendations = normalizeStudyRecommendations(clone.studyRecommendations)
		} else {
			clone.studyRecommendations = []
		}

		if (isMbti) {
			// clone.skillsAssessment = null // Keep skillsAssessment for "Tes qualités"
			if (clone.personalityAnalysis && !readPersonalitySections(clone.personalityAnalysis).length) {
				clone.personalityAnalysis = ensureJobMentions(clone.personalityAnalysis, clone.jobRecommendations)
			}
		}
		if (clone.inscriptionResults && typeof clone.inscriptionResults === 'object') {
			const inscriptionJobs = Array.isArray(clone.inscriptionResults.jobRecommendations)
				? clone.inscriptionResults.jobRecommendations.slice(0, 6)
				: clone.inscriptionResults.jobRecommendations
			clone.inscriptionResults = {
				...clone.inscriptionResults,
				jobRecommendations: inscriptionJobs
			}
		}
		if (clone.mbtiResults && typeof clone.mbtiResults === 'object') {
			const mbtiJobs = Array.isArray(clone.mbtiResults.jobRecommendations)
				? clone.mbtiResults.jobRecommendations.slice(0, 6)
				: clone.mbtiResults.jobRecommendations
			clone.mbtiResults = {
				...clone.mbtiResults,
				jobRecommendations: mbtiJobs
			}
		}
		return clone
	}

	function ensureJobMentions(text, jobs) {
		if (!text || typeof text !== 'string' || !Array.isArray(jobs) || !jobs.length) return text || ''
		const titles = jobs
			.map((job) => (typeof job === 'string' ? job : job?.title || ''))
			.map((title) => title.trim())
			.filter(Boolean)
		if (!titles.length) return text
		const lower = text.toLowerCase()
		const missing = titles.filter((title) => !lower.includes(title.toLowerCase()))
		if (!missing.length) return text
		const list = formatJobList(missing.slice(0, 3))
		if (!list) return text
		return `${text.trim()}\n\nCes points se retrouvent dans des métiers comme ${list}.`
	}

	function formatJobList(titles) {
		const items = (titles || []).map((title) => title.trim()).filter(Boolean)
		if (!items.length) return ''
		if (items.length === 1) return items[0]
		if (items.length === 2) return `${items[0]} et ${items[1]}`
		return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`
	}

	const ResultsHeader = () => (
		<section className="results-card results-header">
			<div>
				<h1>Mes résultats</h1>
				<p>Ton bilan d'orientation, en un coup d'œil.</p>
			</div>
			<nav className="results-pill-nav" aria-label="Navigation rapide">
				<Link to="/app/outils" className="results-pill">
					<i className="ph ph-wrench" aria-hidden="true" />
					<span>Outils</span>
				</Link>
				<Link to="/app/formations" className="results-pill">
					<i className="ph ph-graduation-cap" aria-hidden="true" />
					<span>Formations</span>
				</Link>
				<Link to="/app" className="results-pill">
					<i className="ph ph-compass" aria-hidden="true" />
					<span>Conseiller</span>
				</Link>
			</nav>
		</section>
	)

	if (loading) {
		return (
			<div className="results-page ui-enter">
				<ResultsHeader />
				<div className="results-card results-state">
					<div className="results-spinner" />
					<p role="status">Recherche de ton bilan enregistré…</p>
				</div>
			</div>
		)
	}

	if (awaitingPreparation) {
		return (
			<div className="results-page ui-enter">
				<ResultsHeader />
				<div className="results-card results-state">
					<p role="status">Tes réponses sont enregistrées. Reprends le parcours pour préparer ton bilan.</p>
					<Link to="/orientation">Reprendre le parcours</Link>
				</div>
			</div>
		)
	}

	if (error) {
		return (
			<div className="results-page ui-enter">
				<ResultsHeader />
				<div className="results-card results-state">
					<i className="ph ph-warning-circle" aria-hidden="true" />
					<h3>Erreur</h3>
					<p>{error}</p>
					<button type="button" className="results-cta" onClick={() => setReadIndex((index) => index + 1)}>Relire le bilan</button>
					<Link to="/orientation">Reprendre le parcours</Link>
				</div>
			</div>
		)
	}

	if (!analysisData && orientationSelections.length === 0) {
		return (
			<div className="results-page ui-enter">
				<ResultsHeader />
				<div className="results-card results-state">
					<i className="ph ph-info" aria-hidden="true" />
					<h3>Aucun résultat disponible</h3>
					<p>Tu n'as pas encore de résultats enregistrés. Une fois le questionnaire complété, tes résultats apparaîtront ici.</p>
					<button type="button" className="results-cta" onClick={() => navigate('/orientation?nouveau=1')}>Commencer le parcours</button>
				</div>
			</div>
		)
	}

	const data = buildOrientationDisplayData(analysisData?.inscriptionResults || analysisData)
	const formations = orientationSelections.filter((selection) => selection.type !== 'metier')
	const metiers = orientationSelections.filter((selection) => selection.type === 'metier')
	const fallbackJobs = metiers.length ? [] : data?.jobRecommendations || []
	const fallbackStudies = formations.length ? [] : data?.studyRecommendations || []

	const renderSelections = (selections) => (
		<div className="results-selection-grid">
			{selections.map((selection) => (
				<div key={selection.id} className={`results-selection-card ${selection.type === 'metier' ? 'is-metier' : 'is-formation'}${selection.highlightPartner ? ' is-partner' : ''}`}>
					<div className="results-selection-top">
						<span className="results-selection-type">{selection.typeLabel}</span>
						{selection.link && (
							<a href={withZeliaUtm(selection.link)} target="_blank" rel="noreferrer" className="results-selection-link">{selection.linkLabel}</a>
						)}
					</div>
					<h3>{selection.title}</h3>
					{selection.subtitle && <p className="results-selection-subtitle">{selection.subtitle}</p>}
					{selection.description && <p className="results-selection-description">{selection.description}</p>}
					{selection.matchReason && <p className="results-selection-description">En lien avec : {selection.matchReason}</p>}
					{selection.tags.length > 0 && (
						<div className="results-selection-tags">
							{selection.tags.map((tag) => <span key={tag} className="results-selection-tag">{tag}</span>)}
						</div>
					)}
				</div>
			))}
		</div>
	)

	return (
		<div className="results-page ui-enter">
			<ResultsHeader />

			<PersonaRevealCard avatarUrl={analysisData?.avatarUrlBase} analysis={data} />
			{selectionReadError && <div className="results-card" role="alert">
				<p>Tes choix de formations n’ont pas pu être relus. Ils n’ont pas été modifiés.</p>
				<button type="button" className="results-cta" onClick={() => setReadIndex((index) => index + 1)}>Relire mes choix</button>
			</div>}

			{formations.length > 0 && (
				<section className="zelia-card bilan-card" aria-labelledby="app-results-formations">
					<div className="results-section-head">
						<div>
							<h2 className="bilan-section-title" id="app-results-formations">Tes formations validées</h2>
							<p>Ta sélection validée dans le parcours d'orientation.</p>
						</div>
						<div className="results-count-chips">
							<span className="results-chip results-chip-teal">{formations.length} formation{formations.length === 1 ? '' : 's'}</span>
						</div>
					</div>
					{renderSelections(formations)}
				</section>
			)}

			{fallbackStudies.length > 0 && (
				<section className="zelia-card bilan-card">
					<h2 className="bilan-section-title">Pistes d’études</h2>
					<div className="results-basic-grid">
						{fallbackStudies.map((study, index) => (
							<div key={index} className="results-basic-card is-teal">
								<h3>{study.degree}</h3>
								{study.matchReason && <p>En lien avec : {study.matchReason}</p>}
								{study.type && <p>{study.type}</p>}
							</div>
						))}
					</div>
				</section>
			)}

			<OrientationPersonalityAnalysis headingId="app-results-personality" analysis={data?.personalityAnalysis} skills={data?.skillsAssessment} />

			{(metiers.length > 0 || fallbackJobs.length > 0) && (
				<section className="zelia-card bilan-card">
					<h2 className="bilan-section-title">Des métiers qui pourraient te plaire</h2>
					{metiers.length > 0 ? renderSelections(metiers) : <div className="results-basic-grid">
						{fallbackJobs.map((job, index) => (
							<div key={index} className="results-basic-card is-orange">
								<h3>{job.title}</h3>
								{job.matchReason && <p>En lien avec : {job.matchReason}</p>}
								{job.matchReason && job.training && <p>Piste d’études : {job.training}</p>}
								{(job.skills || []).length > 0 && (
									<ul>{job.skills.map((s, i) => <li key={i}>{s}</li>)}</ul>
								)}
							</div>
						))}
					</div>}
				</section>
			)}

			<OrientationResultsFeedback attemptId={resultAttemptId} />
		</div>
	)
}
