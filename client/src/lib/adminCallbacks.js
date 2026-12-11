import { withZeliaUtm } from './outboundUrl.js'

const CALLBACK_DURATION_MINUTES = 20

const calendarStamp = (date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '')

// Google Calendar event composer, prefilled with the booked student as the only guest.
export function googleMeetInvitationHref({ starts_at: startsAt, email }) {
  const start = new Date(startsAt)
  if (!email || Number.isNaN(start.getTime())) return ''
  const end = new Date(start.getTime() + CALLBACK_DURATION_MINUTES * 60_000)
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: 'Rendez-vous avec un conseiller Zélia',
    dates: `${calendarStamp(start)}/${calendarStamp(end)}`,
    ctz: 'Europe/Paris',
    details: 'Visio avec un conseiller Zélia pour faire le point sur tes pistes d’orientation.',
    add: email
  })
  return withZeliaUtm(`https://calendar.google.com/calendar/render?${params}`)
}
