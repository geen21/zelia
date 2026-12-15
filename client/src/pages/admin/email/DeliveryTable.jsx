import React, { useState } from 'react'
import { adminApi } from '../../../lib/adminApi'
import { DataTable, dateLabel, PageTitle } from '../AdminPages'
import { ConfirmAction, RecordPanel } from '../AdminControls'

const dateTime = value => new Date(value).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' })
const statusLabels = {
  paused: 'En pause',
  scheduled: 'Programmé',
  processing: 'En cours',
  retry: 'Nouvelle tentative',
  sent: 'Accepté par Brevo',
  delivered: 'Délivré',
  failed: 'Échec',
  uncertain: 'À vérifier dans Brevo',
  skipped: 'Ignoré',
  cancelled: 'Annulé'
}

function statusBadge(status) {
  return <span className={`bo-badge${['sent', 'delivered'].includes(status) ? ' bo-badge-active' : ''}`}>{statusLabels[status] || status}</span>
}

function DeliveryDetail({ selected, onClose }) {
  return <RecordPanel title="Détail de l’email" path={`/email/deliveries/${selected.row.id}`} onClose={onClose}>
    {({ delivery, run, events }, reload) => {
      const canRetry = ['failed', 'uncertain', 'skipped', 'cancelled'].includes(delivery.status)
      const canCancel = ['scheduled', 'retry'].includes(delivery.status)
      const canResolve = delivery.status === 'uncertain'
      const action = name => reason => adminApi.post(`/email/deliveries/${delivery.id}/${name}`, { reason })
      return <>
        <dl className="bo-facts">
          <dt>Automation</dt><dd>{selected.row.automation_name}</dd>
          <dt>Run</dt><dd>{run.trigger_key || '—'}</dd>
          <dt>Destinataire</dt><dd>{delivery.recipient_name || delivery.recipient_email || delivery.recipient_key}<small className="bo-cell-detail">{delivery.recipient_email || 'Sans adresse exploitable'}</small></dd>
          <dt>État</dt><dd>{statusBadge(delivery.status)}</dd>
          <dt>Programmé (Paris)</dt><dd>{dateTime(delivery.due_at)}</dd>
          <dt>Tentatives</dt><dd>{delivery.attempts}</dd>
          <dt>Message Brevo</dt><dd>{delivery.provider_message_id || '—'}</dd>
          <dt>Erreur</dt><dd>{delivery.last_error_message || '—'}</dd>
        </dl>
        <h3>Contexte de la livraison</h3>
        <pre className="bo-email-json">{JSON.stringify(delivery.payload || {}, null, 2)}</pre>
        <h3>Événements</h3>
        <ol className="bo-email-events">
          {events.map((event) => <li key={event.id}>
            <span className="bo-email-event-dot" />
            <div><strong>{event.event_type}</strong><small>{new Date(event.occurred_at).toLocaleString('fr-FR')}</small><pre>{JSON.stringify(event.payload || {}, null, 2)}</pre></div>
          </li>)}
          {!events.length && <li className="bo-muted">Aucun événement enregistré.</li>}
        </ol>
        <div className="bo-actions">
          {canRetry && <ConfirmAction label="Relancer" description={delivery.status === 'uncertain' ? 'Vérifiez d’abord dans Brevo si le message est parti. Une relance peut créer un doublon.' : 'La livraison repassera immédiatement dans la file.'} action={action('retry')} onDone={() => { reload(); selected.reload() }} />}
          {canResolve && <ConfirmAction label="Valider comme envoyé" description="À utiliser uniquement après confirmation dans Brevo qu’un message a réellement été accepté." action={action('resolve')} onDone={() => { reload(); selected.reload() }} />}
          {canCancel && <ConfirmAction label="Annuler cet envoi" description="La livraison ne sera plus exécutée, sauf relance explicite depuis le back-office." action={action('cancel')} onDone={() => { reload(); selected.reload() }} danger />}
        </div>
      </>
    }}
  </RecordPanel>
}

function SchedulePanel({ row, close, onChanged }) {
  const [date, setDate] = useState('')
  const act = action => reason => adminApi.post(`/email/scheduled/${row.id}/${action}`, {
    reason, sendAt: action === 'reschedule' ? new Date(date).toISOString() : undefined
  })
  return <RecordPanel title="Gérer la programmation" onClose={close}>{() => <>
    <h3>{row.subject}</h3>
    <p>{row.recipient || row.email_automations.name} · {dateTime(row.due_at)} (Paris)</p>
    <label>Nouvelle date et heure locales<input type="datetime-local" value={date} onChange={e => setDate(e.target.value)} /></label>
    <p className="bo-hint">Plage du flux : {row.email_automations.send_window_start.slice(0,5)}–{row.email_automations.send_window_end.slice(0,5)} (Paris). Hors plage, le départ est reporté à la prochaine ouverture.</p>
    <div className="bo-actions">
      <ConfirmAction label="Reprogrammer" disabled={!(Date.parse(date) > Date.now())} action={act('reschedule')} onDone={onChanged} />
      <ConfirmAction label="Annuler la programmation" danger action={act('cancel')} onDone={onChanged} />
    </div>
  </>}</RecordPanel>
}

export default function DeliveryTable({ automations, initialAutomation, onChanged }) {
  const [status, setStatus] = useState('all')
  const [automation, setAutomation] = useState(initialAutomation || 'all')
  const [planned, setPlanned] = useState(null)
  const [selected, setSelected] = useState(null)
  return <>
    <DataTable title="Envois programmés" resource="/email/scheduled" params={{ automation }}
      columns={[
        { key: 'due_at', label: 'Départ (Paris)', render: row => dateTime(row.due_at) },
        { key: 'subject', label: 'Sujet' },
        { key: 'recipient', label: 'Destinataire', render: row => row.recipient || 'Selon la sélection' },
        { key: 'flow', label: 'Flux', render: row => <>{row.email_automations.name} {!row.email_automations.enabled && statusBadge('paused')}</> }
      ]}
      onView={setPlanned} emptyText="Aucun envoi programmé." />
    {planned && <SchedulePanel row={planned} close={() => setPlanned(null)} onChanged={onChanged} />}
    <DataTable
      title="Historique des emails"
      resource="/email/deliveries"
      params={{ status, automation }}
      filters={<>
        <select aria-label="Filtrer par automatisation" value={automation} onChange={(event) => setAutomation(event.target.value)}>
          <option value="all">Toutes les automatisations</option>
          {automations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select aria-label="Filtrer par statut email" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">Tous les statuts</option>
          {Object.entries(statusLabels).filter(([value]) => value !== 'paused').map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </>}
      columns={[
        { key: 'created_at', label: 'Créé le', render: (row) => dateLabel(row.created_at) },
        { key: 'automation_name', label: 'Automation' },
        { key: 'recipient_name', label: 'Destinataire', render: (row) => <>{row.recipient_name || row.recipient_email || row.recipient_key}<small className="bo-cell-detail">{row.recipient_email || 'Sans adresse'}</small></> },
        { key: 'status', label: 'État', render: (row) => statusBadge(row.status) },
        { key: 'attempts', label: 'Essais' },
        { key: 'click_count', label: 'Clics', render: (row) => Number(row.click_count || 0) },
        { key: 'due_at', label: 'Échéance (Paris)', render: (row) => dateTime(row.due_at) }
      ]}
      onView={(row, reload) => setSelected({ row, reload })}
      emptyText="Aucun email dans cette sélection."
    />
    {selected && <DeliveryDetail selected={selected} onClose={() => setSelected(null)} />}
  </>
}

export function PreferencesTable() {
  return <>
    <PageTitle title="Désabonnements" />
    <p className="bo-muted">Une désinscription bloque les trois scénarios pour l’adresse concernée, conformément au réglage demandé.</p>
    <DataTable
      title="Adresses désinscrites"
      resource="/email/preferences"
      columns={[
        { key: 'email', label: 'Adresse email', render: (row) => <a href={`mailto:${row.email}`}>{row.email}</a> },
        { key: 'source', label: 'Source' },
        { key: 'unsubscribed_at', label: 'Désinscription le', render: (row) => dateLabel(row.unsubscribed_at) },
        { key: 'updated_at', label: 'Dernière mise à jour', render: (row) => dateLabel(row.updated_at) }
      ]}
      emptyText="Aucune désinscription."
    />
  </>
}
