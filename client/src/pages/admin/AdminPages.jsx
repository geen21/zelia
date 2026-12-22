import React, { useCallback, useDeferredValue, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PiArrowClockwise, PiArrowSquareOut, PiMagnifyingGlass, PiCaretLeft, PiCaretRight, PiEye, PiPlus, PiThumbsDown, PiThumbsUpFill, PiVideoCamera } from 'react-icons/pi'
import { adminApi, adminError, adminSelectionActivity } from '../../lib/adminApi'
import { useSelectionActivity } from '../../lib/selectionActivity'
import { RecordPanel, EditForm, ConfirmAction } from './AdminControls'
import { formationHref, isPartnerFormation, recommendedFormations } from '../../lib/adminSelections'
import { googleMeetInvitationHref } from '../../lib/adminCallbacks'
import { withZeliaUtm } from '../../lib/outboundUrl.js'
import Chart from 'react-apexcharts'
import chartLocale from 'apexcharts/dist/locales/fr.json'
import AdminSchoolAccess, { PartnerDashboardLink, SchoolDashboardActions } from './AdminSchoolAccess'
import { DEPARTMENTS, getDepartmentCodes } from '../../lib/departments.js'
import { ORIENTATION_FEEDBACK_QUESTION_ID, orientationFeedbackLabel, parseOrientationFeedback } from '../../lib/orientationFeedback.js'

export const dateLabel = (value) => value ? new Date(value).toLocaleDateString('fr-FR') : '—'
export const nameLabel = (row) => [row.first_name,row.last_name].filter(Boolean).join(' ') || row.email || 'Sans nom'
const departmentLabel = (value) => {
  const codes = getDepartmentCodes(value)
  if (!codes.length) return Array.isArray(value) ? '—' : value || '—'
  return codes.map((code) => {
    const entry = DEPARTMENTS.find(([item]) => item === code)
    return entry ? `${entry[0]} — ${entry[1]}` : code
  }).join(' · ')
}

function uiToken(name) {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return `var(${name})`
  return window.getComputedStyle(document.documentElement).getPropertyValue(name).trim() || `var(${name})`
}

export function useAdminList(resource, params = {}) {
  const [state, setState] = useState({ items: [], total: 0, loading: true })
  const [revision, setRevision] = useState(0)
  const activity = useSelectionActivity(['/users', '/student-growth', '/selections'].includes(resource) && adminSelectionActivity)
  const paramsKey = JSON.stringify(params)
  useEffect(() => {
    setState((previous) => ({ ...previous, loading: true, error: '' }))
  }, [resource, paramsKey, revision])
  useEffect(() => {
    const controller = new AbortController()
    adminApi.get(resource, { params: JSON.parse(paramsKey), signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setState({ ...data, loading: false })
    }).catch((error) => { if (!controller.signal.aborted) setState({ items: [], total: 0, loading: false, error: adminError(error) }) })
    return () => controller.abort()
  }, [resource, paramsKey, revision, activity])
  return { ...state, reload: () => setRevision((previous) => previous + 1) }
}

export function Badge({ active, children }) {
  return <span className={`bo-badge${active ? ' bo-badge-active' : ''}`}>{children || (active ? 'Actif' : 'Non autorisé')}</span>
}

function StudentActivity({ student }) {
  if (student.account_type === 'school') return '—'
  if (student.is_super_active_student) {
    return <span className="bo-badge bo-badge-liked"><PiThumbsUpFill aria-hidden="true" />Super Actif</span>
  }
  return <Badge active={Boolean(student.is_active_student)}>{student.is_active_student ? 'Actif' : 'Non actif'}</Badge>
}

function FormationChoice({ item }) {
  const state = item.choice_state ?? (item.source === 'partner' ? 'request' : 'retained')
  if (state === 'liked') return <span className="bo-badge bo-badge-liked"><PiThumbsUpFill aria-hidden="true" />Likée</span>
  if (state === 'dismissed') return <span className="bo-badge bo-badge-dismissed"><PiThumbsDown aria-hidden="true" />Écartée</span>
  return <Badge active={state !== 'selected'}>{{ selected: 'Sélectionnée', retained: 'Retenue', request: 'Demande envoyée' }[state]}</Badge>
}

export function PageTitle({ title, children }) {
  return <div className="bo-page-heading"><h1>{title}</h1><div className="bo-actions">{children}</div></div>
}

export function DataTable({ title, resource, columns, params = {}, filters, actions, onView, onRowsChange, rowClassName, tableClassName = '', initialSearch = '', emptyText = 'Aucun résultat' }) {
  const [search, setSearch] = useState(initialSearch)
  const [offset, setOffset] = useState(0)
  const deferredSearch = useDeferredValue(search)
  const data = useAdminList(resource, { ...params, q: deferredSearch, limit: 50, offset })
  const paramsKey = JSON.stringify(params)
  useEffect(() => { setOffset(0) }, [deferredSearch, paramsKey])
  useEffect(() => {
    if (data.loading || data.error) return
    if (offset && offset >= data.total) setOffset(Math.max(0, Math.floor((data.total - 1) / 50) * 50))
    onRowsChange?.(data.items)
  }, [data.items, data.total, data.loading, data.error, offset, onRowsChange])
  return <>
    <PageTitle title={title}>{actions}</PageTitle>
    <div className="bo-toolbar"><label className="bo-search"><PiMagnifyingGlass aria-hidden="true" /><input aria-label={`Rechercher dans ${title.toLowerCase()}`} type="search" placeholder="Rechercher…" value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0) }} /></label>{filters}<button className="bo-icon" title="Actualiser" aria-label="Actualiser" disabled={data.loading} onClick={data.reload}><PiArrowClockwise /></button></div>
    {data.error && <p className="bo-error" role="alert">{data.error}</p>}
    <div className="bo-table-wrap" aria-busy={data.loading}><table className={`bo-table ${tableClassName}`}><thead><tr>{columns.map((column) => <th key={column.key} scope="col">{column.label}</th>)}{onView && <th scope="col"><span className="bo-sr-only">Fiche</span></th>}</tr></thead><tbody>
      {data.items.map((row) => <tr key={row.id} className={rowClassName?.(row)}>{columns.map((column) => <td key={column.key}>{column.render ? column.render(row) : row[column.key] ?? '—'}</td>)}{onView && <td><button className="bo-icon" title="Ouvrir la fiche" aria-label={`Ouvrir la fiche ${row.email || row.name || row.title || row.formation_name || row.id}`} onClick={() => onView(row, data.reload)}><PiEye /></button></td>}</tr>)}
      {!data.items.length && <tr><td className="bo-empty" colSpan={columns.length + Number(Boolean(onView))}>{data.loading ? 'Chargement…' : data.error ? 'Données indisponibles' : emptyText}</td></tr>}
    </tbody></table></div>
    <footer className="bo-pagination"><span>{data.total.toLocaleString('fr-FR')} résultat{data.total !== 1 ? 's' : ''}{data.total > 0 && ` · ${offset + 1}–${Math.min(offset + 50,data.total)}`}</span><div className="bo-actions"><button className="bo-icon" title="Page précédente" aria-label="Page précédente" disabled={!offset || data.loading} onClick={() => setOffset(Math.max(0,offset-50))}><PiCaretLeft /></button><button className="bo-icon" title="Page suivante" aria-label="Page suivante" disabled={offset + 50 >= data.total || data.loading} onClick={() => setOffset(offset+50)}><PiCaretRight /></button></div></footer>
  </>
}

const callbackStatuses = { open: 'Disponible', booked: 'Réservé', completed: 'Traité', cancelled: 'Annulé' }
const callbackDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' })
const contactStatuses = { new: 'Nouvelle', in_progress: 'En cours', completed: 'Traitée' }

function contactDelivery(row) {
  if (!row.from_form) return 'Demande historique'
  if (row.sharing_withdrawn_at) return 'Partage retiré'
  return row.recipient_company_id ? `Zélia et ${row.companies?.name || row.school_name}` : 'Zélia seule'
}

function callbackStatus(row) {
  return row.status === 'open' && Date.parse(row.starts_at) <= Date.now() ? 'Expiré' : callbackStatuses[row.status]
}

const studentName = (row) => [row.first_name, row.last_name].filter(Boolean).join(' ')

export function AdminFormationRequests() {
  const resource = '/formation-requests'
  const [selected, setSelected] = useState(null)
  const [status, setStatus] = useState('all')
  const [source, setSource] = useState('all')
  return <>
    <DataTable title="Demandes d’informations" resource={resource} params={{ status, source }} filters={<>
      <label>Traitement<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Tous</option>{Object.entries(contactStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Source<select value={source} onChange={(event) => setSource(event.target.value)}><option value="all">Toutes</option><option value="formation_france">Catalogue national</option><option value="ecoles_partenaires">Partenaires</option></select></label>
    </>} columns={[
      { key: 'created_at', label: 'Date', render: (row) => dateLabel(row.created_at) },
      { key: 'formation_title', label: 'Formation', render: (row) => <>{row.formation_title || 'Intitulé non renseigné'}<small className="bo-cell-detail">{row.school_name}</small></> },
      { key: 'email', label: 'Demandeur', render: (row) => <>{nameLabel(row)}<small className="bo-cell-detail">{row.email}</small></> },
      { key: 'recipient_company_id', label: 'Destinataire', render: contactDelivery },
      { key: 'status', label: 'Traitement', render: (row) => <Badge active={row.status === 'new'}>{contactStatuses[row.status]}</Badge> }
    ]} onView={(row, reload) => setSelected({ row, reload })} />
    {selected && <RecordPanel title="Demande d’informations" path={`${resource}/${selected.row.id}`} onClose={() => setSelected(null)}>{({ item }) => {
      const href = item.formation_source === 'ecoles_partenaires'
        ? `/app/ecoles-partenaires/${encodeURIComponent(item.formation_ref)}`
        : `/formations/${encodeURIComponent(item.formation_ref)}`
      const change = (next, reason) => adminApi.patch(`${resource}/${item.id}`, { status: next, reason })
      const done = () => { selected.reload(); setSelected(null) }
      return <>
        <dl className="bo-facts"><dt>Reçue le</dt><dd>{dateLabel(item.created_at)}</dd>
          <dt>Demandeur</dt><dd>{nameLabel(item)}<small className="bo-cell-detail">{item.email}</small></dd>
          <dt>Fiche d’origine</dt><dd><Link to={href}>{item.formation_title || 'Voir la formation'}</Link> <small className="bo-cell-detail">{item.school_name}</small></dd>
          <dt>Destinataire</dt><dd>{contactDelivery(item)}</dd>
          <dt>Suivi</dt><dd>{contactStatuses[item.status]}</dd>
          <dt>Message</dt><dd className="bo-analysis">{item.message || 'Aucun message'}</dd>
        </dl>
        <div className="bo-actions">
          {item.status === 'new' && <ConfirmAction label="Prendre en charge" action={(reason) => change('in_progress', reason)} onDone={done} />}
          {item.status !== 'completed' && <ConfirmAction label="Marquer comme traitée" action={(reason) => change('completed', reason)} onDone={done} />}
          {item.status === 'completed' && <ConfirmAction label="Rouvrir la demande" action={(reason) => change('in_progress', reason)} onDone={done} />}
        </div>
      </>
    }}</RecordPanel>}
  </>
}

export function AdminOrientationCallbacks() {
  const resource = '/orientation-callbacks'
  const [selected, setSelected] = useState(null)
  const [creating, setCreating] = useState(false)
  const [revision, setRevision] = useState(0)
  const [status, setStatus] = useState('all')
  return <>
    <DataTable key={revision} title="Rendez-vous conseillers" resource={resource} params={{ status }}
      emptyText={status === 'open' ? 'Aucun créneau à venir. Publiez vos disponibilités pour permettre aux élèves de réserver.' : undefined}
      actions={<button type="button" className="bo-button bo-primary" onClick={() => setCreating(true)}><PiPlus aria-hidden="true" /> Publier un créneau</button>}
      filters={<label>Statut<select aria-label="Statut" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Tous</option>{Object.entries(callbackStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
      columns={[
        { key: 'starts_at', label: 'Date et heure (Paris)', render: (row) => callbackDate.format(new Date(row.starts_at)) },
        { key: 'status', label: 'Statut', render: (row) => <Badge active={row.status === 'booked'}>{callbackStatus(row)}</Badge> },
        { key: 'student', label: 'Élève', render: (row) => row.user_id ? <>{studentName(row) || row.email || '—'}{studentName(row) && row.email && <small className="bo-cell-detail">{row.email}</small>}</> : '—' },
        { key: 'phone', label: 'Téléphone' }
      ]} onView={(row, reload) => setSelected({ row, reload })} />
    {creating && <RecordPanel title="Publier un créneau" onClose={() => setCreating(false)}>{() => <>
      <p className="bo-muted">Créneau de 20 minutes, en heure de Paris.</p>
      <EditForm fields={[[ 'date', 'Date', 'date', true ], [ 'time', 'Heure de Paris', 'time', true ]]}
        submit={(payload) => adminApi.post(resource, payload)}
        onSaved={() => { setCreating(false); setStatus('all'); setRevision((value) => value + 1) }} />
    </>}</RecordPanel>}
    {selected && <RecordPanel title="Détail du créneau" initial={{ item: selected.row }} onClose={() => setSelected(null)}>{({ item }) => {
      const change = (next, reason) => adminApi.patch(`${resource}/${item.id}`, { status: next, expectedStatus: item.status, reason })
      const done = () => { selected.reload(); setSelected(null) }
      const invitation = item.status === 'booked' && Date.parse(item.starts_at) > Date.now() ? googleMeetInvitationHref(item) : ''
      return <>
        <dl className="bo-facts"><dt>Heure de Paris</dt><dd>{callbackDate.format(new Date(item.starts_at))}</dd>
          <dt>Statut</dt><dd>{callbackStatus(item)}</dd>
          {item.user_id && <><dt>Élève</dt><dd>{studentName(item) || 'Nom non renseigné'}</dd>
            <dt>Email</dt><dd>{item.email ? <a href={`mailto:${item.email}`}>{item.email}</a> : '—'}</dd></>}
          <dt>Téléphone</dt><dd>{item.phone || '—'}</dd>
          {item.booked_at && <><dt>Réservé le</dt><dd>{callbackDate.format(new Date(item.booked_at))}</dd></>}
        </dl>
        {invitation && <p className="bo-hint">Google Agenda s’ouvre avec l’élève déjà invité à ce créneau. Ajoutez la visioconférence Google Meet si elle ne l’est pas automatiquement, puis envoyez l’invitation.</p>}
        <div className="bo-actions">
          {invitation && <a className="bo-button bo-primary" href={invitation} target="_blank" rel="noopener noreferrer" title="Ouvrir Google Agenda dans un nouvel onglet"><PiVideoCamera aria-hidden="true" />Créer l’invitation Google Meet</a>}
          {item.status === 'booked' && Date.parse(item.starts_at) <= Date.now() && <ConfirmAction label="Marquer comme traité" action={(reason) => change('completed', reason)} onDone={done} />}
          {['open', 'booked'].includes(item.status) && <ConfirmAction label="Annuler le créneau" description={item.status === 'booked' ? 'Prévenez le jeune avant d’annuler : son agenda n’est pas synchronisé avec Zélia. Supprimez aussi l’invitation Google Agenda si vous l’avez envoyée.' : undefined} action={(reason) => change('cancelled', reason)} onDone={done} danger />}
        </div>
      </>
    }}</RecordPanel>}
  </>
}

export function AdminDashboard() {
  const [state,setState] = useState({ loading: true })
  useEffect(() => {
    const controller = new AbortController()
    adminApi.get('/overview',{ signal: controller.signal }).then(({ data }) => setState({ data })).catch((error) => { if (!controller.signal.aborted) setState({ error: adminError(error) }) })
    return () => controller.abort()
  }, [])
  const metrics = [['users','Utilisateurs','utilisateurs'],['suspendedUsers','Comptes suspendus','utilisateurs'],['schools','Écoles','ecoles'],['approvedSchools','Écoles autorisées','ecoles'],['nationalFormations','Catalogue national','formations'],['customFormations','Formations privées','formations'],['partnerFormations','Formations partenaires actives','partenaires'],['results','Analyses enregistrées','resultats']]
  return <><PageTitle title="Vue d’ensemble" />{state.error && <p className="bo-error" role="alert">{state.error}</p>}<PartnerRecommendationsOverview /><SelectionsOverview /><div className="bo-metrics">{metrics.map(([key,label,path]) => <Link className="bo-metric" key={key} to={`/admin/${path}`}><span>{label}</span><strong>{state.loading ? '…' : (state.data?.[key] ?? 0).toLocaleString('fr-FR')}</strong></Link>)}</div><StudentGrowthChart /><h2>Activité récente</h2><div className="bo-table-wrap"><table className="bo-table"><thead><tr><th>Date</th><th>Action</th><th>Objet</th></tr></thead><tbody>{(state.data?.recentActions || []).map((row) => <tr key={row.id}><td>{dateLabel(row.created_at)}</td><td>{row.action}</td><td>{row.resource_type} · {row.resource_id}</td></tr>)}{!state.data?.recentActions?.length && <tr><td colSpan="3" className="bo-empty">{state.loading ? 'Chargement…' : 'Aucune action enregistrée'}</td></tr>}</tbody></table></div></>
}

function PartnerRecommendationsOverview() {
  const data = useAdminList('/recommendations',{ source:'partner',limit:5 })
  return <section className="bo-recommendations" aria-labelledby="bo-recommendations-heading">
    <div className="bo-page-heading"><div><h2 id="bo-recommendations-heading">Partenaires recommandés</h2><p className="bo-muted">Établissements présentés aux élèves, indépendamment de leurs choix.</p></div><Link className="bo-button" to="/admin/resultats?view=recommendations&source=partner">Toutes les recommandations<PiCaretRight aria-hidden="true" /></Link></div>
    {data.error && <p className="bo-error" role="alert">{data.error}</p>}
    <div className="bo-table-wrap" aria-busy={data.loading}><table className="bo-table"><thead><tr><th>Formation</th><th>Établissement</th><th>Ville</th><th>Élève</th><th>Date</th></tr></thead><tbody>
      {data.items.map((row) => <tr key={row.id}><td><FormationLink formation={row}>{row.formation_name}</FormationLink><small className="bo-cell-detail">Recommandée · Partenaire</small></td><td>{row.school_name || '—'}</td><td>{row.city || '—'}</td><td><Link to={`/admin/resultats?view=recommendations&source=partner&user_id=${row.user_id}`}>{nameLabel(row)}</Link></td><td>{dateLabel(row.created_at)}</td></tr>)}
      {!data.items.length && <tr><td colSpan="5" className="bo-empty">{data.loading ? 'Chargement…' : data.error ? 'Données indisponibles' : 'Aucune recommandation partenaire enregistrée'}</td></tr>}
    </tbody></table></div>
  </section>
}

function SelectionsOverview() {
  const data = useAdminList('/selections',{ limit:5 })
  return <section className="bo-selections" aria-labelledby="bo-selections-heading"><div className="bo-page-heading"><div><h2 id="bo-selections-heading">Formations sélectionnées</h2>{!data.loading && !data.error && <p className="bo-muted">{data.total.toLocaleString('fr-FR')} sélections · {(data.totalUsers ?? 0).toLocaleString('fr-FR')} utilisateurs</p>}</div><Link className="bo-button" to="/admin/resultats">Toutes les sélections<PiCaretRight aria-hidden="true" /></Link></div>
    {data.error && <p className="bo-error" role="alert">{data.error}</p>}<div className="bo-table-wrap" aria-busy={data.loading}><table className="bo-table"><thead><tr><th>Formation</th><th>Établissement</th><th>Utilisateur</th><th>Date</th></tr></thead><tbody>{data.items.map((row) => <tr key={row.id} className={row.choice_state === 'liked' ? 'bo-row-liked' : undefined}><td><FormationLink formation={row}>{row.formation_name}</FormationLink><small className="bo-cell-detail"><FormationChoice item={row} /></small></td><td>{row.school_name || '—'}</td><td><Link to={`/admin/resultats?user_id=${row.user_id}`}>{nameLabel(row)}</Link></td><td>{dateLabel(row.created_at)}</td></tr>)}{!data.items.length && <tr><td colSpan="4" className="bo-empty">{data.loading ? 'Chargement…' : data.error ? 'Données indisponibles' : 'Aucune sélection enregistrée'}</td></tr>}</tbody></table></div>
  </section>
}

function DepartmentFilter({ value, onChange }) {
  return <select aria-label="Filtrer par département" value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="">Tous les départements</option>
    {DEPARTMENTS.map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}
  </select>
}

function ActivityFilter({ value, onChange }) {
  return <select aria-label="Filtrer par activité élève" value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="all">Actifs et non actifs</option>
    <option value="active">Actifs (≥ 1 formation)</option>
    <option value="inactive">Non actifs</option>
  </select>
}

function StudentGrowthChart() {
  const [days,setDays] = useState(30)
  const [department,setDepartment] = useState('')
  const [activity,setActivity] = useState('all')
  const data = useAdminList('/student-growth',{ days,department,activity })
  const points = data.points || []
  const seriesLabel = activity === 'active' ? 'Élèves actifs' : activity === 'inactive' ? 'Élèves non actifs' : 'Élèves inscrits'
  const summaryLabel = activity === 'active' ? 'élèves actifs' : activity === 'inactive' ? 'élèves non actifs' : 'élèves inscrits'
  const options = {
    chart: { toolbar:{ show:false }, zoom:{ enabled:false }, animations:{ enabled:false }, fontFamily:'Bricolage Grotesque, sans-serif',locales:[chartLocale],defaultLocale:'fr' },
    colors:[uiToken('--ui-violet')],stroke:{ curve:'stepline',width:3 },grid:{ borderColor:uiToken('--ui-rule') },
    dataLabels:{ enabled:false },markers:{ size:0 },
    xaxis:{ type:'datetime',labels:{ datetimeUTC:true,format:days === 365 ? 'MMM yy' : 'dd MMM',style:{ fontSize:'11px' } } },
    yaxis:{ min:0,forceNiceScale:true,labels:{ formatter:(value) => Math.round(value).toLocaleString('fr-FR') } },
    tooltip:{ x:{ format:'dd MMM yyyy' },y:{ formatter:(value) => `${value.toLocaleString('fr-FR')} ${summaryLabel}` } }
  }
  return <section className="bo-growth" aria-labelledby="bo-growth-heading"><div className="bo-growth-heading"><div><h2 id="bo-growth-heading">Évolution des élèves</h2><p className="bo-muted bo-growth-note">Élève actif : au moins une recommandation affichée non écartée, un choix conservé ou une demande d’informations partenaire.</p></div><div className="bo-actions"><DepartmentFilter value={department} onChange={setDepartment} /><ActivityFilter value={activity} onChange={setActivity} /><select aria-label="Période du graphique" value={days} onChange={(event) => setDays(Number(event.target.value))}><option value="30">30 jours</option><option value="90">90 jours</option><option value="365">1 an</option></select><button className="bo-icon" title="Actualiser le graphique" aria-label="Actualiser le graphique" disabled={data.loading} onClick={data.reload}><PiArrowClockwise /></button></div></div>
    <div className="bo-growth-summary"><span><strong>{data.loading ? '…' : data.error ? '—' : (data.totalStudents ?? 0).toLocaleString('fr-FR')}</strong> {summaryLabel}</span><span>{data.loading ? '…' : data.error ? '—' : `+${(data.newStudents ?? 0).toLocaleString('fr-FR')}`} sur la période</span>{department && <span>Département : {departmentLabel(department)}</span>}</div>
    {!data.loading && !data.error && typeof data.activeStudents === 'number' && <div className="bo-growth-breakdown" aria-label="Répartition actifs et non actifs">
      <span><Badge active>Actifs</Badge> <strong>{data.activeStudents.toLocaleString('fr-FR')}</strong> (+{(data.newActiveStudents ?? 0).toLocaleString('fr-FR')} sur la période)</span>
      <span><Badge>Non actifs</Badge> <strong>{(data.inactiveStudents ?? 0).toLocaleString('fr-FR')}</strong> (+{(data.newInactiveStudents ?? 0).toLocaleString('fr-FR')} sur la période)</span>
    </div>}
    <div className="bo-growth-plot" aria-busy={data.loading}>{data.error ? <p role="alert" className="bo-error">{data.error}</p> : data.loading ? <p role="status" className="bo-muted">Chargement du graphique…</p> : data.totalStudents === 0 ? <p className="bo-muted">{department || activity !== 'all' ? 'Aucun élève correspondant aux filtres.' : 'Aucun élève inscrit.'}</p> : <Chart type="line" height={280} width="100%" options={options} series={[{ name:seriesLabel,data:points.map((point) => [Date.parse(`${point.date}T00:00:00Z`),point.total]) }]} />}</div>
    {!data.loading && !data.error && points.length > 0 && <details className="bo-growth-data"><summary>Données quotidiennes</summary><div className="bo-table-wrap"><table className="bo-table"><thead><tr><th>Date</th><th>Inscriptions</th><th>Cumul</th></tr></thead><tbody>{points.map((point) => <tr key={point.date}><td>{new Date(`${point.date}T00:00:00Z`).toLocaleDateString('fr-FR',{ timeZone:'UTC' })}</td><td>{point.registrations.toLocaleString('fr-FR')}</td><td>{point.total.toLocaleString('fr-FR')}</td></tr>)}</tbody></table></div></details>}
  </section>
}

// contact_preference covers the schools the student contacts; the optional registration checkbox is a separate consent.
function sharingAuthorization({ profile, recommendationSharing }) {
  const schools = [profile?.contact_preference && 'sollicitées', recommendationSharing && 'recommandées'].filter(Boolean)
  return schools.length ? `Oui (écoles ${schools.join(' et ')})` : 'Non'
}

export function AdminUsers() {
  const [status,setStatus] = useState('all')
  const [type,setType] = useState('all')
  const [department,setDepartment] = useState('')
  const [activity,setActivity] = useState('all')
  const [selected,setSelected] = useState(null)
  const fields = [['first_name','Prénom'],['last_name','Nom'],['age','Âge','number'],['department','Département'],['school','Établissement'],['phone_number','Téléphone','tel']]
  return <><DataTable title="Utilisateurs" resource="/users" params={{ status,type,department,activity }} filters={<><StatusFilter value={status} onChange={setStatus} options={[['active','Actifs'],['suspended','Suspendus']]} /><select aria-label="Type de compte" value={type} onChange={(event) => setType(event.target.value)}><option value="all">Tous les comptes</option><option value="student">Élèves</option><option value="school">Écoles</option></select><DepartmentFilter value={department} onChange={setDepartment} /><ActivityFilter value={activity} onChange={setActivity} /></>} onView={(row,reload) => setSelected({ row,reload })} rowClassName={(row) => row.account_type === 'student' && row.is_super_active_student ? 'bo-row-liked' : undefined} columns={[{ key:'name',label:'Nom',render:nameLabel },{ key:'email',label:'Email' },{ key:'account_type',label:'Compte',render:(row) => row.account_type === 'school' ? 'École' : 'Élève' },{ key:'department',label:'Département',render:(row) => departmentLabel(row.department_codes?.length ? row.department_codes : row.department_code || row.department) },{ key:'activity',label:'Activité',render:(row) => <StudentActivity student={row} /> },{ key:'status',label:'Accès',render:(row) => <Badge active={!row.is_suspended}>{row.is_suspended ? 'Suspendu' : 'Actif'}</Badge> },{ key:'created_at',label:'Création',render:(row) => dateLabel(row.created_at) }]} />
    {selected && <RecordPanel key={selected.row.id} title={nameLabel(selected.row)} path={`/users/${selected.row.id}`} onClose={() => setSelected(null)}>{(data,refresh) => <>
      <dl className="bo-facts"><dt>Email de connexion</dt><dd>{data.user.email}</dd><dt>Dernière connexion</dt><dd>{dateLabel(data.user.last_sign_in_at)}</dd><dt>Activité</dt><dd>{data.user.account_type === 'school' ? 'Compte école' : <StudentActivity student={data.user} />}</dd><dt>Autorisation générale de partage</dt><dd>{sharingAuthorization(data)}</dd>
      </dl>
      <div className="bo-actions"><Link className="bo-button" to={`/admin/resultats?user_id=${data.user.id}`}>Formations sélectionnées</Link><ConfirmAction label={data.user.is_suspended ? 'Réactiver le compte' : 'Suspendre le compte'} danger={!data.user.is_suspended} disabled={data.protectedAdmin} description={data.protectedAdmin ? 'Compte administrateur protégé.' : data.user.email} action={(reason) => adminApi.post(`/users/${data.user.id}/${data.user.is_suspended ? 'reactivate' : 'suspend'}`,{ reason })} onDone={() => { selected.reload(); refresh() }} /></div>
      {data.user.sync_pending && <p className="bo-error">Synchronisation Auth en attente. Le compte reste bloqué.</p>}
      <OrientationReview responses={data.orientationResponses} analysis={data.orientationAnalysis} />
      <OrientationFeedbackReview entries={data.extraInfo} />
      <RecommendedPartners items={(data.extraInfo.find((entry) => entry.question_id === 'orientation_recommendations') || data.extraInfo.find((entry) => entry.question_id === 'orientation_final_selection'))?.answer_text} />
      <OrientationFormationChoices userId={data.user.id} />
      <h2>Profil</h2><EditForm key={`profile-${data.profile?.id}`} fields={fields} values={data.profile || {}} submit={(payload) => adminApi.patch(`/users/${data.user.id}`,payload)} onSaved={selected.reload} />
      {data.schools.length > 0 && <><h2>Établissements associés</h2><ul className="bo-record-list">{data.schools.map((school) => <li key={school.id}>{school.name} <Badge active={Boolean(school.approved_at)} /></li>)}</ul></>}
      <h2>Informations d’orientation</h2>{data.extraInfo.filter((entry) => !['orientation_final_selection','orientation_recommendations','orientation_results_feedback'].includes(entry.question_id)).length ? <dl className="bo-facts">{data.extraInfo.filter((entry) => !['orientation_final_selection','orientation_recommendations','orientation_results_feedback'].includes(entry.question_id)).map((entry,index) => <React.Fragment key={`${entry.question_id}-${index}`}><dt>{orientationLabel(entry.question_id)}</dt><dd>{readable(entry.answer_text)}</dd></React.Fragment>)}</dl> : <p className="bo-muted">Non enregistré</p>}
    </>}</RecordPanel>}
  </>
}
export function AdminParentKitLeads() {
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const downloadCsv = async () => {
    setExporting(true)
    setExportError('')
    try {
      const response = await adminApi.get('/parent-kit-leads/export.csv', { responseType: 'blob' })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'kit-parents-leads.csv'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      setExportError(adminError(error))
    } finally {
      setExporting(false)
    }
  }
  return <><p className="bo-muted">Parents ayant téléchargé le kit de l’allié orientation sur la page <code>/parents</code> (stockés dans la table Supabase <code>public.parent_kit_leads</code>).</p>
    {exportError && <p className="bo-error" role="alert">{exportError}</p>}
    <DataTable title="Kit parents" resource="/parent-kit-leads" actions={<button className="bo-button bo-primary" disabled={exporting} onClick={downloadCsv}>{exporting ? 'Export…' : 'Exporter en CSV'}</button>} columns={[
      { key:'name',label:'Parent',render:nameLabel },
      { key:'email',label:'Email',render:(row) => <a href={`mailto:${row.email}`}>{row.email}</a> },
      { key:'phone',label:'Téléphone',render:(row) => row.phone ? <a href={`tel:${row.phone.replace(/\s+/g,'')}`}>{row.phone}</a> : '—' },
      { key:'marketing_consent',label:'Consentement',render:(row) => <Badge active={Boolean(row.marketing_consent)}>{row.marketing_consent ? 'Oui' : 'Non'}</Badge> },
      { key:'download_count',label:'Téléchargements' },
      { key:'email_sent',label:'Email envoyé',render:(row) => <Badge active={Boolean(row.email_sent)}>{row.email_sent ? 'Envoyé' : 'Direct'}</Badge> },
      { key:'created_at',label:'Date',render:(row) => dateLabel(row.created_at) }
    ]} />
  </>
}
export function AdminSchoolRegistrations() {
  return <><p className="bo-muted">Demandes d’inscription partenaires / écoles à recontacter dans les 2 jours ouvrés. Aucun accès de connexion n’est créé automatiquement.</p>
    <DataTable title="Inscriptions écoles" resource="/school-registrations" columns={[
      { key:'school_name',label:'Établissement' },
      { key:'contact',label:'Contact',render:(row) => `${row.contact_first_name} ${row.contact_last_name}` },
      { key:'email',label:'Email professionnel',render:(row) => <a href={`mailto:${row.email}`}>{row.email}</a> },
      { key:'created_at',label:'Demande reçue le',render:(row) => dateLabel(row.created_at) }
      ,{ key:'access',label:'Compte',render:(row) => row.company_id ? <Link to={`/admin/ecoles?company_id=${row.company_id}&invite_email=${encodeURIComponent(row.email)}`}>Gérer l’accès</Link> : <Link to={`/admin/ecoles?school_name=${encodeURIComponent(row.school_name)}&email=${encodeURIComponent(row.email)}&first_name=${encodeURIComponent(row.contact_first_name)}&last_name=${encodeURIComponent(row.contact_last_name)}&request_id=${row.id}`}>Préparer l’accès</Link> }
    ]} />
  </>
}
export function AdminSchools() {
  const [query,setQuery] = useSearchParams()
  const companyId = query.get('company_id')
  const [creating,setCreating] = useState(Boolean(query.get('request_id')))
  const [revision,setRevision] = useState(0)
  const [status,setStatus] = useState('all')
  const [selected,setSelected] = useState(null)
  useEffect(() => {
    if (companyId) setSelected((previous) => String(previous?.row.id) === companyId ? previous
      : { row:{ id:companyId,name:'École' },reload:() => setRevision((value) => value+1) })
    else setSelected(null)
  }, [companyId])
  function closeSchool() {
    setSelected(null)
    const next = new URLSearchParams(query)
    next.delete('company_id')
    next.delete('invite_email')
    setQuery(next,{ replace:true })
  }
  return <><p className="bo-muted">Tous les partenaires disposent automatiquement d’un dashboard, tous campus regroupés. Invitez ensuite leur contact pour lui donner accès. La création manuelle reste disponible pour les autres écoles.</p>
    <DataTable initialSearch={query.get('school_name') || ''} key={revision} title="Écoles" resource="/schools" params={{ status }} filters={<StatusFilter value={status} onChange={setStatus} options={[['active','Autorisées'],['inactive','Non autorisées']]} />} actions={<button className="bo-button bo-primary" onClick={() => setCreating(true)}>Créer un espace école</button>} onView={(row,reload) => setSelected({ row,reload })} columns={[{ key:'name',label:'Établissement' },{ key:'email',label:'Contact',render:(row) => row.email || 'Contact à inviter' },{ key:'approved_at',label:'Accès du partenaire',render:(row) => <Badge active={Boolean(row.approved_at)} /> },{ key:'created_at',label:'Création',render:(row) => dateLabel(row.created_at) },{ key:'dashboard',label:'Dashboard',render:(row) => <SchoolDashboardActions companyId={row.id} schoolName={row.name} /> }]} />
    {creating && <RecordPanel title="Préparer un accès école" onClose={() => setCreating(false)}>{() => <EditForm fields={[['schoolName','Établissement','school-name',true],['email','Email professionnel','email',true],['firstName','Prénom'],['lastName','Nom']]} values={{ schoolName:query.get('school_name') || '',email:query.get('email') || '',firstName:query.get('first_name') || '',lastName:query.get('last_name') || '' }} submit={(payload) => adminApi.post('/portal/schools',{ ...payload,requestId:query.get('request_id') || null })} onSaved={() => { setCreating(false); setRevision((value) => value+1) }} />}</RecordPanel>}
    {selected && <RecordPanel title={selected.row.name} path={`/schools/${selected.row.id}`} onClose={closeSchool}>{(data,refresh) => <>
      <div className="bo-actions"><Badge active={Boolean(data.item.approved_at)} /><ConfirmAction label={data.item.approved_at ? 'Retirer l’accès' : 'Valider l’accès'} danger={Boolean(data.item.approved_at)} description={data.item.name} action={(reason) => adminApi.post(`/schools/${data.item.id}/${data.item.approved_at ? 'revoke' : 'approve'}`,{ reason })} onDone={() => { selected.reload(); refresh() }} /></div>
      <h2>Contacts et rattachement</h2><EditForm fields={[['name','Établissement', 'school-name',true],['email','Email de contact','email',true],['contact_first_name','Prénom du contact'],['contact_last_name','Nom du contact']]} values={data.item} submit={(payload) => adminApi.patch(`/schools/${data.item.id}`,payload)} onSaved={selected.reload} />
      <h2>Propriétaire et équipe</h2><ul className="bo-record-list">{data.accounts.map((account) => <li key={account.id}><span>{nameLabel(account)}<small>{account.email}</small></span><Badge active={!account.is_suspended}>{account.id === data.item.owner_id ? 'Propriétaire' : 'Membre'}</Badge></li>)}</ul>
      <Link className="bo-button" to={`/admin/formations?company_id=${data.item.id}`}>Formations privées</Link>
      <AdminSchoolAccess company={data.item} members={data.members} accounts={data.accounts} onChanged={() => { selected.reload(); refresh() }} />
    </>}</RecordPanel>}
  </>
}
export function AdminFormations() {
  const [query] = useSearchParams()
  const companyId = query.get('company_id')
  const [source,setSource] = useState(companyId ? 'custom' : 'national')
  const [selected,setSelected] = useState(null)
  const [creating,setCreating] = useState(false)
  const [revision,setRevision] = useState(0)
  const fields = [['title','Intitulé','text',true],['diploma_level','Niveau de diplôme'],['city','Ville'],['domain','Domaine'],['description','Description','textarea'],['link','Lien','url'],['contact_email','Email de contact','email'],['image_url','Image','url'],['is_published','Visible dans le portail privé','checkbox']]
  const formationColumn = { key:'title',label:'Formation',render:(row) => <FormationLink formation={row}>{row.title}</FormationLink> }
  const columns = source === 'national' ? [formationColumn,{ key:'etab_nom',label:'Établissement' },{ key:'commune',label:'Ville' },{ key:'region',label:'Région' }] : [formationColumn,{ key:'company_id',label:'École' },{ key:'city',label:'Ville' },{ key:'diploma_level',label:'Niveau' },{ key:'is_published',label:'Statut',render:(row) => <Badge active={row.is_published}>{row.is_published ? 'Visible' : 'Retirée'}</Badge> }]
  return <><div className="bo-tabs" role="tablist" aria-label="Sources de formations"><button role="tab" aria-selected={source === 'national'} onClick={() => { setSource('national'); setSelected(null) }}>Catalogue national</button><button role="tab" aria-selected={source === 'custom'} onClick={() => { setSource('custom'); setSelected(null) }}>Formations privées</button><Link to="/admin/partenaires">Partenaires</Link></div>
    <DataTable key={`${source}-${revision}`} title={source === 'national' ? 'Catalogue national' : 'Formations privées'} resource="/formations" params={{ source,...(source === 'custom' && companyId ? { company_id: companyId } : {}) }} columns={columns} actions={source === 'custom' ? <button className="bo-button bo-primary" onClick={() => setCreating(true)}><PiPlus aria-hidden="true" />Ajouter</button> : <Badge>Lecture seule</Badge>} onView={(row,reload) => setSelected({ row,reload })} />
    {selected && <RecordPanel title={selected.row.title} initial={{ item: selected.row }} onClose={() => setSelected(null)}>{(data) => source === 'national' ? <><dl className="bo-facts">{[['Établissement','etab_nom'],['Ville','commune'],['Département','departement'],['Région','region']].map(([label,key]) => <React.Fragment key={key}><dt>{label}</dt><dd>{data.item[key] || '—'}</dd></React.Fragment>)}</dl><ExternalLink href={formationHref(data.item)}>Fiche officielle</ExternalLink></> : <EditForm fields={fields} values={data.item} submit={(payload) => adminApi.patch(`/formations/custom/${data.item.id}`,payload)} onSaved={selected.reload} />}</RecordPanel>}
    {creating && <RecordPanel title="Ajouter une formation privée" onClose={() => setCreating(false)}>{() => <EditForm fields={[['company_id','École','school'],...fields]} values={{ company_id: companyId || '' }} submit={(payload) => adminApi.post('/formations/custom',payload)} onSaved={() => { setCreating(false); setRevision((previous) => previous+1) }} />}</RecordPanel>}
  </>
}
export function AdminPartners() {
  const [status,setStatus] = useState('all')
  const [selected,setSelected] = useState(null)
  const [creating,setCreating] = useState(null)
  const [revision,setRevision] = useState(0)
  const fields = [['formation_name','Intitulé','text',true],['city','Ville','text',true],['department','Département','department',true],['domain','Domaine'],['diploma_level','Niveau de diplôme'],['description','Description','textarea'],['link','Lien','url'],['contact_email','Email de contact','email'],['show_in_results','Afficher dans les recommandations','checkbox'],['highlight_in_results','Accentuer la carte partenaire','checkbox'],['results_priority','Priorité d’affichage','number',true]]
  const createFields = [['school_name','École','text',true],...fields.filter(([key]) => key !== 'department').map((field) => field[0] === 'city' ? ['campuses','Campus : ville et département','campuses',true] : field)]
  return <><p className="bo-muted">Chaque partenaire possède son dashboard automatiquement, sans recréer son école. Les formations et campus d’une même école partagent le même espace. Utilisez directement « Voir le dashboard » ou « Gérer les accès ».</p>
    <DataTable key={revision} title="Partenaires" resource="/partners" params={{ status }} filters={<StatusFilter value={status} onChange={setStatus} options={[['active','Actifs'],['inactive','Archivés']]} />} actions={<button className="bo-button bo-primary" onClick={() => setCreating({})}><PiPlus aria-hidden="true" />Ajouter</button>} onView={(row,reload) => setSelected({ row,reload })} columns={[{ key:'school_name',label:'École' },{ key:'formation_name',label:'Formation',render:(row) => <FormationLink formation={row}>{row.formation_name}</FormationLink> },{ key:'city',label:'Ville' },{ key:'department',label:'Département',render:(row) => DEPARTMENTS.find(([code]) => code === row.department)?.slice(0,2).join(' — ') || 'À renseigner' },{ key:'diploma_level',label:'Niveau' },{ key:'is_active',label:'Statut',render:(row) => <Badge active={row.is_active}>{row.is_active ? 'Actif' : 'Archivé'}</Badge> },{ key:'dashboard',label:'Espace partenaire',render:(row) => <SchoolDashboardActions companyId={row.portal_company_id} schoolName={row.school_name} /> }]} />
    {selected && <RecordPanel title={selected.row.school_name} path={`/partners/${selected.row.id}`} onClose={() => setSelected(null)}>{(data,refresh) => <>
      <div className="bo-actions"><Badge active={data.item.is_active}>{data.item.is_active ? 'Actif' : 'Archivé'}</Badge><ConfirmAction label={data.item.is_active ? 'Désactiver la formation' : 'Réactiver la formation'} danger={data.item.is_active} description={data.item.formation_name} action={(reason) => adminApi.patch(`/partners/${data.item.id}`,{ is_active: !data.item.is_active,reason })} onDone={() => { selected.reload(); refresh() }} /></div>
      <h2>{data.item.formation_name}</h2><EditForm fields={fields} values={data.item} submit={(payload) => adminApi.patch(`/partners/${data.item.id}`,payload)} onSaved={() => { selected.reload(); refresh() }} />
      <PartnerCampusActions row={data.item} onDone={() => { selected.reload(); refresh() }} />
      <PartnerDashboardLink formation={data.item} />
      <button className="bo-button" onClick={() => { setCreating(data.item); setSelected(null) }}><PiPlus aria-hidden="true" />Ajouter des campus à cette formation</button>
    </>}</RecordPanel>}
    {creating && <RecordPanel title="Ajouter une formation partenaire" onClose={() => setCreating(null)}>{() => <>
      <p className="bo-muted">Renseigne l’école et la formation une seule fois, puis la ville et le département de chaque campus (20 maximum). Le département sert aux recommandations « Près de chez moi ». Une fiche sera créée par campus, avec les mêmes informations de formation.</p>
      {creating.city && <p className="bo-muted">Campus existant : {creating.city}. Saisis uniquement les nouvelles villes.</p>}
      <EditForm fields={createFields} values={creating} submit={(payload) => adminApi.post('/partners/campuses',payload)} onSaved={() => { setCreating(null); setRevision((previous) => previous+1) }} />
    </>}</RecordPanel>}
  </>
}
export function AdminResults() {
  const [query,setQuery] = useSearchParams()
  const [selected,setSelected] = useState(null)
  const refreshSelected = useCallback((rows) => {
    setSelected((current) => {
      if (!current) return null
      const row = rows.find((item) => item.id === current.row.id)
      return row ? { row } : null
    })
  }, [])
  const [type,setType] = useState('')
  const [source,setSource] = useState(query.get('source') || 'all')
  const userId = query.get('user_id')
  const analyses = query.get('view') === 'analyses'
  const recommendations = query.get('view') === 'recommendations'
  const userParams = userId ? { user_id:userId } : {}
  const changeView = (view) => { setSelected(null); setSource('all'); setQuery({ ...userParams,view }) }
  const clearUser = userId && <button className="bo-button" onClick={() => { setSelected(null); setQuery({ view:analyses ? 'analyses' : recommendations ? 'recommendations' : 'selections' }) }}>Tous les utilisateurs</button>
  const tabs = <div className="bo-tabs" role="tablist" aria-label="Résultats des utilisateurs"><button role="tab" aria-selected={!analyses && !recommendations} onClick={() => changeView('selections')}>Formations sélectionnées</button><button role="tab" aria-selected={recommendations} onClick={() => changeView('recommendations')}>Recommandations</button><button role="tab" aria-selected={analyses} onClick={() => changeView('analyses')}>Analyses</button></div>
  if (recommendations) return <>{tabs}
    <DataTable key={`recommendations-${userId || 'all'}`} title="Formations recommandées" resource="/recommendations" params={{ source,...userParams }}
      filters={<><select aria-label="Origine des recommandations" value={source} onChange={(event) => setSource(event.target.value)}><option value="all">Toutes les recommandations</option><option value="partner">Partenaires</option><option value="national">Catalogue national</option></select>{clearUser}</>}
      onView={(row,reload) => setSelected({ row,reload })}
      columns={[{ key:'formation_name',label:'Formation',render:(row) => <FormationLink formation={row}>{row.formation_name}</FormationLink> },{ key:'school_name',label:'Établissement' },{ key:'city',label:'Ville' },{ key:'name',label:'Élève',render:(row) => <span>{nameLabel(row)}<small className="bo-cell-detail">{row.email}</small></span> },{ key:'source',label:'Origine',render:(row) => <Badge active={row.source === 'partner'}>{row.source === 'partner' ? 'Partenaire' : 'Catalogue national'}</Badge> },{ key:'created_at',label:'Affichée le',render:(row) => dateLabel(row.created_at) }]} />
    {selected && <RecordPanel title={selected.row.formation_name} initial={{ item:selected.row }} onClose={() => setSelected(null)}>{({ item }) => <>
      <Badge>Recommandation · Lecture seule</Badge>
      <dl className="bo-facts"><dt>Élève</dt><dd>{nameLabel(item)}<small className="bo-cell-detail">{item.email}</small></dd><dt>Établissement</dt><dd>{item.school_name || '—'}</dd><dt>Ville</dt><dd>{item.city || '—'}</dd><dt>Statut</dt><dd>Présentée à l’élève, sans présumer d’une demande d’informations.</dd><dt>Affichée le</dt><dd>{dateLabel(item.created_at)}</dd></dl>
      <div className="bo-actions"><ExternalLink href={formationHref(item)}>Fiche de la formation</ExternalLink><Link className="bo-button" to={`/admin/resultats?view=selections&user_id=${item.user_id}`} onClick={() => { setSelected(null); setSource('all') }}>Choix de cet élève</Link></div>
    </>}</RecordPanel>}
  </>
  return <>{tabs}
    {analyses ? <DataTable key={`analyses-${userId || 'all'}`} title="Analyses" resource="/results" params={{ type,...userParams }} filters={<><select aria-label="Type de questionnaire" value={type} onChange={(event) => setType(event.target.value)}><option value="">Tous les questionnaires</option><option value="inscription">Orientation</option><option value="mbti">Personnalité</option></select>{clearUser}</>} onView={(row,reload) => setSelected({ row,reload })} columns={[{ key:'name',label:'Utilisateur',render:nameLabel },{ key:'email',label:'Email' },{ key:'questionnaire_type',label:'Questionnaire' },{ key:'updated_at',label:'Mise à jour',render:(row) => dateLabel(row.updated_at) }]} /> :
      <DataTable key={`selections-${userId || 'all'}`} title="Formations sélectionnées" resource="/selections" tableClassName="bo-selection-table" params={{ source,...userParams }}
        filters={<><select aria-label="Origine des sélections" value={source} onChange={(event) => setSource(event.target.value)}><option value="all">Toutes les sélections</option><option value="orientation">Orientation</option><option value="partner">Partenaires</option></select>{clearUser}</>}
        onView={(row) => setSelected({ row })} onRowsChange={refreshSelected} rowClassName={(row) => row.choice_state === 'liked' ? 'bo-row-liked' : undefined}
        columns={[{ key:'formation_name',label:'Formation',render:(row) => <FormationLink formation={row}>{row.formation_name}</FormationLink> },{ key:'school_name',label:'Établissement' },{ key:'city',label:'Ville' },{ key:'name',label:'Utilisateur',render:(row) => <span>{nameLabel(row)}<small className="bo-cell-detail">{row.email}</small></span> },{ key:'choice_state',label:'Choix',render:(row) => <FormationChoice item={row} /> },{ key:'created_at',label:'Enregistrée le',render:(row) => dateLabel(row.created_at) }]} />}
    {selected && (analyses ? <RecordPanel title={nameLabel(selected.row)} path={`/results/${selected.row.id}`} onClose={() => setSelected(null)}>{(data) => <><Badge>Lecture seule</Badge><dl className="bo-facts"><dt>Utilisateur</dt><dd>{data.user?.email}</dd><dt>Questionnaire</dt><dd>{data.item.questionnaire_type}</dd><dt>Mise à jour</dt><dd>{dateLabel(data.item.updated_at)}</dd></dl><RecommendedPartners items={data.recommendations || data.selections} /><OrientationFormationChoices userId={data.item.user_id} /><details className="bo-result-analysis"><summary>Analyse et recommandations proposées</summary><h2>Analyse de personnalité</h2><p className="bo-analysis">{data.item.personality_analysis || 'Non enregistré'}</p><h2>Compétences</h2><p className="bo-analysis">{data.item.skills_assessment || 'Non enregistré'}</p><Recommendations title="Métiers proposés" items={data.item.job_recommendations} /><Recommendations title="Études proposées" items={data.item.study_recommendations} /><Recommendations title="Formations proposées" items={data.item.formation_recommendations} /></details></>}</RecordPanel> : <RecordPanel title={selected.row.formation_name} initial={{ item:selected.row }} onClose={() => setSelected(null)}>{({ item }) => <><Badge>Lecture seule</Badge><dl className="bo-facts"><dt>Utilisateur</dt><dd>{nameLabel(item)}<small className="bo-cell-detail">{item.email}</small></dd><dt>Établissement</dt><dd>{item.school_name || '—'}</dd><dt>Ville</dt><dd>{item.city || '—'}</dd><dt>Choix</dt><dd><FormationChoice item={item} /></dd><dt>Enregistrée le</dt><dd>{dateLabel(item.created_at)}</dd></dl>{item.detail?.description && <p className="bo-analysis">{item.detail.description}</p>}<div className="bo-actions"><ExternalLink href={formationHref(item)}>Fiche de la formation</ExternalLink><Link className="bo-button" to={`/admin/resultats?view=analyses&user_id=${item.user_id}`} onClick={() => setSelected(null)}>Analyses de cet utilisateur</Link></div></>}</RecordPanel>)}
  </>
}
function OrientationFormationChoices({ userId }) {
  const data = useAdminList('/selections', { user_id: userId, source: 'orientation', limit: 20 })
  return <section aria-label="Formations sélectionnées"><h2>Formations sélectionnées</h2>
    {data.error ? <p className="bo-error" role="alert">{data.error}</p> : data.loading ? <p className="bo-muted" role="status">Chargement…</p>
      : data.items.length ? <ul className="bo-record-list">{data.items.map((item) => <li key={item.id}>
        <span><FormationLink formation={item}>{item.formation_name}</FormationLink><small>{item.school_name}{item.city ? ` · ${item.city}` : ''}</small></span>
        <FormationChoice item={item} />
      </li>)}</ul> : <p className="bo-muted">Aucune sélection enregistrée.</p>}
    {data.total > data.items.length && <Link className="bo-button" to={`/admin/resultats?view=selections&user_id=${userId}`}>Toutes les formations de cet élève</Link>}
  </section>
}
function RecommendedPartners({ items }) {
  const partners = recommendedFormations(items).filter(isPartnerFormation)
  return <section aria-label="Partenaires recommandés"><h2>Partenaires recommandés</h2><p className="bo-muted">Recommandations affichées, distinctes des demandes d’informations.</p>
    {partners.length ? <ul className="bo-record-list">{partners.map((item,index) => <li key={`${item.id || 'partner'}-${index}`}><span><FormationLink formation={item}>{recommendationTitle(item)}</FormationLink><small>{item.schoolName || item.raw?.school_name || item.subtitle || item.detail?.subtitle}</small>{item.city && <small>{item.city}</small>}</span><Badge>Recommandée · Partenaire</Badge></li>)}</ul> : <p className="bo-muted">Aucune recommandation partenaire enregistrée.</p>}
  </section>
}
export function AdminAudit() {
  const [from,setFrom] = useState('')
  const [to,setTo] = useState('')
  return <DataTable title="Journal" resource="/audit" params={{ ...(from ? { from } : {}),...(to ? { to } : {}) }} filters={<><label>Depuis<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>Jusqu’au<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label></>} columns={[{ key:'created_at',label:'Date',render:(row) => new Date(row.created_at).toLocaleString('fr-FR') },{ key:'actor_id',label:'Administrateur' },{ key:'action',label:'Action' },{ key:'resource_type',label:'Objet' },{ key:'resource_id',label:'Identifiant' },{ key:'reason',label:'Motif' }]} />
}

function StatusFilter({ value,onChange,options }) {
  return <select aria-label="Filtrer par statut" value={value} onChange={(event) => onChange(event.target.value)}><option value="all">Tous les statuts</option>{options.map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select>
}
function readable(value) {
  if (value == null || value === '') return 'Non enregistré'
  if (typeof value === 'object') return Array.isArray(value) ? value.map(readable).join(', ') : JSON.stringify(value)
  try { const parsed = JSON.parse(value); return typeof parsed === 'object' ? readable(parsed) : String(value) } catch { return String(value) }
}
function OrientationFeedbackReview({ entries = [] }) {
  const feedbackEntries = entries
    .filter((entry) => entry?.question_id === ORIENTATION_FEEDBACK_QUESTION_ID)
    .map((entry) => ({ entry, feedback: parseOrientationFeedback(entry?.answer_text) }))
    .filter(({ feedback }) => feedback)

  return (
    <section aria-label="Avis sur le bilan">
      <h2>Avis sur le bilan</h2>
      {feedbackEntries.length ? (
        <ul className="bo-record-list">
          {feedbackEntries.map(({ entry, feedback }, index) => (
            <li key={`${entry.created_at || feedback.attemptId || 'feedback'}-${index}`}>
              <span>
                <strong>{orientationFeedbackLabel(feedback.answer)}</strong>
                {feedback.reason && <small>Pourquoi ? {feedback.reason}</small>}
                {!feedback.reason && feedback.answer === 'no' && <small>Pourquoi ? Aucun motif renseigné.</small>}
              </span>
              {entry.created_at && <small>{dateLabel(entry.created_at)}</small>}
            </li>
          ))}
        </ul>
      ) : <p className="bo-muted">Aucun avis enregistré.</p>}
    </section>
  )
}
function orientationLabel(key) {
  const labels = { orientation_school_level:'Classe actuelle',orientation_target_level:'Niveau visé',orientation_budget:'Budget',orientation_department:'Département',orientation_department_name:'Département',orientation_study_location:'Localisation des études',orientation_strong_subjects:'Matières fortes',orientation_career_aspiration:'Projet métier' }
  return labels[key] || key.replace(/^orientation_/,'').replace(/_/g,' ')
}
function recommendationTitle(item) {
  if (typeof item === 'string') return item
  return item?.detail?.title || (Array.isArray(item?.raw?.nm) ? item.raw.nm.find(Boolean) : item?.raw?.nm) || item?.title || item?.degree || item?.formation_name || item?.name || item?.raw?.nmc || 'Sans intitulé'
}
function OrientationReview({ responses = [],analysis }) {
  return <section aria-label="Réponses et métiers">
    <Recommendations title="Métiers recommandés" items={analysis?.job_recommendations} />
    {analysis && <p className="bo-muted">Dernière analyse d’orientation : {dateLabel(analysis.updated_at)}. Lecture seule, pour vérification manuelle.</p>}
    <h2>Réponses au questionnaire d’orientation</h2>
    {responses.length ? <ol className="bo-record-list">{responses.map((entry,index) => <li key={entry.id}><span><strong>{index + 1}. {entry.questions?.content || `Question ${entry.question_id} (intitulé indisponible)`}</strong><small>Réponse : {entry.response || 'Non enregistrée'}</small></span></li>)}</ol> : <p className="bo-muted">Aucune réponse d’orientation enregistrée.</p>}
  </section>
}
function Recommendations({ title,items }) {
  let parsed = items
  if (typeof parsed === 'string' && parsed.trim()) {
    try { parsed = JSON.parse(parsed) } catch { return <><h2>{title}</h2><p className="bo-error" role="alert">Recommandations enregistrées dans un format illisible.</p></> }
  }
  if (parsed != null && parsed !== '' && !Array.isArray(parsed)) return <><h2>{title}</h2><p className="bo-error" role="alert">Recommandations enregistrées dans un format illisible.</p></>
  const entries = Array.isArray(parsed) ? parsed.filter(Boolean) : []
  return <><h2>{title}</h2>{entries.length ? <ul className="bo-record-list">{entries.map((item,index) => <li key={index}><span>{recommendationTitle(item)}<small>{item.description || item.detail?.description || ''}</small></span></li>)}</ul> : <p className="bo-muted">Non enregistré</p>}</>
}
function ExternalLink({ href,children }) {
  return /^https?:\/\//i.test(href || '') ? <a className="bo-button" href={withZeliaUtm(href)} target="_blank" rel="noopener noreferrer">{children}</a> : null
}
function FormationLink({ formation,children }) {
  const href = formationHref(formation)
  return href ? <a className="bo-formation-link" href={withZeliaUtm(href)} target="_blank" rel="noopener noreferrer" title="Ouvrir la formation dans un nouvel onglet">{children}<PiArrowSquareOut aria-hidden="true" /></a> : <span>{children}<small className="bo-cell-detail">Lien indisponible</small></span>
}
function PartnerCampusActions({ row,onDone }) {
  const [total,setTotal] = useState(null)
  const [error,setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    adminApi.get('/partners/group-count',{ params: { school_name: row.school_name,city: row.city,...(row.department ? {department:row.department} : {}) },signal: controller.signal }).then(({ data }) => setTotal(data.total)).catch((failure) => { if (!controller.signal.aborted) setError(adminError(failure)) })
    return () => controller.abort()
  }, [row.school_name,row.city,row.department])
  return <><h2>Campus · {row.city}</h2>{error && <p role="alert" className="bo-error">{error}</p>}{total !== null && <p>{total} formation{total !== 1 ? 's' : ''}</p>}<div className="bo-actions">{[true,false].map((active) => <ConfirmAction key={String(active)} label={active ? 'Activer le campus' : 'Désactiver le campus'} danger={!active} disabled={!total} description={`${row.school_name} · ${row.city} : ${total} formations concernées.`} action={(reason) => adminApi.post('/partners/group-status',{ school_name: row.school_name,city: row.city,...(row.department ? {department:row.department} : {}),is_active: active,reason })} onDone={onDone} />)}</div></>
}