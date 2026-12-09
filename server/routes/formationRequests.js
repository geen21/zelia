import express from 'express'
import rateLimit from 'express-rate-limit'
import { identifier, invalid } from '../utils/adminInput.js'
import { notifyPortalLeads } from '../utils/schoolDashboard.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const cannotSend = 'Impossible d’envoyer ta demande pour le moment. Réessaie dans un instant.'

function respond(req, res, status, message, extra = {}) {
  if (!req.is('application/x-www-form-urlencoded')) return res.status(status).json({ message, ...extra })
  const title = status === 201 ? 'Demande envoyée' : 'Demande non envoyée'
  const fallback = extra.formationId ? `/formations/${extra.formationId}#demande-informations` : '/formations'
  return res.status(status).type('html').send(`<!doctype html><html lang="fr"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} | Zélia</title><main><h1>${title}</h1><p>${message}</p><a href="${fallback}">Revenir aux formations</a></main></html>`)
}

function fields(body = {}) {
  const read = (key, max) => {
    const value = body[key]
    if (value == null) return ''
    if (typeof value !== 'string' || value.length > max || value.includes('\0')) throw invalid('Vérifie les informations du formulaire.')
    return value.trim()
  }
  const first = read('firstName', 80)
  const last = read('lastName', 80)
  const email = read('email', 254).toLowerCase()
  if (!first || !last || !EMAIL.test(email)) throw invalid('Indique ton prénom, ton nom et une adresse e-mail valide.')
  const message = read('message', 2000)
  const recipient = body.shareWithSchool === true ? identifier(body.schoolRecipientId) : null
  return { first, last, email, message, recipient }
}

export function createFormationRequestRouter({ db, source, notify = notifyPortalLeads }) {
  const router = express.Router({ mergeParams: true })
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next() })

  const handle = (fn) => async (req, res) => {
    if (!db) return respond(req, res, 503, cannotSend)
    let id
    try {
      id = identifier(req.params.id, source === 'ecoles_partenaires')
      return await fn(req, res, id)
    } catch (error) {
      const formationId = source === 'formation_france' ? id : undefined
      if (error.status === 400) return respond(req, res, 400, error.message, { formationId })
      if (['22003', '22P02'].includes(error.code)) return respond(req, res, 400, 'Identifiant de formation invalide.')
      if (error.code === 'P0002') return respond(req, res, 404, 'Cette formation n’est pas disponible pour une demande.')
      if (error.message === 'FORMATION_CONTACT_DUPLICATE') return respond(req, res, 409, 'Une demande a déjà été enregistrée pour cette formation et cette adresse.', { code: error.message, formationId })
      if (error.message === 'FORMATION_RECIPIENT_CHANGED') return respond(req, res, 409, 'Le destinataire a changé. Vérifie le nouveau choix ou envoie ta demande à Zélia seulement.', { code: error.message, formationId })
      console.error('Formation contact failed:', error.code || error.name)
      return respond(req, res, 503, cannotSend, { formationId })
    }
  }

  router.get('/', handle(async (req, res, id) => {
    const { data, error } = await db.rpc('formation_request_recipient', {
      p_source: source, p_ref: id, p_user: req.user?.id || null
    })
    if (error) throw error
    res.json({ schoolRecipient: data })
  }))

  const limiter = rateLimit({
    windowMs: 15 * 60_000, max: 12, standardHeaders: true, legacyHeaders: false,
    handler: (req, res) => respond(req, res, 429, 'Trop de demandes en peu de temps. Réessaie dans quelques minutes.')
  })
  router.post('/', limiter, handle(async (req, res, id) => {
    const { first, last, email, message, recipient } = fields(req.body || {})
    const { data, error } = await db.rpc('submit_formation_contact', {
      p_source: source, p_ref: id, p_user: req.user?.id || null,
      p_first: first, p_last: last, p_email: email, p_message: message, p_recipient: recipient
    })
    if (error) throw error
    if (!data?.id) throw new Error('Missing formation request reference')
    if (data.recipient) notify(db, { requestId: data.id, companyId: data.recipient })
      .catch((failure) => console.error('Formation contact notification failed:', failure.code || failure.name))
    return respond(req, res, 201, data.recipient ? 'Demande enregistrée chez Zélia et transmise à l’établissement.' : 'Demande enregistrée chez Zélia.', {
      sharedWithSchool: Boolean(data.recipient), formationId: source === 'formation_france' ? id : undefined
    })
  }))
  return router
}
