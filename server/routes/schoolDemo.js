import { sendMailSafe } from '../utils/mailer.js'
import { schoolDemoRequestEmail } from '../utils/emailTemplates.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DEFAULT_DEMO_RECIPIENT = 'nicolas.wiegele@zelia.io'

function cleanText(value, maxLength = 200) {
  return typeof value === 'string'
    ? value.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLength)
    : ''
}

function isValidOptionalPhone(phone) {
  if (!phone) return true
  const digits = phone.replace(/\D/g, '')
  return /^[+\d\s().-]+$/.test(phone) && digits.length >= 6 && digits.length <= 20
}

export function createSchoolDemoHandler({ db, sendMail = sendMailSafe, notifyEmail } = {}) {
  return async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    const schoolName = cleanText(body.schoolName, 200)
    const firstName = cleanText(body.firstName, 120)
    const lastName = cleanText(body.lastName, 120)
    const email = cleanText(body.email, 254).toLowerCase()
    const phone = cleanText(body.phone, 40)
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 2000) : ''

    if (!schoolName || !firstName || !lastName) {
      return res.status(400).json({ error: 'Merci de renseigner votre établissement, votre prénom et votre nom.' })
    }
    if (!email || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Merci de renseigner un email professionnel valide.' })
    }
    if (!isValidOptionalPhone(phone)) {
      return res.status(400).json({ error: 'Merci de renseigner un numéro de téléphone valide ou de laisser ce champ vide.' })
    }

    const recipient = cleanText(notifyEmail || process.env.SCHOOL_DEMO_NOTIFY_EMAIL || DEFAULT_DEMO_RECIPIENT, 254)
    const mailContent = schoolDemoRequestEmail({ schoolName, firstName, lastName, email, phone, message })

    let stored = false
    if (db) {
      try {
        const { error } = await db.from('school_demo_requests').insert({
          school_name: schoolName,
          contact_first_name: firstName,
          contact_last_name: lastName,
          email,
          phone: phone || null,
          message: message || null
        })
        if (!error) stored = true
        else if (!['42P01', 'PGRST205'].includes(error.code || '')) {
          console.warn('POST /school-portal/demo db insert warning:', error.code || error.message)
        }
      } catch (dbError) {
        console.warn('POST /school-portal/demo db insert warning:', dbError?.message)
      }
    }

    const emailSent = Boolean(await sendMail({
      to: recipient,
      replyTo: email,
      ...mailContent
    }))

    if (!emailSent && !stored) {
      return res.status(503).json({
        error: 'Impossible de transmettre votre demande de démo pour le moment. Contactez-nous directement à nicolas.wiegele@zelia.io.'
      })
    }

    return res.status(201).json({
      ok: true,
      emailSent,
      stored,
      message: 'Votre demande de démo a bien été transmise. Notre équipe vous recontactera sous 2 jours ouvrés.'
    })
  }
}
