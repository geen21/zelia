import express from 'express'
import { sendMailSafe } from '../utils/mailer.js'
import { parentKitEmail } from '../utils/emailTemplates.js'

export const PARENT_KIT_TABLE = 'parent_kit_leads'
export const PARENT_KIT_DOWNLOAD_PATH = '/static/downloads/zelia-kit-allie-orientation.pdf'
export const PARENT_KIT_FILE_NAME = "Zélia – Le kit de l'allié orientation.pdf"
export const PARENT_KIT_CONSENT_TEXT = "J'accepte de recevoir le kit et les conseils orientation de Zélia par e-mail et SMS. Désinscription en un clic."

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function cleanText(value, maxLength = 120) {
  return typeof value === 'string'
    ? value.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLength)
    : ''
}

function normalizePhone(value) {
  return cleanText(value, 40)
}

function isValidPhone(phone) {
  if (!phone) return false
  const digits = phone.replace(/\D/g, '')
  return /^[+\d\s().-]+$/.test(phone) && digits.length >= 6 && digits.length <= 20
}

function resolveAbsoluteDownloadUrl(clientUrl, pdfUrl) {
  const configured = cleanText(pdfUrl || process.env.PARENT_KIT_PDF_URL || '', 500)
  if (configured) {
    try {
      const parsed = new URL(configured)
      if (['https:', 'http:'].includes(parsed.protocol)) return parsed.toString()
    } catch {
      // Fallback to relative path joined with client origin below.
    }
  }
  const origin = cleanText(clientUrl || process.env.CLIENT_URL || 'https://zelia.io', 200).replace(/\/+$/, '')
  return `${origin}${PARENT_KIT_DOWNLOAD_PATH}`
}

export function createParentKitRouter({ db, sendMail = sendMailSafe, clientUrl, pdfUrl } = {}) {
  const router = express.Router()

  router.post('/leads', async (req, res) => {
    if (!db) {
      return res.status(503).json({
        error: 'PARENT_KIT_UNAVAILABLE',
        message: 'Service temporairement indisponible.'
      })
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    const firstName = cleanText(body.firstName, 120)
    const lastName = cleanText(body.lastName, 120)
    const email = cleanText(body.email, 254).toLowerCase()
    const phone = normalizePhone(body.phone)
    const consent = body.consent === true
    const source = cleanText(body.source, 80) || 'parents_page'

    if (!firstName || !lastName) {
      return res.status(400).json({ error: 'Merci de renseigner votre prénom et votre nom.' })
    }
    if (!email || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Merci de renseigner une adresse e-mail valide.' })
    }
    if (!isValidPhone(phone)) {
      return res.status(400).json({ error: 'Merci de renseigner un numéro de téléphone valide.' })
    }
    if (!consent) {
      return res.status(400).json({ error: 'Merci de cocher la case pour recevoir le kit et nos conseils orientation.' })
    }

    try {
      const { data: existing, error: lookupError } = await db
        .from(PARENT_KIT_TABLE)
        .select('id, download_count, email_sent')
        .eq('email', email)
        .maybeSingle()

      if (lookupError && lookupError.code !== 'PGRST116') throw lookupError

      const now = new Date().toISOString()
      let recordId = existing?.id || null
      let alreadyExisted = Boolean(existing)

      if (existing) {
        const { error: updateError } = await db
          .from(PARENT_KIT_TABLE)
          .update({
            first_name: firstName,
            last_name: lastName,
            phone,
            marketing_consent: true,
            consent_text: PARENT_KIT_CONSENT_TEXT,
            source,
            download_count: (Number(existing.download_count) || 1) + 1,
            updated_at: now
          })
          .eq('id', existing.id)
        if (updateError) throw updateError
      } else {
        const { data: inserted, error: insertError } = await db
          .from(PARENT_KIT_TABLE)
          .insert({
            first_name: firstName,
            last_name: lastName,
            email,
            phone,
            marketing_consent: true,
            consent_text: PARENT_KIT_CONSENT_TEXT,
            source,
            download_count: 1,
            email_sent: false,
            updated_at: now
          })
          .select('id')
          .single()
        if (insertError) throw insertError
        recordId = inserted?.id || null
      }

      const absoluteUrl = resolveAbsoluteDownloadUrl(clientUrl, pdfUrl)
      const emailPayload = parentKitEmail({ firstName, downloadUrl: absoluteUrl })
      const emailSent = Boolean(await sendMail({ to: email, ...emailPayload }))

      if (emailSent && recordId) {
        await db
          .from(PARENT_KIT_TABLE)
          .update({ email_sent: true, updated_at: new Date().toISOString() })
          .eq('id', recordId)
      }

      return res.status(alreadyExisted ? 200 : 201).json({
        ok: true,
        downloadUrl: cleanText(pdfUrl || process.env.PARENT_KIT_PDF_URL || '', 500) || PARENT_KIT_DOWNLOAD_PATH,
        fileName: PARENT_KIT_FILE_NAME,
        emailSent
      })
    } catch (error) {
      const code = error?.code || ''
      if (['42P01', 'PGRST205'].includes(code)) {
        return res.status(503).json({
          error: 'PARENT_KIT_MIGRATION_REQUIRED',
          message: 'La table parent_kit_leads nécessite la migration migration_parent_kit_leads.sql dans Supabase.'
        })
      }
      console.error('POST /api/parents/kit/leads error:', code || error?.message)
      return res.status(500).json({ error: 'Impossible d’enregistrer votre demande pour le moment. Merci de réessayer.' })
    }
  })

  return router
}
