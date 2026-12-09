import React, { useEffect, useState } from 'react'
import { PiCalendarCheck } from 'react-icons/pi'
import { orientationCallbackAPI } from '../lib/api.js'

const parisDay = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
})
const parisTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
const dayOf = (slot) => parisDay.format(new Date(slot.starts_at))
const timeOf = (slot) => parisTime.format(new Date(slot.starts_at))

export default function OrientationCallback() {
  const [mode, setMode] = useState('offer')
  const [slots, setSlots] = useState([])
  const [booking, setBooking] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [day, setDay] = useState('')
  const [slotId, setSlotId] = useState('')
  const [phone, setPhone] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    orientationCallbackAPI.get({ signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return
      if (!Array.isArray(data.slots)) throw new Error('Invalid callback slots response')
      setSlots(data.slots)
      setBooking(data.booking)
    }).catch((failure) => {
      if (controller.signal.aborted) return
      console.error('Could not load orientation callback', failure.response?.status || failure.name)
      setError('Impossible de charger les créneaux. Réessaie dans un instant.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [refresh])

  const reserve = async (event) => {
    event.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const { data } = await orientationCallbackAPI.book({ slotId, phone })
      if (!data.booking?.id || !data.booking?.starts_at) throw new Error('Invalid callback booking response')
      setBooking(data.booking)
      setPhone('')
    } catch (failure) {
      console.error('Could not reserve orientation callback', failure.response?.status || failure.name)
      setError(failure.response?.data?.message || 'Impossible de confirmer ton rendez-vous. Réessaie dans un instant.')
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
  return <section className="persona-card orientation-callback" aria-labelledby="orientation-callback-title">
    <span className="persona-kicker"><PiCalendarCheck aria-hidden="true" /> Et maintenant ?</span>
    <h2 className="persona-name" id="orientation-callback-title">On en parle avec un conseiller ?</h2>
    {booking ? <>
      <p role="status">C’est noté ! Un conseiller Zélia t’appellera le {dayOf(booking)} à {timeOf(booking)} (heure de Paris).</p>
      <button type="button" className="secondary-action" disabled={busy} onClick={addToCalendar}>Ajouter à mon agenda</button>
      <small>Ouvre le fichier téléchargé dans ton agenda pour ajouter le rendez-vous et son rappel.</small>
    </> : mode === 'skipped' ? <>
      <p>Pas de souci, tes résultats restent à toi !</p>
      <button type="button" className="secondary-action" onClick={() => setMode('slots')}>Voir les créneaux</button>
    </> : <>
      <p>Si tu veux faire le point sur tes pistes, choisis quand on peut t’appeler. C’est toi qui décides !</p>
      {mode === 'slots' && <>
        {loading ? <p role="status">On regarde les créneaux…</p>
          : days.length ? <form onSubmit={reserve} className="orientation-callback-form">
            <label><span id="callback-day-label">Jour</span><select aria-labelledby="callback-day-label" required value={day} onChange={(event) => { setDay(event.target.value); setSlotId('') }}>
              <option value="">Choisis un jour</option>
              {days.map((value) => <option key={value}>{value}</option>)}
            </select></label>
            <label><span id="callback-time-label">Heure de Paris</span><select aria-labelledby="callback-time-label" required disabled={!day} value={slotId} onChange={(event) => setSlotId(event.target.value)}>
              <option value="">Choisis une heure</option>
              {slots.filter((slot) => dayOf(slot) === day).map((slot) => <option key={slot.id} value={slot.id}>{timeOf(slot)}</option>)}
            </select></label>
            <label>Numéro pour te joindre<input required type="tel" autoComplete="tel" maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
            <small>Ce numéro sert à te rappeler pour ce rendez-vous. Il n’est pas transmis aux écoles.</small>
            <button type="submit" className="primary-action" disabled={busy || !slotId}>{busy ? 'Réservation…' : 'Confirmer le rendez-vous'}</button>
          </form> : !error && <p role="status">Pas de créneau disponible pour le moment. Tu peux continuer sans réserver.</p>}
        {!loading && !days.length && <button type="button" className="secondary-action" onClick={() => { setError(''); setRefresh((value) => value + 1) }}>Actualiser les créneaux</button>}
      </>}
      <div className="orientation-callback-actions">
        {mode === 'offer' && <button type="button" className="primary-action" onClick={() => setMode('slots')}>Choisir un créneau</button>}
        <button type="button" className="secondary-action" disabled={busy} onClick={() => { setError(''); setPhone(''); setMode('skipped') }}>Non merci</button>
      </div>
    </>}
    {error && mode !== 'offer' && <p role="alert">{error}</p>}
  </section>
}
