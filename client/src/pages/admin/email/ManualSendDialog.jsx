import React, { useState } from 'react'
import { PiCalendar, PiPaperPlaneTilt } from 'react-icons/pi'
import { adminApi, adminError } from '../../../lib/adminApi'
import { RecordPanel } from '../AdminControls'
import EmailPreview, { useEmailPreview } from './EmailPreview'

export default function ManualSendDialog({ automation, onClose, onSent }) {
  const [form, setForm] = useState({
    email: '',
    firstName: '',
    body: '',
    actionUrl: '',
    sendAt: '',
    confirmed: false,
    reason: `Envoi manuel créé depuis le flux « ${automation.name} ».`
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const preview = useEmailPreview(`/email/automations/${automation.id}/manual-preview`, {
    firstName: form.firstName, body: form.body, actionUrl: form.actionUrl
  })
  const update = (key, value) => {
    setForm((previous) => ({ ...previous, confirmed: false, [key]: value }))
    setError('')
  }

  const submit = async (event) => {
    event.preventDefault()
    if (success || busy || !preview.data) return
    if (!form.confirmed) {
      setError('Confirme explicitement cet envoi.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const { data } = await adminApi.post(`/email/automations/${automation.id}/send`, {
        email: form.email,
        firstName: form.firstName,
        body: form.body,
        actionUrl: form.actionUrl,
        sendAt: form.sendAt ? new Date(form.sendAt).toISOString() : undefined,
        confirmed: true,
        templateId: preview.data.templateId,
        version: preview.data.version,
        reason: form.reason
      })
      setSuccess(`Envoi ajouté à la file (${data.runId}). Consultez Envois pour le modifier ou l’annuler.`)
      onSent?.()
    } catch (failure) {
      setError(adminError(failure))
    } finally {
      setBusy(false)
    }
  }

  return <RecordPanel title={`Envoi manuel · ${automation.name}`} onClose={onClose} initial={{}}>
    {() => <form className="bo-email-manual-send" onSubmit={submit}>
      <div className="bo-email-create-intro">
        <PiCalendar aria-hidden="true" />
        <div><h3>Programme un email ciblé</h3><p className="bo-muted">Aucun envoi ne part à l’ouverture de cet écran. Le run est créé uniquement après ta confirmation.</p></div>
      </div>
      <div className="bo-form-grid">
        <label className="bo-form-wide">Destinataire<input type="email" required maxLength="254" value={form.email} onChange={(event) => update('email', event.target.value)} /></label>
        <label className="bo-form-wide">Prénom<input maxLength="120" value={form.firstName} onChange={(event) => update('firstName', event.target.value)} /></label>
        <label className="bo-form-wide">Message propre à cet envoi<textarea rows="7" maxLength="10000" value={form.body} onChange={(event) => update('body', event.target.value)} /></label>
        <label className="bo-form-wide">Lien principal optionnel<input type="url" maxLength="2000" placeholder="https://…" value={form.actionUrl} onChange={(event) => update('actionUrl', event.target.value)} /></label>
        <label className="bo-form-wide">Date et heure locales (facultatif)<input type="datetime-local" value={form.sendAt} onChange={(event) => update('sendAt', event.target.value)} /></label>
      </div>
      <p>Sans date : délai du flux. Plage de départ : {automation.sendWindowStart}–{automation.sendWindowEnd} (Paris).</p>
      {preview.data?.enabled === false && <p className="bo-hint">Flux en pause : aucun départ avant sa réactivation.</p>}
      <EmailPreview preview={preview} />
      <label>Motif<textarea rows="3" required maxLength="1000" value={form.reason} onChange={(event) => update('reason', event.target.value)} /></label>
      <label className="bo-email-confirm-send"><input type="checkbox" disabled={!preview.data || !!success} checked={form.confirmed} onChange={(event) => update('confirmed', event.target.checked)} />Je confirme la création de cet envoi.</label>
      {error && <p className="bo-error" role="alert">{error}</p>}
      {success && <p className="bo-success" role="status">{success}</p>}
      <div className="bo-actions bo-email-editor-actions">
        <button type="button" className="bo-button" disabled={busy} onClick={onClose}>Fermer</button>
        <button type="submit" className="bo-button bo-primary" disabled={busy || !!success || !preview.data || !form.confirmed}><PiPaperPlaneTilt aria-hidden="true" />{busy ? 'Programmation…' : 'Créer l’envoi'}</button>
      </div>
    </form>}
  </RecordPanel>
}
