import React, { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { PiArrowDown, PiArrowRight, PiCaretLeft, PiCaretRight, PiLockKey, PiPhone, PiThumbsUpFill, PiUser, PiUsersThree } from 'react-icons/pi'
import { schoolPortalAPI } from '../../lib/schoolPortalApi'
import { useSelectionActivity } from '../../lib/selectionActivity'
import SchoolPortalFilters, { CHANNEL_LABELS, ORIGIN_LABELS, STATUS_LABELS, formatSchoolLevel, leadName } from './SchoolPortalFilters'
import SchoolLeadDetail from './SchoolLeadDetail'
import SchoolPortalDialog from './SchoolPortalDialog'

const PAGE_SIZE = 50

function LeadFormations({ lead }) {
  const liked = lead.actions.filter((action) => action.choiceState === 'liked')
  const titles = [...new Set([...liked, ...lead.actions].map((action) => action.title).filter(Boolean))]
  if (!titles.length) return lead.formations_choisies_ecole || 'Formation non renseignée'
  return <div className="sp-lead-formations">
    <span>{titles[0]}</span>
    {liked.length > 0 && <span className="sp-badge sp-badge-liked"><PiThumbsUpFill aria-hidden="true" />Likée</span>}
    {titles.length > 1 && <span className="sp-cell-secondary">+{titles.length - 1} autre{titles.length > 2 ? 's' : ''}</span>}
  </div>
}

export default function SchoolPortalLeads() {
  const { company, api = schoolPortalAPI, readOnly = false } = useOutletContext()
  const [data, setData] = useState(null)
  const [filters, setFilters] = useState({})
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [selected, setSelected] = useState(null)
  const activity = useSelectionActivity(api.selectionActivity)
  const closeUnavailableLead = useCallback(() => {
    setSelected(null)
    setRevision((value) => value + 1)
  }, [])

  useEffect(() => { setLoading(true) }, [api, filters, offset, revision])
  useEffect(() => {
    let active = true
    api.getLeads({ ...filters, limit: PAGE_SIZE, offset }).then((response) => {
      if (!active) return
      if (offset && offset >= response.data.total) {
        setOffset(Math.max(0, Math.floor((response.data.total - 1) / PAGE_SIZE) * PAGE_SIZE))
        return
      }
      setData(response.data)
      setError('')
    }, (failure) => {
      if (active) { setData(null); setError(failure.response?.data?.message || 'Impossible de charger les leads.') }
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, filters, offset, revision, activity])

  async function mutate(action, success) {
    setSaving(true); setError(''); setMessage('')
    try { await action(); setRevision((value) => value + 1); setMessage(success) } catch (failure) {
      setError(failure.response?.data?.message || 'Impossible de terminer cette opération.')
    } finally { setSaving(false) }
  }

  async function exportCsv() {
    setSaving(true); setError('')
    try {
      const response = await api.exportLeadsCsv(filters)
      const url = URL.createObjectURL(new Blob([response.data], { type: 'text/csv;charset=utf-8;' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `leads-${company.id}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) { setError(failure.response?.data?.message || 'Impossible d’exporter les leads.') }
    finally { setSaving(false) }
  }

  const total = data?.total || 0
  return <>
    <div className="sp-page-head">
      <div><p className="sp-kicker">Relations étudiants</p><h1 className="sp-title">Leads</h1><p className="sp-subtitle">Vos futurs étudiants, leurs projets et les prochaines étapes.</p></div>
      <button type="button" className="sp-btn" disabled={saving || loading || !total} onClick={exportCsv}><PiArrowDown aria-hidden="true" />Exporter en CSV</button>
    </div>
    {error && <div className="sp-alert" role="alert">{error}<div className="sp-form-footer"><button className="sp-btn" onClick={() => setRevision((value) => value + 1)}>Réessayer</button></div></div>}
    {message && <p className="sp-alert sp-alert-success" role="status">{message}</p>}
    <SchoolPortalFilters value={filters} campuses={data?.campuses} leads onChange={(value) => { setFilters(value); setOffset(0); setSelected(null); setMessage('') }} />
    <section className="sp-card sp-card-flush" aria-label="Liste des leads" aria-busy={loading}>
      <div className="sp-results-head"><strong>{total} lead{total > 1 ? 's' : ''}</strong><span>Un dossier unique par élève</span></div>
      {!data && loading ? <p className="sp-empty" role="status">Chargement des leads…</p> : data && !data.leads.length ? <div className="sp-empty">
        <PiUsersThree aria-hidden="true" /><strong>Aucun lead pour ces filtres</strong><p>Essayez une autre recherche. Vérifiez également les rattachements du catalogue et les autorisations de partage.</p>
      </div> : data && <div className="sp-table-wrap"><table className="sp-table sp-leads-table">
        <thead><tr><th scope="col">Élève / contact</th><th scope="col">Formation / projet</th><th scope="col">Origine</th><th scope="col">Statut</th><th scope="col">Première demande</th><th scope="col"><span className="sp-muted">Dossier</span></th></tr></thead>
        <tbody>{data.leads.map((lead) => <tr key={lead.leadKey} className={lead.isHighlighted === true ? 'sp-lead-highlighted' : undefined}>
          <td><div className="sp-person"><span className="sp-avatar" aria-hidden="true">{lead.prenom || lead.nom ? `${lead.prenom?.slice(0, 1) || ''}${lead.nom?.slice(0, 1) || ''}` : <PiUser size={18} />}</span><div>
            <strong>{leadName(lead)}</strong>{lead.email && <span className="sp-cell-secondary">{lead.email}</span>}
            {lead.isActiveStudent && (readOnly && lead.isHighlighted
              ? <span className="sp-badge sp-badge-liked"><PiThumbsUpFill aria-hidden="true" />Super Actif</span>
              : <span className="sp-badge sp-badge-status-converti">Actif</span>)}
            {lead.wantsPartnerRecontact && <span className="sp-badge sp-badge-recontact"><PiPhone aria-hidden="true" /> Souhaite être recontacté</span>}
            {!lead.revealed && !lead.directProfileAccess && lead.canReveal !== false && !readOnly && <div className="sp-cell-actions"><button className="sp-btn sp-btn-sm" disabled={saving || loading} onClick={() => mutate(() => api.reveal(lead.leadKey), 'Contact révélé.')}><PiLockKey aria-hidden="true" />Révéler</button></div>}
          </div></div></td>
          <td data-label="Formation / projet"><LeadFormations lead={lead} /><span className="sp-cell-secondary">{formatSchoolLevel(lead.classe_actuelle) || 'Niveau non renseigné'} · {lead.budget || 'Budget non renseigné'}</span></td>
          <td data-label="Origine"><span className={`sp-badge sp-badge-${lead.origin}`}>{ORIGIN_LABELS[lead.origin] || ORIGIN_LABELS.unknown}</span><span className="sp-cell-secondary">{CHANNEL_LABELS[lead.source] || lead.source}</span></td>
          <td data-label="Suivi"><select className="sp-status-select" aria-label={`Statut de ${lead.prenom || leadName(lead)}`} disabled={readOnly || saving || loading} value={lead.status}
            onChange={(event) => mutate(() => api.updateLeadStatus(lead.leadKey, { status: event.target.value }), 'Statut enregistré.')}>
            {Object.entries(STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></td>
          <td data-label="Première demande">{new Date(lead.inscrit_le).toLocaleDateString('fr-FR')}</td>
          <td><button className="sp-btn sp-btn-sm" disabled={loading} onClick={() => setSelected(lead)}>Ouvrir le dossier<PiArrowRight aria-hidden="true" /></button></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    <div className="sp-pagination"><span>{total ? offset + 1 : 0}–{Math.min(offset + PAGE_SIZE, total)} / {total}</span><div className="sp-actions">
      <button className="sp-btn sp-btn-sm" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}><PiCaretLeft aria-hidden="true" />Précédent</button>
      <button className="sp-btn sp-btn-sm" disabled={loading || offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>Suivant<PiCaretRight aria-hidden="true" /></button>
    </div></div>
    <p className="sp-notice" style={{ marginTop: 24 }}><PiLockKey aria-hidden="true" />Les coordonnées non révélées restent masquées. Le dossier détaillé dépend de l’autorisation de partage de l’élève.</p>
    {selected && <SchoolPortalDialog title={selected.prenom ? `Dossier de ${selected.prenom}` : leadName(selected)} onClose={() => setSelected(null)}>
      <SchoolLeadDetail key={selected.leadKey} leadKey={selected.leadKey} initialLead={selected} api={api} readOnly={readOnly} onUpdated={() => setRevision((value) => value + 1)} onUnavailable={closeUnavailableLead} />
    </SchoolPortalDialog>}
  </>
}
