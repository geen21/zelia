import React, { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  PiArrowClockwise, PiCheckCircle, PiClock, PiInfo, PiLinkBreak,
  PiPause, PiPlug, PiPower, PiShieldCheck, PiWarningCircle
} from 'react-icons/pi'
import { schoolPortalAPI } from '../../lib/schoolPortalApi'

const DEFAULT_CONFIG = {
  source: 'Zélia',
  form: 'Demande d’informations Zélia',
  locale: 'fr-FR',
  notify: true,
  campusId: '',
  programId: '',
  yearId: ''
}

const STATUS_LABELS = {
  queued: 'En attente',
  processing: 'En cours',
  retry: 'Nouvelle tentative',
  delivered: 'Transmis',
  failed: 'En erreur',
  skipped: 'Ignoré',
  cancelled: 'Annulé'
}

function errorMessage(failure, fallback) {
  return failure.response?.data?.message || failure.message || fallback
}

function dateLabel(value) {
  return value ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Jamais'
}

function visibleLeadKey(value) {
  if (String(value).startsWith('request:')) return `Demande ${value.slice(8)}`
  if (String(value).startsWith('user:')) return `Profil ${value.slice(5, 13)}…`
  return String(value || 'Lead Zélia').slice(0, 24)
}

export default function SchoolPortalCrm() {
  const { company, api = schoolPortalAPI } = useOutletContext()
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [token, setToken] = useState('')
  const [config, setConfig] = useState(DEFAULT_CONFIG)
  const [activateConfirmed, setActivateConfirmed] = useState(false)
  const [testEmail, setTestEmail] = useState('')
  const [testConfirmed, setTestConfirmed] = useState(false)
  const [historyDates, setHistoryDates] = useState(() => ({
    from: new Date(new Date().setMonth(new Date().getMonth() - 1)).toISOString().slice(0, 10),
    to: new Date().toISOString().slice(0, 10)
  }))
  const [historyPreview, setHistoryPreview] = useState(null)
  const [historyConfirmed, setHistoryConfirmed] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.getCrmConnection()
      setState(data)
      if (data.connection?.config) setConfig({ ...DEFAULT_CONFIG, ...data.connection.config })
    } catch (failure) {
      setError(errorMessage(failure, 'Impossible de charger le connecteur Grimp.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (company.isOwner) load()
    else setLoading(false)
  }, [api, company.isOwner])

  const connection = state?.connection
  const catalogs = connection?.catalog || { campuses: [], programs: [] }
  const visiblePrograms = useMemo(() => catalogs.programs.filter(
    (program) => !config.campusId || !program.campusId || program.campusId === config.campusId
  ), [catalogs.programs, config.campusId])

  async function mutate(action, success) {
    setBusy(action)
    setError('')
    setMessage('')
    try {
      const result = await success()
      await load()
      return result
    } catch (failure) {
      setError(errorMessage(failure, 'L’opération Grimp a échoué.'))
      return null
    } finally {
      setBusy('')
    }
  }

  async function configure(event) {
    event.preventDefault()
    const result = await mutate('configure', async () => api.configureCrm({
      ...(token ? { token } : {}),
      config
    }))
    if (result) {
      setToken('')
      setActivateConfirmed(false)
      setMessage('Connexion Grimp vérifiée. Activez les envois quand votre test est validé.')
    }
  }

  async function activate() {
    if (!connection?.lastWriteTestAt) {
      setError('Envoyez et validez le lead fictif dans Grimp avant l’activation.')
      return
    }
    if (!activateConfirmed) {
      setError('Confirmez que le compte, le campus et les champs Grimp sont corrects.')
      return
    }
    const result = await mutate('activate', api.activateCrmConnection)
    if (result) setMessage('Connecteur Grimp activé. Les prochaines révélations seront mises en file automatiquement.')
  }

  async function testWrite(event) {
    event.preventDefault()
    if (!testConfirmed) {
      setError('Confirmez qu’un lead fictif sera créé dans Grimp.')
      return
    }
    const result = await mutate('write-test', () => api.testCrmLead({ email: testEmail, confirmed: true }))
    if (result) {
      setTestConfirmed(false)
      setMessage(`Test d’écriture réussi dans Grimp (${result.data.remoteId}). ${result.data.deleteHint}`)
    }
  }

  async function previewHistory(event) {
    event.preventDefault()
    const result = await mutate('history-preview', () => api.previewCrmBackfill(historyDates))
    if (result) {
      setHistoryPreview(result.data)
      setHistoryConfirmed(false)
    }
  }

  async function enqueueHistory() {
    if (!historyConfirmed) {
      setError('Confirmez que la période et le nombre de contacts sont corrects.')
      return
    }
    const result = await mutate('history-send', () => api.enqueueCrmBackfill({ ...historyDates, confirmed: true }))
    if (result) {
      setHistoryPreview(null)
      setHistoryConfirmed(false)
      setMessage(`${result.data.queued} lead(s) historique(s) ajouté(s) à la file.`)
    }
  }

  if (!company.isOwner) {
    return <>
      <div className="sp-page-head"><div><p className="sp-kicker">Intégrations</p><h1 className="sp-title">Connecteur CRM</h1><p className="sp-subtitle">Centralisez vos leads dans l’outil de votre établissement.</p></div></div>
      <p className="sp-notice"><PiShieldCheck aria-hidden="true" />La configuration du CRM est réservée au propriétaire de l’établissement.</p>
    </>
  }

  return <>
    <div className="sp-page-head">
      <div>
        <p className="sp-kicker">Intégrations</p>
        <h1 className="sp-title">Connecteur CRM</h1>
        <p className="sp-subtitle">Envoyez dans Grimp uniquement les contacts révélés qui peuvent encore être partagés avec votre établissement.</p>
      </div>
      {connection?.status === 'active' && <span className="sp-badge sp-badge-status-converti"><PiCheckCircle aria-hidden="true" />Connecté à Grimp</span>}
    </div>

    {error && <p className="sp-alert" role="alert">{error}</p>}
    {message && <p className="sp-alert sp-alert-success" role="status">{message}</p>}
    {loading && <p className="sp-empty" role="status">Chargement du connecteur…</p>}

    {!loading && <>
      <section className="sp-crm-grid">
        <div className="sp-card sp-crm-setup">
          <div className="sp-crm-brand">
            <span className="sp-section-icon"><PiPlug aria-hidden="true" /></span>
            <div><h2 className="sp-section-title">Grimp</h2><p className="sp-muted sp-small">Admissions · Leads apprenants</p></div>
            <span className="sp-badge">{connection ? connection.status === 'active' ? 'Actif' : 'Configuré' : 'Disponible'}</span>
          </div>

          {connection && <dl className="sp-crm-account">
            <div><dt>Compte vérifié</dt><dd>{connection.accountLabel || 'Compte Grimp'}</dd></div>
            <div><dt>Dernière vérification</dt><dd>{dateLabel(connection.lastVerifiedAt)}</dd></div>
            <div><dt>État</dt><dd>{connection.status === 'active' ? 'Envoi des prochaines révélations activé' : connection.status === 'paused' ? 'Envois suspendus' : connection.status === 'disconnected' ? 'Déconnecté' : 'En attente d’activation'}</dd></div>
          </dl>}

          <form onSubmit={configure} className="sp-stack sp-crm-form">
            <div className="sp-notice">
              <PiInfo aria-hidden="true" />
              <div>
                <strong>Créez le jeton dans votre propre compte Grimp.</strong>
                <p>Paramètres → Intégrations → Tokens API. Limitez-le aux campus concernés et accordez au minimum <code>leads:write</code>. Le jeton est chiffré côté serveur et n’est plus jamais affiché.</p>
              </div>
            </div>
            <label className="sp-field">
              Jeton API Grimp {connection?.hasCredentials && <span className="sp-muted sp-small">Déjà enregistré — laissez vide pour conserver ce jeton</span>}
              <input type="password" autoComplete="new-password" spellCheck="false" value={token} onChange={(event) => setToken(event.target.value)}
                placeholder={connection?.hasCredentials ? 'Jeton conservé dans Zélia' : 'Collez votre jeton Grimp'} required={!connection?.hasCredentials} />
            </label>
            <div className="sp-form-grid">
              <label className="sp-field">Source affichée dans Grimp
                <input required maxLength={100} value={config.source} onChange={(event) => setConfig({ ...config, source: event.target.value })} />
              </label>
              <label className="sp-field">Formulaire affiché dans Grimp
                <input required maxLength={255} value={config.form} onChange={(event) => setConfig({ ...config, form: event.target.value })} />
              </label>
              <label className="sp-field">Campus Grimp
                <select value={config.campusId} onChange={(event) => setConfig({ ...config, campusId: event.target.value, programId: '' })}>
                  <option value="">Aucun campus explicite</option>
                  {catalogs.campuses.map((campus) => <option key={campus.id} value={campus.id}>{campus.name}{campus.reference ? ` · ${campus.reference}` : ''}</option>)}
                </select>
                <small>Les campus visibles dépendent du jeton.</small>
              </label>
              <label className="sp-field">Formation cible par défaut
                <select value={config.programId} onChange={(event) => setConfig({ ...config, programId: event.target.value })}>
                  <option value="">Laisser déterminer dans Grimp</option>
                  {visiblePrograms.map((program) => <option key={program.id} value={program.id}>{program.name}{program.reference ? ` · ${program.reference}` : ''}</option>)}
                </select>
                <small>Laissez vide si vos leads concernent plusieurs formations. La liste Zélia est conservée dans les données du lead.</small>
              </label>
              <label className="sp-field">Langue du lead
                <select value={config.locale} onChange={(event) => setConfig({ ...config, locale: event.target.value })}>
                  <option value="fr-FR">Français</option>
                  <option value="fr">Français (code court)</option>
                  <option value="en-GB">Anglais</option>
                </select>
              </label>
              <label className="sp-crm-check sp-form-wide">
                <input type="checkbox" checked={config.notify} onChange={(event) => setConfig({ ...config, notify: event.target.checked })} />
                <span>Recevoir les notifications instantanées de Grimp pour les nouveaux leads</span>
              </label>
            </div>
            <div className="sp-form-footer">
              <button className="sp-btn sp-btn-primary" disabled={Boolean(busy)}>{busy === 'configure' ? 'Vérification…' : 'Tester et enregistrer'}</button>
              {connection?.hasCredentials && connection.status !== 'disconnected' && <button type="button" className="sp-btn" disabled={Boolean(busy)} onClick={() => mutate('test', async () => {
                const result = await api.testCrmConnection()
                setMessage('Le jeton et ses droits Grimp sont valides.')
                return result
              })}><PiArrowClockwise aria-hidden="true" />{busy === 'test' ? 'Test…' : 'Retester'}</button>}
            </div>
          </form>
        </div>

        <aside className="sp-stack">
          <section className="sp-card">
            <h2 className="sp-section-title">Avant l’activation</h2>
            <ol className="sp-crm-steps">
              <li>Vérifiez que le nom du compte Grimp est correct.</li>
              <li>Confirmez les campus et la formation par défaut.</li>
              <li>Envoyez puis contrôlez le lead fictif créé par ce bouton dans votre Grimp.</li>
            </ol>
            <form className="sp-stack sp-crm-write-test" onSubmit={testWrite}>
              <label className="sp-field">Adresse du lead fictif
                <input type="email" autoComplete="email" required value={testEmail} onChange={(event) => setTestEmail(event.target.value)} placeholder="test@votre-ecole.fr" />
                <small>Cette adresse apparaîtra dans Grimp. Utilisez une boîte contrôlée par votre établissement.</small>
              </label>
              <label className="sp-crm-check">
                <input type="checkbox" checked={testConfirmed} onChange={(event) => setTestConfirmed(event.target.checked)} />
                <span>Je confirme la création d’un lead fictif « Test Zélia à supprimer ».</span>
              </label>
              <button className="sp-btn" disabled={!connection?.hasCredentials || Boolean(busy)}>
                <PiCheckCircle aria-hidden="true" />{busy === 'write-test' ? 'Test en cours…' : 'Tester l’écriture dans Grimp'}
              </button>
              {connection?.lastWriteTestAt && <p className="sp-alert sp-alert-success">Test d’écriture validé le {dateLabel(connection.lastWriteTestAt)}.</p>}
            </form>
            <div className="sp-crm-activation">
              <label className="sp-crm-check">
                <input type="checkbox" checked={activateConfirmed} onChange={(event) => setActivateConfirmed(event.target.checked)} />
                <span>J’ai contrôlé le compte Grimp et les champs affichés.</span>
              </label>
              {connection?.status !== 'active' ? <button className="sp-btn sp-btn-lime" disabled={!connection?.hasCredentials || !connection?.lastWriteTestAt || Boolean(busy)} onClick={activate}>
                <PiPower aria-hidden="true" />{busy === 'activate' ? 'Activation…' : 'Activer les envois'}
              </button> : <button className="sp-btn" disabled={Boolean(busy)} onClick={() => mutate('pause', async () => {
                const result = await api.pauseCrmConnection()
                setMessage('Les nouveaux envois sont suspendus. La file existante reste en attente.')
                return result
              })}><PiPause aria-hidden="true" />{busy === 'pause' ? 'Suspension…' : 'Suspendre les envois'}</button>}
            </div>
            {connection?.hasCredentials && connection.status !== 'disconnected' && <button type="button" className="sp-btn sp-btn-danger" disabled={Boolean(busy)} onClick={() => {
              if (!window.confirm('Déconnecter Grimp ? Les envois non partis seront annulés et le jeton sera supprimé.')) return
              mutate('disconnect', async () => {
                const result = await api.disconnectCrmConnection()
                setMessage('Grimp est déconnecté. Aucun nouveau lead ne sera envoyé.')
                return result
              })
            }}><PiLinkBreak aria-hidden="true" />Déconnecter Grimp</button>}
          </section>

          <section className="sp-card sp-crm-data">
            <span className="sp-section-icon sp-section-icon-pink"><PiShieldCheck aria-hidden="true" /></span>
            <h2 className="sp-section-title">Données envoyées</h2>
            <p className="sp-subtitle">Prénom, nom, email, téléphone, formations demandées, campus d’intérêt et date de demande.</p>
            <p className="sp-muted sp-small">Les réponses au questionnaire, l’âge, le budget, l’analyse d’orientation et vos notes internes ne partent jamais dans Grimp.</p>
          </section>
        </aside>
      </section>

      {connection && <>
        <section className="sp-section">
          <div className="sp-section-head"><div><h2 className="sp-section-title">État des envois</h2><p className="sp-muted sp-small">Mise à jour automatique, sans renvoi manuel des mêmes leads.</p></div>
            <button className="sp-btn sp-btn-sm" disabled={Boolean(busy)} onClick={() => mutate('refresh', load)}><PiArrowClockwise aria-hidden="true" />Actualiser</button>
          </div>
          <div className="sp-crm-kpis">
            {[
              ['En attente', state.summary?.queued || 0, PiClock],
              ['Transmis', state.summary?.delivered || 0, PiCheckCircle],
              ['À corriger', state.summary?.failed || 0, PiWarningCircle],
              ['Non éligibles', state.summary?.skipped || 0, PiPause]
            ].map(([label, value, Icon]) => <div className="sp-card" key={label}><Icon aria-hidden="true" /><strong>{value}</strong><span>{label}</span></div>)}
          </div>
          <div className="sp-card sp-card-flush">
            <div className="sp-results-head"><span>30 derniers événements</span><span>Dernière réussite : {dateLabel(state.summary?.lastSuccessAt)}</span></div>
            {state.deliveries?.length ? <div className="sp-table-wrap"><table className="sp-table sp-crm-table">
              <thead><tr><th>Lead Zélia</th><th>État</th><th>Tentatives</th><th>Date</th><th>Information</th></tr></thead>
              <tbody>{state.deliveries.map((delivery) => <tr key={delivery.id}>
                <td data-label="Lead Zélia">{visibleLeadKey(delivery.leadKey)}<span className="sp-cell-secondary">{delivery.mode === 'backfill' ? 'Historique' : 'Nouvelle révélation'}</span></td>
                <td data-label="État"><span className={`sp-badge sp-crm-status-${delivery.status}`}>{STATUS_LABELS[delivery.status] || delivery.status}</span></td>
                <td data-label="Tentatives">{delivery.attempts || 0}</td>
                <td data-label="Date">{dateLabel(delivery.deliveredAt || delivery.updatedAt)}</td>
                <td data-label="Information">{delivery.errorMessage || (delivery.remoteId ? `Référence Grimp ${delivery.remoteId}` : 'Envoi programmé')}
                  {['failed', 'skipped', 'cancelled'].includes(delivery.status) && <div className="sp-cell-actions"><button className="sp-btn sp-btn-sm" disabled={Boolean(busy) || connection.status !== 'active'} onClick={() => mutate(`retry-${delivery.id}`, () => api.retryCrmDelivery(delivery.id))}>Relancer</button></div>}
                </td>
              </tr>)}</tbody>
            </table></div> : <p className="sp-empty">Aucun envoi. Rien n’est importé automatiquement à l’activation.</p>}
          </div>
        </section>

        <section className="sp-card sp-crm-history">
          <div>
            <h2 className="sp-section-title">Importer des leads déjà révélés</h2>
            <p className="sp-subtitle">Cette action est volontairement séparée. Seuls les leads encore éligibles sont proposés.</p>
          </div>
          <form className="sp-crm-history-form" onSubmit={previewHistory}>
            <label className="sp-field">Du<input type="date" required value={historyDates.from} max={historyDates.to} onChange={(event) => { setHistoryDates({ ...historyDates, from: event.target.value }); setHistoryPreview(null) }} /></label>
            <label className="sp-field">Au<input type="date" required min={historyDates.from} value={historyDates.to} onChange={(event) => { setHistoryDates({ ...historyDates, to: event.target.value }); setHistoryPreview(null) }} /></label>
            <button className="sp-btn" disabled={Boolean(busy)}>{busy === 'history-preview' ? 'Calcul…' : 'Prévisualiser'}</button>
          </form>
          {historyPreview && <div className="sp-crm-history-preview">
            <strong>{historyPreview.newLeads} nouveau(x) lead(s) à ajouter</strong>
            <p>{historyPreview.eligible} révélation(s) éligible(s) sur la période · {historyPreview.alreadyQueued} déjà créé(s) ou envoyé(s).</p>
            <label className="sp-crm-check"><input type="checkbox" checked={historyConfirmed} onChange={(event) => setHistoryConfirmed(event.target.checked)} />
              <span>Je confirme le compte Grimp, cette période et cet import.</span></label>
            <button type="button" className="sp-btn sp-btn-primary" disabled={Boolean(busy) || historyPreview.newLeads < 1 || connection.status !== 'active'} onClick={enqueueHistory}>{busy === 'history-send' ? 'Ajout…' : 'Ajouter à la file'}</button>
          </div>}
        </section>
      </>}
    </>}
  </>
}
