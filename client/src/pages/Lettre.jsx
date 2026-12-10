import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { letterAPI, usersAPI } from '../lib/api'
import './Lettre.css'

export default function Lettre(){
	const [type, setType] = useState('metier') // 'metier' | 'formation'
	const [query, setQuery] = useState('')
	const [selected, setSelected] = useState(null) // {id,label,type}
	const [suggestions, setSuggestions] = useState([])
	const [open, setOpen] = useState(false)
	const [style, setStyle] = useState('sobre')
	const [letter, setLetter] = useState('')
	const [loading, setLoading] = useState(false)
	const [error, setError] = useState('')
	const debounceRef = useRef(null)
	const listRef = useRef(null)

	useEffect(() => {
		if (!query || query.length < 2) {
			setSuggestions([])
			return
		}
		if (debounceRef.current) clearTimeout(debounceRef.current)
		debounceRef.current = setTimeout(async () => {
			try {
				const { data } = await letterAPI.suggest({ q: query, type })
				setSuggestions(data.items || [])
				setOpen(true)
			} catch (e) {
				setSuggestions([])
			}
		}, 250)
		return () => debounceRef.current && clearTimeout(debounceRef.current)
	}, [query, type])

	function onPick(item){
		setSelected(item)
		setQuery(item.label)
		setOpen(false)
	}

	async function generate(){
		setLoading(true)
		setLetter('')
		setError('')
		try {
			const payload = selected ? { selection: selected, style } : { style }
			// backward compatibility if user typed without picking
			if (!selected && query) {
				if (type === 'metier') payload.emploi_selection = query
				else payload.formation_selection = query
			}
			const { data } = await letterAPI.generate(payload)
			setLetter(data.letter)
			await usersAPI.saveExtraInfo([
				{
					question_id: 'lettre_generated',
					question_text: 'Lettre de motivation générée',
					answer_text: JSON.stringify({ target: selected?.label || query || '', type, generatedAt: new Date().toISOString() })
				}
			])
		} catch (e) {
			console.error('Letter generation or completion save failed', e)
			setError("Impossible de générer ou d'enregistrer ta lettre. Réessaie.")
		} finally {
			setLoading(false)
		}
	}

	function copyToClipboard(){
		if (!letter) return
		navigator.clipboard?.writeText(letter)
	}

	function downloadPDF(){
		if (!letter) return
		// Simple text-to-pdf fallback using browser print
		const w = window.open('', '_blank')
		w.document.write(`<pre style="white-space: pre-wrap; font-family: serif;">${letter.replace(/</g,'&lt;')}</pre>`) // basic escape
		w.document.close()
		w.focus()
		w.print()
		w.close()
	}

	return (
		<div className="lettre-tool ui-enter">
			{/* Form */}
			<div className="tool-panel lettre-card">
				<div className="lettre-form-grid">
					<div className="lettre-target">
						<label htmlFor="letter-target">Ta cible</label>
						<div className="lettre-toggle-group" aria-label="Type de cible">
							<button type="button" aria-pressed={type === 'metier'} className={`lettre-toggle ${type==='metier' ? 'is-active' : ''}`} onClick={() => { setType('metier'); setSelected(null); }}>Métier</button>
							<button type="button" aria-pressed={type === 'formation'} className={`lettre-toggle ${type==='formation' ? 'is-active' : ''}`} onClick={() => { setType('formation'); setSelected(null); }}>Formation</button>
						</div>
						<input
							id="letter-target"
							className="lettre-input"
							value={query}
							onChange={e => { setQuery(e.target.value); setSelected(null); }}
							placeholder={type==='metier' ? 'ex: Développeur web' : 'ex: BUT Informatique'}
						/>
						{open && suggestions.length > 0 && (
							<div ref={listRef} className="lettre-suggestions">
								{suggestions.map(item => (
									<button type="button" key={`${item.type}-${item.id}`} className="lettre-suggestion" onClick={() => onPick(item)}>
										<strong>{item.label}</strong>
										<small>{item.type==='metier'?'Métier':'Formation'}</small>
									</button>
								))}
							</div>
						)}
					</div>
					<div className="lettre-field">
						<label htmlFor="letter-style">Ton style</label>
						<select id="letter-style" className="lettre-input" value={style} onChange={e => setStyle(e.target.value)}>
							<option value="sobre">Sobre</option>
							<option value="enthousiaste">Enthousiaste</option>
							<option value="professionnel">Professionnel</option>
						</select>
					</div>
					<div className="lettre-submit">
						<button className="lettre-generate" onClick={generate} disabled={loading || (!selected && !query)}>
							{loading ? 'On génère...' : 'Générer'}
						</button>
					</div>
					{error && <p className="tool-error lettre-form-error" role="alert">{error}</p>}
				</div>
			</div>

			{/* Result */}
			<div className="tool-panel lettre-card">
				{loading ? (
					<div className="lettre-loading" role="status">
						<div className="lettre-dots"><span /><span /><span /></div>
						<p>Ta lettre est en train de prendre forme...</p>
					</div>
				) : letter ? (
					<div className="lettre-output">
						<h3>Ta lettre de motivation</h3>
						<div className="lettre-result">
							{letter}
						</div>
						<div className="lettre-result-actions">
							<button className="lettre-action-btn" onClick={copyToClipboard}>Copier</button>
							<button className="lettre-action-btn" onClick={downloadPDF}>Télécharger PDF</button>
							{!error && <Link to="/app" className="tool-primary">Retour à l'accueil</Link>}
						</div>
					</div>
				) : (
					<div className="lettre-empty">
						<div aria-hidden="true">📝</div>
						<p>Cherche un métier ou une formation, choisis ton style, puis clique sur Générer pour créer ta lettre de motivation personnalisée.</p>
					</div>
				)}
			</div>
		</div>
	)
}
