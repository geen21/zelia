import React, { useState } from 'react'
import EmailPreview, { useEmailPreview } from './EmailPreview'
import { PiArchive, PiArrowRight, PiCheck, PiClock, PiEnvelope, PiGearSix, PiPaperPlaneTilt, PiPower, PiUserSwitch } from 'react-icons/pi'
import { adminApi, adminError } from '../../../lib/adminApi'
import { RecordPanel } from '../AdminControls'
import { TRIGGERS, triggerOf, compatibleModels } from './studioConfig'

function Step({ icon: Icon, label, children, tone, onClick }) {
  return <button type="button" onClick={onClick} className={`bo-email-studio-step${tone ? ` bo-email-studio-step-${tone}` : ''}`}>
    <span className="bo-email-studio-step-icon"><Icon aria-hidden="true" /></span>
    <small>{label}</small>
    <strong>{children}</strong>
  </button>
}

export default function AutomationEditor({
  automation,
  templates,
  onClose,
  onSaved,
  onEditTemplate,
  onManualSend, onActivity
}) {
  const [form, setForm] = useState(() => ({
    ...automation,
    triggerType: triggerOf(automation)
  }))
  const [reason, setReason] = useState('Mise à jour du flux email depuis le studio.')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dirty, setDirty] = useState(false)
  const preview = useEmailPreview(`/email/templates/${form.templateId}/preview`, form.templateId ? {} : null)
  const focus = name => event => event.currentTarget.form.elements.namedItem(name).focus()

  const selectedTemplate = templates.find((template) => template.id === form.templateId)
  const update = (key, value) => {
    setDirty(true)
    setForm((previous) => ({ ...previous, [key]: value, ...(key === 'triggerType' && { templateId: '' }) }))
    setNotice('')
  }

  const save = async (event) => {
    event.preventDefault()
    setBusy('save')
    setError('')
    try {
      await adminApi.patch(`/email/automations/${automation.id}`, {
        name: form.name.trim(),
        description: form.description || '',
        enabled: Boolean(form.enabled),
        delay_minutes: Number(form.delayMinutes),
        send_window_start: form.sendWindowStart,
        send_window_end: form.sendWindowEnd,
        trigger_type: form.triggerType,
        template_id: form.templateId,
        reason: reason.trim()
      })
      setNotice('Flux enregistré.')
      setDirty(false)
      onSaved?.()
    } catch (failure) {
      setError(adminError(failure))
    } finally {
      setBusy('')
    }
  }

  const archive = async () => {
    setBusy('archive')
    setError('')
    try {
      await adminApi.post(`/email/automations/${automation.id}/archive`, {
        reason: reason.trim()
      })
      onSaved?.()
      onClose()
    } catch (failure) {
      setError(adminError(failure))
      setBusy('')
    }
  }

  return <RecordPanel title="Studio du flux" onClose={onClose} initial={{ automation }}>
    {() => <form className="bo-email-workflow-studio" onSubmit={save}>
      <header className="bo-email-studio-heading">
        <div>
          <span className="bo-eyebrow">{form.isSystem ? 'Flux Zélia' : 'Flux personnalisé'}</span>
          <h3>{form.name}</h3>
          <p className="bo-muted">{form.description || 'Configure le déclencheur, le délai et le modèle utilisé.'}</p>
        </div>
        <label className="bo-email-toggle">
          <input type="checkbox" checked={form.enabled} onChange={(event) => update('enabled', event.target.checked)} />
          <PiPower aria-hidden="true" />
          <span>{form.enabled ? 'Actif' : 'En pause'}</span>
        </label>
      </header>

      <div className="bo-email-canvas" aria-label="Canvas du workflow email">
        <Step onClick={focus('trigger')} icon={PiUserSwitch} label="1 · Déclencheur" tone="trigger">{TRIGGERS[form.triggerType]?.short}</Step>
        <span className="bo-email-canvas-link"><PiArrowRight aria-hidden="true" /></span>
        <Step onClick={focus('delay')} icon={PiClock} label="2 · Attente" tone="time">{Number(form.delayMinutes) === 0 ? 'Immédiat' : `${form.delayMinutes} min`}</Step>
        <span className="bo-email-canvas-link"><PiArrowRight aria-hidden="true" /></span>
        <Step onClick={focus('model')} icon={PiEnvelope} label="3 · Email" tone="email">{selectedTemplate?.name || 'Choisir un modèle'}</Step>
        <span className="bo-email-canvas-link"><PiArrowRight aria-hidden="true" /></span>
        <Step onClick={dirty ? focus('save') : onActivity} icon={PiGearSix} label="4 · Suivi">{dirty ? 'Enregistrer avant de quitter' : 'Voir les envois'}</Step>
      </div>

      <div className="bo-email-studio-grid">
        <section className="bo-email-studio-properties">
          <h3>Propriétés du flux</h3>
          <div className="bo-form-grid">
            <label className="bo-form-wide">Nom du flux<input required maxLength="120" value={form.name} onChange={(event) => update('name', event.target.value)} /></label>
            <label className="bo-form-wide">Description<textarea rows="3" maxLength="1000" value={form.description || ''} onChange={(event) => update('description', event.target.value)} /></label>
            <label className="bo-form-wide">Déclencheur<select name="trigger" value={form.triggerType} onChange={(event) => update('triggerType', event.target.value)}>
              {Object.entries(TRIGGERS).filter(([key]) => !form.isSystem || key === form.triggerType).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
            </select></label>
            <label>Délai<div className="bo-email-input-suffix"><input name="delay" required type="number" min="0" max="10080" value={form.delayMinutes} onChange={(event) => update('delayMinutes', event.target.value)} /><span>minutes</span></div></label>
            <label>Fuseau horaire<input readOnly value={form.timezone} /></label>
            <label>Début de plage<input type="time" required value={form.sendWindowStart} onChange={(event) => update('sendWindowStart', event.target.value)} /></label>
            <label>Fin de plage<input type="time" required value={form.sendWindowEnd} onChange={(event) => update('sendWindowEnd', event.target.value)} /></label>
            <label className="bo-form-wide">Modèle d’email<select name="model" required value={form.templateId || ''} onChange={(event) => update('templateId', event.target.value)}>
              <option value="">Choisir un modèle</option>
              {compatibleModels(templates, form.triggerType).map(template => <option key={template.id} value={template.id}>{template.name}</option>)}
            </select></label>
          </div>
          {dirty && <p className="bo-hint">Enregistre tes changements avant de quitter le flux ou de préparer un envoi.</p>}
          {form.templateId && <button disabled={dirty || !!busy} className="bo-button" type="button" onClick={() => onEditTemplate(form.templateId)}><PiEnvelope aria-hidden="true" />Modifier le contenu de ce mail</button>}
          {form.triggerType === 'manual' && <button disabled={dirty || !!busy} className="bo-button bo-primary" type="button" onClick={() => onManualSend(form)}><PiPaperPlaneTilt aria-hidden="true" />Créer un envoi manuel</button>}
        </section>

        {form.templateId && <EmailPreview preview={preview} />}
      </div>

      <label className="bo-form-wide">Motif de modification<textarea rows="3" required maxLength="1000" value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      {error && <p className="bo-error" role="alert">{error}</p>}
      {notice && <p className="bo-success" role="status">{notice}</p>}
      <div className="bo-actions bo-email-editor-actions">
        {!form.isSystem && <button className="bo-button bo-danger" type="button" disabled={busy === 'archive'} onClick={archive}><PiArchive aria-hidden="true" />Archiver</button>}
        <button name="save" className="bo-button bo-primary" type="submit" disabled={!!busy || !reason.trim()}><PiCheck aria-hidden="true" />{busy === 'save' ? 'Enregistrement…' : 'Enregistrer le flux'}</button>
      </div>
    </form>}
  </RecordPanel>
}
