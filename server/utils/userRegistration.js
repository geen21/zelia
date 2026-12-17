import { DEPARTMENTS, getDepartmentCode, parseDepartmentSelection } from '../../client/src/lib/departments.js'
import { isValidPhoneNumber, normalizePhoneNumber } from '../../client/src/lib/phoneNumber.js'

export { isValidPhoneNumber, normalizePhoneNumber }

const INVALID_PHONE_MESSAGE = 'Indique un numéro de téléphone valide.'
const REGISTRATION_CHANNEL = 'student_registration'

export function isValidOptionalPhoneNumber(value) {
  const normalized = normalizePhoneNumber(value)
  if (!normalized) return true
  return isValidPhoneNumber(normalized)
}

function registrationError(message, code = 'INVALID_REGISTRATION') {
  const error = new Error(message)
  error.status = 400
  error.code = code
  return error
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function requiredText(value, label, maxLength = 120) {
  const text = String(value ?? '').trim()
  if (!text) throw registrationError(`${label} est requis.`)
  if (text.length > maxLength || /[\u0000-\u001f\u007f]/.test(text)) {
    throw registrationError(`${label} est invalide.`)
  }
  return text
}

function optionalText(value, label, maxLength = 240) {
  const text = String(value ?? '').trim()
  if (text.length > maxLength || /[\u0000-\u001f\u007f]/.test(text)) {
    throw registrationError(`${label} est invalide.`)
  }
  return text
}

function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase()
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw registrationError('Indique une adresse email valide.', 'INVALID_EMAIL')
  }
  return email
}

function normalizeResponses(value) {
  if (value == null) return null
  if (!Array.isArray(value) || value.length > 500) {
    throw registrationError('Les réponses d’orientation sont invalides.', 'INVALID_QUESTIONNAIRE')
  }
  return value.filter((entry) => (
    isPlainObject(entry)
    && String(entry.question_id || '').trim()
    && entry.answer != null
    && String(entry.answer).length <= 12000
  )).map((entry) => ({
    question_id: entry.question_id,
    answer: String(entry.answer)
  }))
}

function normalizeAvatar(value) {
  if (value == null) return null
  if (!isPlainObject(value)) throw registrationError('L’avatar est invalide.')
  let serialized
  try {
    serialized = JSON.stringify(value)
  } catch {
    throw registrationError('L’avatar est invalide.')
  }
  if (Buffer.byteLength(serialized, 'utf8') > 50000) {
    throw registrationError('L’avatar est trop volumineux.')
  }
  return value
}

export function validateRegistrationRequest(body = {}) {
  if (!isPlainObject(body)) throw registrationError('La demande d’inscription est invalide.')

  const email = normalizeEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  if (password.length < 6 || password.length > 128) {
    throw registrationError('Le mot de passe doit contenir entre 6 et 128 caractères.', 'INVALID_PASSWORD')
  }
  if (body.acceptTerms !== true) {
    throw registrationError('Tu dois accepter les conditions du service.', 'CONSENT_REQUIRED')
  }
  if (body.acceptDataTransfer !== undefined && typeof body.acceptDataTransfer !== 'boolean') {
    throw registrationError('Le choix de partage est invalide.', 'INVALID_CONSENT')
  }
  const userData = isPlainObject(body.userData) ? body.userData : {}
  const requestedProfileType = String(userData.profile_type || 'student').trim().toLowerCase()
  if (requestedProfileType !== 'student') {
    throw registrationError('Le type de compte demandé est invalide.', 'INVALID_PROFILE_TYPE')
  }

  const firstName = requiredText(userData.prenom ?? userData.first_name, 'Le prénom', 100)
  const lastName = requiredText(userData.nom ?? userData.last_name, 'Le nom', 100)
  const rawDepartment = String(userData.departement ?? userData.department ?? '').trim()
  const department = rawDepartment ? getDepartmentCode(rawDepartment) : ''
  if (rawDepartment && !department) {
    throw registrationError('Sélectionne un département valide.', 'INVALID_DEPARTMENT')
  }

  const studyLocation = optionalText(userData.study_location, 'La localisation des études', 40)
  if (studyLocation && !['near_home', 'both'].includes(studyLocation)) {
    throw registrationError('La localisation des études est invalide.', 'INVALID_STUDY_LOCATION')
  }
  const studySelection = parseDepartmentSelection(
    userData.study_departments ?? userData.study_department ?? userData.departments_etudes ?? []
  )
  if (!studySelection.valid) {
    throw registrationError('Sélectionne uniquement des départements d’études valides.', 'INVALID_STUDY_DEPARTMENT')
  }
  if (studyLocation === 'near_home' && studySelection.codes.length === 0) {
    throw registrationError('Sélectionne au moins un département d’études pour rester près de chez toi.', 'STUDY_DEPARTMENT_REQUIRED')
  }
  if (!department && !(studyLocation === 'near_home' && studySelection.codes.length > 0)) {
    throw registrationError('Sélectionne ton département.', 'DEPARTMENT_REQUIRED')
  }

  const phoneNumber = normalizePhoneNumber(
    userData.numeroTelephone ?? userData.numero_telephone ?? userData.phone_number ?? ''
  )
  if (phoneNumber && !isValidPhoneNumber(phoneNumber)) {
    throw registrationError(INVALID_PHONE_MESSAGE, 'INVALID_PHONE')
  }

  const rawAge = userData.age
  const age = rawAge == null || rawAge === '' ? 18 : Number(rawAge)
  if (!Number.isInteger(age) || age < 13 || age > 120) {
    throw registrationError('L’âge est invalide.', 'INVALID_AGE')
  }

  return {
    email,
    password,
    firstName,
    lastName,
    acceptDataTransfer: body.acceptDataTransfer === true,
    age,
    department,
    departmentName: DEPARTMENTS.find(([code]) => code === department)?.[1] || '',
    school: optionalText(userData.ecole ?? userData.school, 'L’établissement'),
    phoneNumber,
    studyLocation,
    studyDepartments: studySelection.codes,
    avatarData: normalizeAvatar(body.avatarData),
    questionnaireResponses: normalizeResponses(body.questionnaireResponses)
  }
}

async function deleteIncompleteRegistration(supabaseAdmin, userId) {
  if (!userId) return
  try {
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId)
    if (error) console.error('Registration cleanup failed:', error)
  } catch (error) {
    console.error('Registration cleanup failed:', error)
  }
}

export function createRegisterHandler({
  supabaseAdmin,
  enqueueWelcome,
  now = () => new Date()
}) {
  return async (req, res) => {
    let createdUserId = ''
    try {
      const registration = validateRegistrationRequest(req.body)
      if (!supabaseAdmin?.auth?.admin) {
        return res.status(503).json({
          error: 'Le service d’inscription est indisponible.',
          code: 'SUPABASE_ADMIN_UNAVAILABLE'
        })
      }
      const termsAcceptedAt = now().toISOString()
      const userMetadata = {
        email: registration.email,
        profile_type: 'student',
        first_name: registration.firstName,
        last_name: registration.lastName,
        age: registration.age,
        department: registration.department,
        department_name: registration.departmentName,
        school: registration.school,
        ...(registration.phoneNumber ? { phone_number: registration.phoneNumber } : {}),
        accept_terms: true,
        accept_data_transfer: registration.acceptDataTransfer,
        terms_accepted_at: termsAcceptedAt,
        ...(registration.studyLocation ? { study_location: registration.studyLocation } : {}),
        ...(registration.studyDepartments.length ? { study_departments: registration.studyDepartments } : {}),
        avatarData: registration.avatarData,
        questionnaireResponses: registration.questionnaireResponses
      }

      const result = await supabaseAdmin.auth.admin.createUser({
        email: registration.email,
        password: registration.password,
        email_confirm: true,
        user_metadata: userMetadata,
        app_metadata: { registration_channel: REGISTRATION_CHANNEL }
      })
      if (result.error) {
        console.error('Supabase signup error:', result.error)
        return res.status(400).json({ error: 'Impossible de créer ce compte avec cette adresse email.' })
      }

      createdUserId = result.data?.user?.id || ''
      if (!createdUserId) {
        const error = new Error('Réponse Auth incomplète')
        error.status = 503
        error.code = 'AUTH_RESPONSE_INCOMPLETE'
        throw error
      }

      const db = supabaseAdmin
      if (!registration.acceptDataTransfer) {
        const { error } = await db.from('profiles').update({ contact_preference: false }).eq('id', createdUserId)
        if (error) {
          console.error('Registration contact preference save failed:', error.code || error.name)
          await deleteIncompleteRegistration(supabaseAdmin, createdUserId)
          return res.status(503).json({
            error: 'Le choix de partage n’a pas pu être enregistré. Réessaie.',
            code: 'CONTACT_PREFERENCE_UNAVAILABLE'
          })
        }
      }
      try {
        const { data: profileCheck } = await db
          .from('profiles')
          .select('id, phone_number, avatar_json')
          .eq('id', createdUserId)
          .maybeSingle()

        const profileFallbackUpdates = {}
        if (registration.avatarData && (!profileCheck || !profileCheck.avatar_json)) {
          profileFallbackUpdates.avatar_json = registration.avatarData
          profileFallbackUpdates.avatar = registration.avatarData.url || registration.avatarData.provider || 'dicebear'
        }
        if (registration.phoneNumber && (!profileCheck || !profileCheck.phone_number)) {
          profileFallbackUpdates.phone_number = registration.phoneNumber
        }
        if (Object.keys(profileFallbackUpdates).length > 0) {
          const updatedAt = now().toISOString()
          const { error: profileFallbackError } = profileCheck
            ? await db.from('profiles').update({
                ...profileFallbackUpdates,
                updated_at: updatedAt
              }).eq('id', createdUserId)
            : await db.from('profiles').upsert({
                id: createdUserId,
                first_name: registration.firstName,
                last_name: registration.lastName,
                age: registration.age,
                department: registration.department,
                school: registration.school,
                contact_preference: registration.acceptDataTransfer,
                ...profileFallbackUpdates,
                updated_at: updatedAt
              })
          if (profileFallbackError) {
            console.error('Profile fallback storage error during registration:', profileFallbackError)
          }
        }

        const { data: responsesCheck } = await db
          .from('user_responses')
          .select('id')
          .eq('user_id', createdUserId)
          .limit(1)
        if (registration.questionnaireResponses?.length && (!responsesCheck || responsesCheck.length === 0)) {
          const rows = registration.questionnaireResponses
            .filter((entry) => /^\d+$/.test(String(entry.question_id)))
            .map((entry) => ({
              user_id: createdUserId,
              question_id: Number(entry.question_id),
              response: entry.answer,
              questionnaire_type: 'inscription'
            }))
          if (rows.length > 0) {
            const { error: responseError } = await db.from('user_responses').insert(rows)
            if (responseError) console.error('Questionnaire storage error during registration:', responseError)
          }
        }
      } catch (storageError) {
        console.error('Additional data storage error:', storageError)
      }

      if (enqueueWelcome) {
        try {
          await enqueueWelcome(supabaseAdmin, createdUserId)
        } catch (queueError) {
          console.error('Welcome email queue failed:', queueError.code || queueError.message)
        }
      }

      res.status(201).json({
        message: 'User registered successfully',
        user: result.data.user,
        session: null,
        emailConfirmed: true,
        requiresEmailConfirmation: false
      })
    } catch (error) {
      if (createdUserId) {
        await deleteIncompleteRegistration(supabaseAdmin, createdUserId)
      }
      if (error.status) {
        return res.status(error.status).json({ error: error.message, code: error.code })
      }
      console.error('Registration error:', error)
      res.status(500).json({ error: 'Internal server error' })
    }
  }
}
