import React, { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { trackSiteEvent } from '../lib/analytics.js'
import './FormationInfoForm.css'

const blank = { firstName: '', lastName: '', email: '', message: '', shareWithSchool: false }

function getContactApi(api, source) {
  return source === 'partner' ? api.ecolesAPI : api.formationsAPI
}

export default function FormationInfoForm({ id, source = 'national', active = true, className = '' }) {
  const location = useLocation()
  const anchor = location.hash === '#demande-informations'
  const element = useRef(null)
  const changed = useRef(false)
  const contacting = useRef(false)
  const [open, setOpen] = useState(anchor)
  const [form, setForm] = useState(blank)
  const [recipient, setRecipient] = useState(null)
  const [recipientError, setRecipientError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    if (anchor) {
      setOpen(true)
      element.current?.scrollIntoView({ block: 'start' })
    }
  }, [anchor])

  useEffect(() => {
    if (!open || !active || !id) return
    const controller = new AbortController()
    setRecipientError(false)
    import('../lib/api.js').then(async (api) => {
      const { data } = await getContactApi(api, source).infoRecipient(id, { signal: controller.signal })
      if (controller.signal.aborted) return
      if (!data || !Object.hasOwn(data, 'schoolRecipient')) throw new Error('Invalid recipient response')
      setRecipient(data.schoolRecipient)
    }).catch((failure) => {
      if (controller.signal.aborted) return
      console.error('Formation request recipient unavailable', failure.response?.status || failure.name)
      setRecipientError(true)
    })
    if (source === 'partner' || localStorage.getItem('supabase_auth_token') || Object.keys(localStorage).some((key) => /^sb-.+-auth-token$/.test(key))) {
      Promise.all([import('../lib/supabase.js'), import('../lib/api.js')]).then(async ([{ supabase }, { usersAPI }]) => {
        const { data, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!data.session?.user) return
        const { data: profile } = await usersAPI.getProfile()
        if (controller.signal.aborted || changed.current) return
        setForm((form) => ({
          ...form,
          firstName: profile.profile?.first_name || '',
          lastName: profile.profile?.last_name || '',
          email: data.session.user.email || ''
        }))
      }).catch((failure) => {
        if (!controller.signal.aborted) console.warn('Could not prefill formation contact form', failure.response?.status || failure.name)
      })
    }
    return () => controller.abort()
  }, [id, open, source, active, revision])

  const update = (key, value) => {
    changed.current = true
    setForm((form) => ({ ...form, [key]: value }))
  }

  const submit = async (event) => {
    event.preventDefault()
    if (contacting.current) return
    contacting.current = true
    setBusy(true)
    setError('')
    trackSiteEvent('formation_info_requested', { formation_source: source })
    try {
      const api = await import('../lib/api.js')
      const { data } = await getContactApi(api, source).requestInfo(id, {
        ...form, ...(form.shareWithSchool ? { schoolRecipientId: recipient.id } : {})
      })
      if (typeof data.sharedWithSchool !== 'boolean') throw new Error('Invalid formation request response')
      setSuccess(data.sharedWithSchool ? `C’est envoyé à Zélia et à ${recipient.name} !` : 'C’est envoyé à Zélia !')
      setForm(blank)
      trackSiteEvent('generate_lead', { formation_source: source })
    } catch (failure) {
      console.error('Formation information request failed', failure.response?.status || failure.name)
      setError(failure.response?.data?.message || 'Impossible d’envoyer ta demande. Réessaie dans un instant.')
      if (failure.response?.data?.code === 'FORMATION_RECIPIENT_CHANGED') {
        setRecipient(null)
        update('shareWithSchool', false)
        setRevision((value) => value + 1)
      }
      trackSiteEvent('formation_info_failed', { formation_source: source, error_stage: 'request_info' })
    } finally {
      contacting.current = false
      setBusy(false)
    }
  }

  return <section className={`formation-info ${className}`} id="demande-informations" aria-labelledby="formation-info-title" ref={element}>
    <h2 id="formation-info-title">Demande d’informations</h2>
    {!active ? <p>Cette formation n’accepte plus de nouvelles demandes.</p> : <>
      <p>Une question sur cette formation ? Écris à Zélia.</p>
      {success ? <p role="status">{success}</p> : !open ?
        <button type="button" className="zelia-button" onClick={() => setOpen(true)}>Ouvrir le formulaire</button> :
        <form className="formation-info-fields" onSubmit={submit}>
          <div className="formation-info-names">
            <label>Prénom<input required autoComplete="given-name" maxLength={80} value={form.firstName} onChange={(event) => update('firstName', event.target.value)} /></label>
            <label>Nom<input required autoComplete="family-name" maxLength={80} value={form.lastName} onChange={(event) => update('lastName', event.target.value)} /></label>
          </div>
          <label>Adresse e-mail<input required type="email" autoComplete="email" maxLength={254} value={form.email} onChange={(event) => update('email', event.target.value)} /></label>
          <label>Ta question (facultatif)<textarea rows={3} maxLength={2000} value={form.message} onChange={(event) => update('message', event.target.value)} /></label>
          {recipient && <label className="formation-info-sharing">
            <input type="checkbox" checked={form.shareWithSchool} onChange={(event) => update('shareWithSchool', event.target.checked)} />
            <span>J’autorise Zélia à transmettre les informations de ce formulaire à {recipient.name} pour me répondre.</span>
          </label>}
          {recipientError && <div role="status">Impossible de vérifier le destinataire école. Tu peux écrire à Zélia seulement. <button type="button" onClick={() => setRevision((value) => value + 1)}>Réessayer</button></div>}
          <small>Sans ton accord, ta demande reste chez Zélia. Ton bilan d’orientation n’est pas joint.</small>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="zelia-button" disabled={busy}>{busy ? 'Envoi…' : 'Envoyer ma demande'}</button>
        </form>}
    </>}
  </section>
}
