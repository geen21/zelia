import express from 'express'
import { identifier } from '../utils/adminInput.js'
import { isValidPhoneNumber, normalizePhoneNumber } from '../utils/userRegistration.js'

export const CALLBACK_DURATION_MINUTES = 20
const UPCOMING_FIELDS = 'id,starts_at'

function calendarTimestamp(value) {
  return new Date(value).toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z'
}

export function renderCallbackCalendar(booking, now = Date.now()) {
  const endsAt = Date.parse(booking.starts_at) + CALLBACK_DURATION_MINUTES * 60_000
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zelia//Orientation//FR',
    'BEGIN:VEVENT', `UID:${booking.id}@zelia.io`, `DTSTAMP:${calendarTimestamp(now)}`,
    `DTSTART:${calendarTimestamp(booking.starts_at)}`, `DTEND:${calendarTimestamp(endsAt)}`,
    'SUMMARY:Appel avec un conseiller Zélia',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M',
    'DESCRIPTION:Ton conseiller Zélia va bientôt t’appeler.',
    'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''
  ].join('\r\n')
}

export function createOrientationCallbacksRouter({ db, authenticateToken, now = Date.now }) {
  const router = express.Router()
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.use(authenticateToken)

  const handle = (fn) => async (req, res) => {
    try {
      if (!db) return res.status(503).json({ message: 'Les rendez-vous sont momentanément indisponibles.' })
      await fn(req, res)
    } catch (error) {
      const conflict = error.code === '23505'
      if (conflict) return res.status(409).json({ message: error.message === 'CALLBACK_ALREADY_BOOKED'
        ? 'Tu as déjà un rendez-vous à venir.' : 'Ce créneau vient d’être pris. Choisis-en un autre.' })
      if (error.status === 400) return res.status(400).json({ message: error.message })
      if (error.code === '42501') return res.status(403).json({ message: 'Termine ton test pour réserver un rappel.' })
      console.error('Orientation callback failed:', error.code || error.name)
      res.status(503).json({ message: 'Les rendez-vous sont momentanément indisponibles. Réessaie dans un instant.' })
    }
  }
  const upcoming = () => db.from('orientation_callback_slots').select(UPCOMING_FIELDS)
    .gt('starts_at', new Date(now()).toISOString())
  const userBooking = (req) => upcoming().eq('user_id', req.user.id).eq('status', 'booked')

  router.get('/', handle(async (req, res) => {
    const [available, booked, recontact] = await Promise.all([
      upcoming().eq('status', 'open').order('starts_at').limit(100),
      userBooking(req).order('starts_at').limit(1).maybeSingle(),
      db.rpc('school_orientation_recontact_phone', { p_user: req.user.id })
    ])
    if (available.error || booked.error || recontact.error) throw available.error || booked.error || recontact.error
    res.json({ slots: available.data, booking: booked.data, canReusePhone: isValidPhoneNumber(recontact.data) })
  }))

  router.post('/', handle(async (req, res) => {
    const slotId = identifier(req.body?.slotId, true)
    const suppliedPhone = req.body?.phone
    let phone
    if (suppliedPhone === undefined) {
      const { data, error } = await db.rpc('school_orientation_recontact_phone', { p_user: req.user.id })
      if (error) throw error
      if (!isValidPhoneNumber(data)) return res.status(400).json({
        code: 'CALLBACK_PHONE_REQUIRED',
        message: 'Indique ton numéro pour que le conseiller Zélia puisse t’appeler.'
      })
      phone = normalizePhoneNumber(data)
    } else {
      if (typeof suppliedPhone !== 'string' || !isValidPhoneNumber(suppliedPhone)) {
        return res.status(400).json({ message: 'Indique un numéro de téléphone valide.' })
      }
      phone = normalizePhoneNumber(suppliedPhone)
    }
    const { data, error } = await db.rpc('orientation_book_callback', { p_user: req.user.id, p_slot: slotId, p_phone: phone })
    if (error) throw error
    res.status(201).json({ booking: data })
  }))

  router.get('/:id/calendar.ics', handle(async (req, res) => {
    const { data, error } = await userBooking(req).eq('id', identifier(req.params.id, true)).maybeSingle()
    if (error) throw error
    if (!data) return res.status(404).json({ message: 'Ce rendez-vous n’est plus disponible.' })
    res.attachment('rendez-vous-zelia.ics').type('text/calendar').send(renderCallbackCalendar(data, now()))
  }))
  return router
}
