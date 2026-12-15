import React, { useState } from 'react'
import { PiCheck, PiFlowArrow } from 'react-icons/pi'
import { adminApi, adminError } from '../../../lib/adminApi'
import { RecordPanel } from '../AdminControls'
import { RENDERERS, TRIGGERS, compatibleModels } from './studioConfig'

export default function CreateAutomationDialog({ templates, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: '',
    description: '',
    triggerType: 'manual',
    templateId: templates.find((template) => template.renderer === 'simple')?.id || templates[0]?.id || '',
    delayMinutes: 0
  })
  const [reason, setReason] = useState('Création d’un nouveau flux email depuis le studio.')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const update = (key, value) => setForm((previous) => ({ ...previous, [key]: value }))

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await adminApi.post('/email/automations', {
        name: form.name,
        description: form.description,
        trigger_type: form.triggerType,
        template_id: form.templateId,
        delay_minutes: Number(form.delayMinutes),
        reason
      })
      onSaved?.()
      onClose()
    } catch (failure) {
      setError(adminError(failure))
      setBusy(false)
    }
  }

  return <RecordPanel title="Créer une automation" onClose={onClose} initial={{}}>
    {() => <form className="bo-email-studio-create" onSubmit={submit}>
      <div className="bo-email-create-intro">
        <PiFlowArrow aria-hidden="true" />
        <div><h3>Construis ton propre flux</h3><p className="bo-muted">L’automation démarre en pause. Tu choisis quand l’activer après l’aperçu et le test.</p></div>
      </div>
      <div className="bo-form-grid">
        <label className="bo-form-wide">Nom de l’automation<input required maxLength="120" placeholder="Ex. Relance portes ouvertes" value={form.name} onChange={(event) => update('name', event.target.value)} /></label>
        <label className="bo-form-wide">Description<textarea rows="3" maxLength="1000" value={form.description} onChange={(event) => update('description', event.target.value)} /></label>
        <label className="bo-form-wide">Déclencheur<select value={form.triggerType} onChange={(event) => setForm({ ...form, triggerType: event.target.value, templateId: compatibleModels(templates, event.target.value)[0]?.id || '' })}>
          {Object.entries(TRIGGERS).map(([value, item]) => <option key={value} value={value}>{item.label} — {item.description}</option>)}
        </select></label>
        <label className="bo-form-wide">Modèle d’email<select required value={form.templateId} onChange={(event) => update('templateId', event.target.value)}>
          <option value="">Choisir un modèle</option>
          {compatibleModels(templates, form.triggerType).map((template) => <option key={template.id} value={template.id}>{template.name} · {RENDERERS[template.renderer]?.label || template.renderer}</option>)}
        </select></label>
        <label>Délai initial<div className="bo-email-input-suffix"><input type="number" min="0" max="10080" required value={form.delayMinutes} onChange={(event) => update('delayMinutes', event.target.value)} /><span>minutes</span></div></label>
      </div>
      <label>Motif<textarea rows="3" required maxLength="1000" value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      {error && <p className="bo-error" role="alert">{error}</p>}
      <div className="bo-actions bo-email-editor-actions">
        <button type="button" className="bo-button" disabled={busy} onClick={onClose}>Annuler</button>
        <button type="submit" className="bo-button bo-primary" disabled={busy || !form.templateId}><PiCheck aria-hidden="true" />{busy ? 'Création…' : 'Créer le flux'}</button>
      </div>
    </form>}
  </RecordPanel>
}
