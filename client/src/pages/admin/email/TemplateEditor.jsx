import React, { useEffect, useState } from 'react'
import { PiCheck, PiPaperPlaneTilt } from 'react-icons/pi'
import EmailPreview, { useEmailPreview } from './EmailPreview'
import { adminApi, adminError } from '../../../lib/adminApi'
import { EMAIL_CONTENT_FIELDS, mergeEmailContent } from '../../../lib/emailAutomationContent'
import { RecordPanel } from '../AdminControls'
import { RENDERERS } from './studioConfig'

const DEFAULT_TEMPLATE = {
  name: '',
  description: '',
  renderer: 'simple',
  subject: 'Message de Zélia',
  preheader: 'Une information de l’équipe Zélia.',
  introText: '',
  ctaLabel: 'Découvrir Zélia'
}

function payload(form) {
  return {
    name: form.name,
    description: form.description,
    renderer: form.renderer,
    subject: form.subject,
    preheader: form.preheader,
    intro_text: form.introText,
    cta_label: form.ctaLabel,
    content: mergeEmailContent(form.renderer, form.content)
  }
}

export default function TemplateEditor({ templateId, onClose, onSaved }) {
  const [currentId, setCurrentId] = useState(templateId || null)
  const [form, setForm] = useState(() => ({
    ...DEFAULT_TEMPLATE,
    content: mergeEmailContent(DEFAULT_TEMPLATE.renderer)
  }))
  const [loading, setLoading] = useState(Boolean(templateId))
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const preview = useEmailPreview('/email/templates/preview', loading ? null : payload(form))
  const [reason, setReason] = useState(templateId
    ? 'Modification du modèle email depuis le studio.'
    : 'Création d’un nouveau modèle email depuis le studio.')

  const update = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setNotice('')
  }
  const updateContent = (key, value) => {
    setForm((previous) => ({
      ...previous,
      content: { ...previous.content, [key]: value }
    }))
    setNotice('')
  }
  const changeRenderer = (renderer) => {
    setForm((previous) => ({
      ...previous,
      renderer,
      content: mergeEmailContent(renderer)
    }))
    setNotice('')
  }

  useEffect(() => {
    if (!templateId) return
    const controller = new AbortController()
    adminApi.get(`/email/templates/${templateId}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        const next = {
          ...DEFAULT_TEMPLATE,
          ...data.template,
          content: mergeEmailContent(data.template.renderer, data.template.content)
        }
        setForm(next)
        setLoading(false)
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          setError(adminError(failure))
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, [templateId])

  const save = async (event) => {
    event.preventDefault()
    setBusy('save')
    setError('')
    try {
      const body = { ...payload(form), reason }
      const response = currentId
        ? await adminApi.patch(`/email/templates/${currentId}`, body)
        : await adminApi.post('/email/templates', body)
      const savedId = response.data?.template?.id
      if (!currentId && savedId) setCurrentId(savedId)
      setNotice('Modèle enregistré.')
      onSaved?.()
    } catch (failure) {
      setError(adminError(failure))
    } finally {
      setBusy('')
    }
  }

  const sendTest = async () => {
    if (!currentId) {
      setError('Enregistre ce modèle une première fois avant d’envoyer un test.')
      return
    }
    setBusy('test')
    setError('')
    setNotice('')
    try {
      const { data } = await adminApi.post(`/email/templates/${currentId}/test`, payload(form))
      setNotice(`Test envoyé à ${data.recipient}.`)
    } catch (failure) {
      setError(adminError(failure))
    } finally {
      setBusy('')
    }
  }

  return <RecordPanel title={currentId ? 'Éditer le mail' : 'Créer un modèle d’email'} onClose={onClose} initial={{}}>
    {() => loading ? <p role="status">Chargement…</p> : <form className="bo-email-template-editor" onSubmit={save}>
      <section className="bo-email-template-fields">
        <div className="bo-email-template-header">
          <div><span className="bo-eyebrow">Bibliothèque d’emails</span><h3>{form.name || 'Nouveau modèle'}</h3></div>
          <span className="bo-badge">{RENDERERS[form.renderer]?.label || form.renderer}</span>
        </div>
        <div className="bo-form-grid">
          <label className="bo-form-wide">Sujet<input required maxLength="180" value={form.subject} onChange={(event) => update('subject', event.target.value)} /></label>
          <label className="bo-form-wide">Introduction<textarea rows="3" maxLength="1200" value={form.introText} onChange={(event) => update('introText', event.target.value)} /></label>
          {form.renderer === 'simple' && <label className="bo-form-wide">Corps du mail<textarea rows="8" maxLength="4000" value={form.content.body} onChange={event => updateContent('body', event.target.value)} /></label>}
          <label className="bo-form-wide">Nom du modèle<input required maxLength="120" value={form.name} onChange={(event) => update('name', event.target.value)} /></label>
          <label className="bo-form-wide">Description<textarea rows="2" maxLength="1000" value={form.description} onChange={(event) => update('description', event.target.value)} /></label>
          <label className="bo-form-wide">Structure du mail<select value={form.renderer} onChange={(event) => changeRenderer(event.target.value)}>
            {Object.entries(RENDERERS).map(([value, item]) => <option key={value} value={value}>{item.label} — {item.description}</option>)}
          </select></label>
          <label className="bo-form-wide">Texte d’aperçu<input maxLength="240" value={form.preheader} onChange={(event) => update('preheader', event.target.value)} /></label>
          <label className="bo-form-wide">Bouton principal<input maxLength="80" value={form.ctaLabel} onChange={(event) => update('ctaLabel', event.target.value)} /></label>
          {EMAIL_CONTENT_FIELDS[form.renderer].filter(field => field.key !== 'body').map((field) => <label key={field.key} className="bo-form-wide">
            {field.label}
            {field.multiline
              ? <textarea rows={field.key === 'body' ? 8 : 3} maxLength={field.maxLength} value={form.content[field.key] || ''} onChange={(event) => updateContent(field.key, event.target.value)} />
              : <input maxLength={field.maxLength} value={form.content[field.key] || ''} onChange={(event) => updateContent(field.key, event.target.value)} />}
            {field.help && <small className="bo-email-field-help">{field.help}</small>}
          </label>)}
        </div>
        <label>Motif<textarea rows="3" required maxLength="1000" value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        {error && <p className="bo-error" role="alert">{error}</p>}
        {notice && <p className="bo-success" role="status">{notice}</p>}
        <div className="bo-actions bo-email-editor-actions">
          {currentId && <button type="button" className="bo-button" disabled={busy === 'test'} onClick={sendTest}><PiPaperPlaneTilt aria-hidden="true" />{busy === 'test' ? 'Envoi…' : 'Envoyer un test'}</button>}
          <button type="submit" className="bo-button bo-primary" disabled={busy === 'save' || !reason.trim()}><PiCheck aria-hidden="true" />{busy === 'save' ? 'Enregistrement…' : 'Enregistrer le mail'}</button>
        </div>
      </section>
      <EmailPreview preview={preview} />
    </form>}
  </RecordPanel>
}
