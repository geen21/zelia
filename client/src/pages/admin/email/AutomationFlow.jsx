import React from 'react'
import { PiArrowRight, PiCheckCircle, PiClock, PiEnvelope, PiGraduationCap, PiPauseCircle, PiUserPlus, PiWarningCircle, PiGearSix, PiPaperPlaneTilt } from 'react-icons/pi'
import { TRIGGERS, triggerOf } from './studioConfig'

const flowMeta = {
  user_registered: {
    trigger: 'Nouvelle inscription',
    filter: 'Compte élève confirmé',
    action: 'Email de bienvenue',
    triggerIcon: PiUserPlus
  },
  selection_confirmed: {
    trigger: 'Sélection confirmée',
    filter: 'Formations encore retenues',
    action: 'Sélection + 2 partenaires',
    triggerIcon: PiGraduationCap
  },
  school_selection: {
    trigger: 'Formation nationale retenue',
    filter: 'Email école trouvé',
    action: 'Invitation espace écoles',
    triggerIcon: PiGraduationCap
  },
  manual: {
    trigger: 'Envoi créé par l’admin',
    filter: 'Destinataire confirmé',
    action: 'Email personnalisé',
    triggerIcon: PiPaperPlaneTilt
  }
}

function FlowNode({ icon: Icon, eyebrow, title, tone = '' }) {
  return <div className={`bo-email-node${tone ? ` bo-email-node-${tone}` : ''}`}>
    <span className="bo-email-node-icon"><Icon aria-hidden="true" /></span>
    <span className="bo-email-node-eyebrow">{eyebrow}</span>
    <strong>{title}</strong>
  </div>
}

function Connector({ delay }) {
  return <div className="bo-email-connector" aria-label={`Délai ${delay} minutes`}>
    <span>{delay}</span>
    <PiArrowRight aria-hidden="true" />
  </div>
}

export default function AutomationFlow({ automation, onEdit, onSend }) {
  const trigger = triggerOf(automation)
  const meta = flowMeta[trigger]
  const statusIcon = automation.failed > 0 ? PiWarningCircle : automation.enabled ? PiCheckCircle : PiPauseCircle
  const StatusIcon = statusIcon
  return <article className="bo-email-flow-card">
    <header className="bo-email-flow-heading">
      <div>
        <div className="bo-email-flow-title">
          <h2>{automation.name}</h2>
          <span className={`bo-badge${automation.enabled ? ' bo-badge-active' : ''}`}>
            <StatusIcon aria-hidden="true" />{automation.enabled ? 'Active' : 'En pause'}
          </span>
          <span className="bo-email-trigger-tag">{TRIGGERS[trigger]?.short || 'Flux'}</span>
        </div>
        <p className="bo-muted">{automation.description}</p>
      </div>
      <button className="bo-button" type="button" onClick={() => onEdit(automation)}>
        <PiGearSix aria-hidden="true" />Ouvrir le studio
      </button>
      {trigger === 'manual' && <button className="bo-button bo-primary" type="button" onClick={() => onSend(automation)}>
        <PiPaperPlaneTilt aria-hidden="true" />Nouvel envoi
      </button>}
    </header>
    <div className="bo-email-flow-track">
      <FlowNode icon={meta.triggerIcon} eyebrow="Déclencheur" title={meta.trigger} tone="trigger" />
      <Connector delay={automation.delayMinutes === 0 ? '0 min' : `${automation.delayMinutes} min`} />
      <FlowNode icon={PiCheckCircle} eyebrow="Validation" title={meta.filter} />
      <Connector delay=" " />
      <FlowNode icon={PiClock} eyebrow="Fenêtre" title={`${automation.sendWindowStart}–${automation.sendWindowEnd}`} tone="time" />
      <Connector delay=" " />
      <FlowNode icon={PiEnvelope} eyebrow="Modèle" title={automation.templateName || meta.action} tone="email" />
    </div>
    <footer className="bo-email-flow-stats">
      <span><strong>{automation.scheduled || 0}</strong> en attente</span>
      <span><strong>{automation.sent || 0}</strong> envoyés</span>
      <span><strong>{automation.skipped || 0}</strong> ignorés</span>
      <span className={automation.failed ? 'bo-email-stat-error' : ''}><strong>{automation.failed || 0}</strong> en erreur</span>
    </footer>
  </article>
}
