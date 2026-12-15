import React, { useCallback, useEffect, useState } from 'react'
import { PiArrowsClockwise, PiCheckCircle, PiEnvelopeSimple, PiFlowArrow, PiGraph, PiPauseCircle, PiPaperPlaneTilt, PiPlus, PiWarningCircle } from 'react-icons/pi'
import { adminApi, adminError } from '../../../lib/adminApi'
import { PageTitle } from '../AdminPages'
import AutomationEditor from './AutomationEditor'
import AutomationFlow from './AutomationFlow'
import CreateAutomationDialog from './CreateAutomationDialog'
import DeliveryTable, { PreferencesTable } from './DeliveryTable'
import ManualSendDialog from './ManualSendDialog'
import TemplateEditor from './TemplateEditor'
import TemplateLibrary from './TemplateLibrary'
import './AdminEmailAutomations.css'

const EMPTY = {
  automations: [],
  templates: [],
  metrics: { scheduled: 0, sent: 0, failed: 0, clicked: 0, unsubscribed: 0 },
  provider: { configured: false, missing: [], sender: {} }
}

export default function AdminEmailAutomations() {
  const [data, setData] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('flows')
  const [selectedAutomation, setSelectedAutomation] = useState(null)
  const [selectedTemplate, setSelectedTemplate] = useState(undefined)
  const [creatingAutomation, setCreatingAutomation] = useState(false)
  const [manualAutomation, setManualAutomation] = useState(null)
  const [activityFlow, setActivityFlow] = useState('all')
  const [revision, setRevision] = useState(0)

  const reload = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    adminApi.get('/email/overview', { signal: controller.signal })
      .then(({ data: next }) => {
        if (!controller.signal.aborted) setData({ ...EMPTY, ...next })
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(adminError(failure))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [revision])

  const editTemplate = (templateId) => {
    setSelectedAutomation(null)
    setSelectedTemplate(templateId)
    setTab('templates')
  }
  const manual = data.automations.find((automation) => automation.triggerType === 'manual')

  return <>
    <PageTitle title="Studio emails">
      {tab === 'flows' && <button type="button" className="bo-button bo-primary" onClick={() => setCreatingAutomation(true)}>
        <PiPlus aria-hidden="true" />Nouvelle automation
      </button>}
      {tab === 'templates' && <button type="button" className="bo-button bo-primary" onClick={() => setSelectedTemplate(null)}>
        <PiPlus aria-hidden="true" />Nouveau mail
      </button>}
      {tab === 'deliveries' && manual && <button type="button" className="bo-button bo-primary" onClick={() => setManualAutomation(manual)}>
        <PiPaperPlaneTilt aria-hidden="true" />Créer un envoi
      </button>}
      <button type="button" className="bo-button" disabled={loading} onClick={reload}>
        <PiArrowsClockwise aria-hidden="true" />Actualiser
      </button>
    </PageTitle>

    <div className={`bo-email-provider${data.provider.configured ? ' bo-email-provider-ready' : ''}`}>
      <span className="bo-email-provider-icon">{data.provider.configured ? <PiCheckCircle aria-hidden="true" /> : <PiWarningCircle aria-hidden="true" />}</span>
      <div>
        <strong>{data.provider.configured ? 'Brevo prêt' : 'Brevo à configurer'}</strong>
        <p>{data.provider.configured
          ? `Expéditeur : ${data.provider.sender.name || 'Zélia'} · ${data.provider.sender.email}. Aucun flux n’est activé sans toi.`
          : `Variables manquantes : ${data.provider.missing?.join(', ') || 'configuration serveur'}`}</p>
      </div>
    </div>
    {error && <p className="bo-error" role="alert">{error}</p>}

    <section className="bo-metrics bo-email-metrics" aria-label="Résumé des emails">
      {[
        ['scheduled', 'Programmés', PiEnvelopeSimple],
        ['sent', 'Envoyés', PiPaperPlaneTilt],
        ['failed', 'À vérifier', PiWarningCircle],
        ['clicked', 'Clics uniques', PiGraph],
        ['unsubscribed', 'Désabonnés', PiPauseCircle]
      ].map(([key, label, Icon]) => <article className="bo-metric" key={key}>
        <span><Icon aria-hidden="true" />{label}</span>
        <strong>{loading ? '…' : error ? '—' : data.metrics[key].toLocaleString('fr-FR')}</strong>
      </article>)}
    </section>

    <div className="bo-tabs bo-email-tabs" role="tablist" aria-label="Vues du studio email">
      {[
        ['flows', 'Studio'],
        ['templates', 'Mails'],
        ['deliveries', 'Envois'],
        ['preferences', 'Désabonnements']
      ].map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => { setActivityFlow('all'); setTab(value) }}>
        {value === 'flows' && <PiFlowArrow aria-hidden="true" />}{label}
      </button>)}
    </div>

    {tab === 'flows' && <section className="bo-email-studio-home" aria-busy={loading}>
      <div className="bo-email-studio-home-heading">
        <div><h2>Mes automatisations</h2><p className="bo-muted">Chaque carte est un flux réel : déclencheur, attente, modèle email et suivi. Ouvre le studio pour le modifier.</p></div>
      </div>
      <div className="bo-email-flows">
        {!loading && !data.automations.length && <p className="bo-empty">Aucun flux. Crée ta première automation.</p>}
        {data.automations.map((automation) => <AutomationFlow
          key={automation.id}
          automation={automation}
          onEdit={setSelectedAutomation}
          onSend={setManualAutomation}
        />)}
      </div>
    </section>}

    {tab === 'templates' && <TemplateLibrary templates={data.templates} onEdit={setSelectedTemplate} />}
    {tab === 'deliveries' && <DeliveryTable key={`${revision}:${activityFlow}`} automations={data.automations} initialAutomation={activityFlow} onChanged={reload} />}
    {tab === 'preferences' && <PreferencesTable />}

    {creatingAutomation && <CreateAutomationDialog
      templates={data.templates}
      onClose={() => setCreatingAutomation(false)}
      onSaved={reload}
    />}
    {selectedAutomation && <AutomationEditor
      automation={selectedAutomation}
      templates={data.templates}
      onClose={() => setSelectedAutomation(null)}
      onSaved={reload}
      onEditTemplate={editTemplate}
      onActivity={() => { setActivityFlow(selectedAutomation.id); setSelectedAutomation(null); setTab('deliveries') }}
      onManualSend={setManualAutomation}
    />}
    {selectedTemplate !== undefined && <TemplateEditor
      templateId={selectedTemplate}
      onClose={() => setSelectedTemplate(undefined)}
      onSaved={reload}
    />}
    {manualAutomation && <ManualSendDialog
      automation={manualAutomation}
      onClose={() => setManualAutomation(null)}
      onSent={reload}
    />}
  </>
}
