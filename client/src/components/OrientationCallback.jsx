import React, { useEffect, useState } from 'react'
import { PiCalendarCheck } from 'react-icons/pi'
import { orientationCallbackAPI } from '../lib/api.js'
import { isValidPhoneNumber, normalizePhoneNumber } from '../lib/phoneNumber.js'

const parisDay = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
})
const parisTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
const dayOf = (slot) => parisDay.format(new Date(slot.starts_at))
const timeOf = (slot) => parisTime.format(new Date(slot.starts_at))

export default function OrientationCallback({ id, sectionRef }) {
  const [skipped, setSkipped] = useState(false)
  const [slots, setSlots] = useState([])
  const [booking, setBooking] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [day, setDay] = useState('')
  const [slotId, setSlotId] = useState('')
  const [canReusePhone, setCanReusePhone] = useState(false)
  const [phone, setPhone] = useState('')
  const [phoneError, setPhoneError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    orientationCallbackAPI.get({ signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return
      if (!Array.isArray(data.slots)) throw new Error('Invalid callback slots response')
      setSlots(data.slots)
      setBooking(data.booking)
      setCanReusePhone(data.canReusePhone === true)
    }).catch((failure) => {
      if (controller.signal.aborted) return
      console.error('Could not load orientation callback', failure.response?.status || failure.name)
      setError('Impossible de charger les créneaux. Réessaie dans un instant.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [refresh])

  const showSlots = () => {
    setSkipped(false)
    setLoading(true)
    setError('')
    setDay('')
    setSlotId('')
    setRefresh((value) => value + 1)
  }

  const reserve = async (event) => {
    event.preventDefault()
    if (busy) return
    const bookingPhone = canReusePhone ? undefined : normalizePhoneNumber(phone)
    if (!canReusePhone && !isValidPhoneNumber(bookingPhone)) {
      setPhoneError('Indique un numéro de téléphone valide.')
      return
    }
    setError('')
    setPhoneError('')
    setBusy(true)
    try {
      const { data } = await orientationCallbackAPI.book(slotId, bookingPhone)
      if (!data.booking?.id || !data.booking?.starts_at) throw new Error('Invalid callback booking response')
      setPhone('')
      setBooking(data.booking)
    } catch (failure) {
      console.error('Could not reserve orientation callback', failure.response?.status || failure.name)
      setError(failure.response?.data?.message || 'Impossible de confirmer ton rendez-vous. Réessaie dans un instant.')
      if (failure.response?.data?.code === 'CALLBACK_PHONE_REQUIRED') setCanReusePhone(false)
      if (failure.response?.status === 409) {
        setSlotId('')
        setDay('')
        setRefresh((value) => value + 1)
      }
    } finally {
      setBusy(false)
    }
  }

  const addToCalendar = async () => {
    setError('')
    setBusy(true)
    try {
      const { data } = await orientationCallbackAPI.calendar(booking.id)
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'rendez-vous-zelia.ics'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      console.error('Could not download orientation callback', failure.response?.status || failure.name)
      setError('Impossible de télécharger ton rappel. Réessaie dans un instant.')
      if (failure.response?.status === 404) setRefresh((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  const days = [...new Set(slots.map(dayOf))]
  return <section ref={sectionRef} className="zelia-card bilan-card orientation-callback" id={id} tabIndex={id ? -1 : undefined} aria-labelledby="orientation-callback-title">
    <div className="bilan-card-heading">
      <h2 className="bilan-section-title" id="orientation-callback-title">On en parle avec un conseiller ?</h2>
      <PiCalendarCheck className="bilan-section-icon" aria-hidden="true" />
    </div>
    {booking ? <>
      <p role="status">C’est noté ! Un conseiller Zélia t’appellera le {dayOf(booking)} à {timeOf(booking)} (heure de Paris).</p>
      <button type="button" className="secondary-action" disabled={busy} onClick={addToCalendar}>Ajouter à mon agenda</button>
      <small>Ouvre le fichier téléchargé dans ton agenda pour ajouter le rendez-vous et son rappel.</small>
    </> : skipped ? <>
      <p>Pas de souci, tes résultats restent à toi !</p>
      <button type="button" className="secondary-action" onClick={showSlots}>Voir les créneaux</button>
    </> : <>
      <p>Fais le point sur tes pistes avec un conseiller Zélia. Cet appel est facultatif et indépendant des échanges avec les écoles.</p>
      {loading && <p role="status">Vérification des créneaux…</p>}
      {!loading && !error && !days.length && <p role="status">Aucun créneau n’est ouvert pour le moment. Tu peux continuer sans réserver.</p>}
      {!loading && days.length > 0 && (
        <form onSubmit={reserve} className="orientation-callback-form">
          <label><span id="callback-day-label">Jour</span><select aria-labelledby="callback-day-label" required disabled={busy} value={day} onChange={(event) => { setDay(event.target.value); setSlotId(''); setPhoneError('') }}>
            <option value="">Choisis un jour</option>
            {days.map((value) => <option key={value}>{value}</option>)}
          </select></label>
          <label><span id="callback-time-label">Heure de Paris</span><select aria-labelledby="callback-time-label" required disabled={busy || !day} value={slotId} onChange={(event) => { setSlotId(event.target.value); setPhoneError('') }}>
            <option value="">Choisis une heure</option>
            {slots.filter((slot) => dayOf(slot) === day).map((slot) => <option key={slot.id} value={slot.id}>{timeOf(slot)}</option>)}
          </select></label>
          {slotId && (canReusePhone
            ? <small>Pour cet appel, Zélia utilisera le numéro que tu as déjà renseigné.</small>
            : <>
              <label><span>Ton numéro pour l’appel avec Zélia</span>
                <input type="tel" name="callbackPhone" inputMode="tel" autoComplete="tel" maxLength={32}
                  value={phone} placeholder="06 12 34 56 78" required disabled={busy}
                  aria-describedby="callback-phone-hint" aria-invalid={Boolean(phoneError)}
                  onChange={(event) => { setPhone(event.target.value); setPhoneError('') }} />
              </label>
              <small id="callback-phone-hint">Ce numéro sert uniquement à ce rendez-vous. Il ne sera pas transmis aux écoles.</small>
              {phoneError && <p className="orientation-selection-error" role="alert">{phoneError}</p>}
            </>)}
          <button type="submit" className="primary-action" disabled={busy || !slotId}>{busy ? 'Réservation…' : 'Confirmer le rendez-vous'}</button>
        </form>
      )}
      <div className="orientation-callback-actions">
        {!loading && (error || !days.length) && <button type="button" className="secondary-action" disabled={busy} onClick={showSlots}>Actualiser les créneaux</button>}
        <button type="button" className="secondary-action" disabled={busy} onClick={() => { setError(''); setPhone(''); setPhoneError(''); setSkipped(true) }}>Non merci</button>
        {!loading && !error && !days.length && <a className="orientation-appointment-link" href="mailto:support@zelia.io">Écrire à Zélia</a>}
      </div>
    </>}
    {error && !skipped && <p className="orientation-selection-error" role="alert">{error}</p>}
  </section>
}
