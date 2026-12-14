import React, { useMemo, useState } from 'react'
import axios from 'axios'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import SEO from '../components/SEO'
import { PiArrowLeft } from 'react-icons/pi'
import { supabase } from '../lib/supabase'
import {
  buildProfileFromSupabaseUser,
  getOnboardingCache,
  persistAuthSessionAndOnboarding,
  rememberRegistrationConsent
} from '../lib/authFlow'
import './Login.css'
import { SCHOOL_SHARING_VERSION } from '../lib/schoolSharing'
import { ZELIA_LOGO_SRC } from '../lib/brandAssets.js'
import { DEPARTMENTS, getDepartmentCodes } from '../lib/departments.js'
import { isValidPhoneNumber, normalizePhoneNumber } from '../lib/phoneNumber.js'
import { queueAuthAnalyticsEvent, trackSiteEvent } from '../lib/analytics.js'
import TurnstileWidget from '../components/TurnstileWidget.jsx'

const ORIENTATION_PROFILE_IDENTITY_KEY = 'orientation_profile_identity'
const ORIENTATION_PROFILE_IDENTITY_COMPLETE_KEY = 'orientation_profile_identity_complete'
const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || ''

function getStoredOrientationIdentity() {
  try {
    const stored = JSON.parse(localStorage.getItem(ORIENTATION_PROFILE_IDENTITY_KEY) || '{}')
    return {
      firstName: String(stored.firstName || stored.first_name || '').trim(),
      lastName: String(stored.lastName || stored.last_name || '').trim()
    }
  } catch {
    return { firstName: '', lastName: '' }
  }
}

export default function Register() {
  const [email, setEmail] = useState(() => localStorage.getItem('pending_registration_email') || '')
  const [password, setPassword] = useState('')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [identity, setIdentity] = useState(() => getStoredOrientationIdentity())
  const [departmentCode, setDepartmentCode] = useState(() => {
    try { return JSON.parse(localStorage.getItem('registration_department') || '{}')?.code || '' } catch { return '' }
  })
  const [acceptTerms, setAcceptTerms] = useState(false)
  const acceptDataTransfer = acceptTerms
  const [createdAccountEmail, setCreatedAccountEmail] = useState(() => localStorage.getItem('pending_registration_email') || '')
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaError, setCaptchaError] = useState('')
  const [captchaResetKey, setCaptchaResetKey] = useState(0)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState('')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const after = useMemo(() => params.get('after') || '', [params])
  const cache = useMemo(() => getOnboardingCache(), [])
  const registrationStudyLocation = cache.microProfile?.study_location === 'near_home'
    ? 'near_home'
    : cache.microProfile?.study_location ? 'both' : ''
  const needsRegistrationDepartment = registrationStudyLocation !== 'near_home'
  const selectedDepartment = useMemo(() => {
    const match = DEPARTMENTS.find(([code]) => code === departmentCode)
    return match ? { code: match[0], name: match[1] } : { code: '', name: '' }
  }, [departmentCode])
  const hasOrientationCache = cache.answers.length > 0 || Boolean(cache.avatarData)

  function persistDepartment() {
    if (needsRegistrationDepartment && selectedDepartment.code) {
      localStorage.setItem('registration_department', JSON.stringify(selectedDepartment))
    } else if (!needsRegistrationDepartment) {
      localStorage.removeItem('registration_department')
    }
  }

  function persistRegistrationBasics() {
    persistDepartment()
    rememberRegistrationConsent({
      accept_terms: acceptTerms,
      accept_data_transfer: acceptDataTransfer,
      sharing_version: SCHOOL_SHARING_VERSION,
      terms_accepted_at: new Date().toISOString()
    })
  }

  function normalizedIdentity() {
    return {
      firstName: String(identity.firstName || '').trim(),
      lastName: String(identity.lastName || '').trim()
    }
  }

  function validateRegistrationBasics() {
    const completeIdentity = normalizedIdentity()
    if (!completeIdentity.firstName || !completeIdentity.lastName) {
      setError('Indique ton prénom et ton nom pour continuer.')
      return null
    }
    if (needsRegistrationDepartment && !selectedDepartment.code) {
      setError('Sélectionne ton département pour continuer.')
      return null
    }
    if (phoneNumber && !isValidPhoneNumber(phoneNumber)) {
      setError('Indique un numéro de téléphone valide ou laisse ce champ vide.')
      return null
    }
    if (!acceptTerms) {
      setError('Accepte les conditions du service et le partage avec les écoles que tu sollicites pour continuer.')
      return null
    }
    persistRegistrationBasics()
    return completeIdentity
  }

  async function handleEmailRegister(event) {
    event.preventDefault()
    if (loading) return
    const completeIdentity = validateRegistrationBasics()
    if (!completeIdentity) return
    if (!email || !password) {
      setError('Email et mot de passe sont requis.')
      return
    }
    if (password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères.')
      return
    }
    const needsNewAccount = createdAccountEmail !== email.trim().toLowerCase()
    if (needsNewAccount && !captchaToken) {
      setError('Valide la vérification anti-bot pour continuer.')
      return
    }

    setError('')
    setCaptchaError('')
    setLoading('email')
    const analyticsContext = { method: 'email', auth_context: after === 'orientation-analysis' || hasOrientationCache ? 'orientation' : 'standalone' }
    trackSiteEvent('registration_started', analyticsContext)

    try {
      const onboardingCache = getOnboardingCache()
      const normalizedPhone = normalizePhoneNumber(phoneNumber)
      const userData = {
        profile_type: 'student',
        first_name: completeIdentity.firstName,
        last_name: completeIdentity.lastName,
        ...(needsRegistrationDepartment && selectedDepartment.code ? {
          department: selectedDepartment.code,
          department_name: selectedDepartment.name
        } : {}),
        ...(registrationStudyLocation ? { study_location: registrationStudyLocation } : {}),
        study_departments: getDepartmentCodes(cache.microProfile?.study_department),
        ...(normalizedPhone ? { phone_number: normalizedPhone } : {}),
        accept_data_transfer: acceptDataTransfer,
        accept_terms: acceptTerms,
        termsAcceptedAt: new Date().toISOString()
      }

      if (needsNewAccount) {
        await axios.post('/api/auth/register', {
          email,
          password,
          userData,
          avatarData: onboardingCache.avatarData,
          acceptTerms,
          acceptDataTransfer,
          captchaToken
        })
        const registeredEmail = email.trim().toLowerCase()
        localStorage.setItem('pending_registration_email', registeredEmail)
        setCreatedAccountEmail(registeredEmail)
      }

      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({ email, password })
      if (signInError) throw signInError

      const target = await persistAuthSessionAndOnboarding({
        after,
        profileData: buildProfileFromSupabaseUser(signInData.user, {
          first_name: completeIdentity.firstName,
          last_name: completeIdentity.lastName,
          contact_preference: acceptDataTransfer,
          ...(needsRegistrationDepartment && selectedDepartment.code ? { department: selectedDepartment.code } : {}),
          ...(normalizedPhone ? { phone_number: normalizedPhone } : {}),
          institution_data: {
            profile_type: 'student',
            ...(needsRegistrationDepartment && selectedDepartment.name ? { department_name: selectedDepartment.name } : {}),
            accept_terms: acceptTerms,
            accept_data_transfer: acceptDataTransfer,
            terms_accepted_at: userData.termsAcceptedAt
          }
        })
      })
      if (after === 'orientation-analysis' || hasOrientationCache) {
        localStorage.setItem(ORIENTATION_PROFILE_IDENTITY_KEY, JSON.stringify(completeIdentity))
        localStorage.setItem(ORIENTATION_PROFILE_IDENTITY_COMPLETE_KEY, 'true')
      }
      localStorage.removeItem('pending_registration_email')
      queueAuthAnalyticsEvent('sign_up', analyticsContext)
      navigate(target, { replace: true })
    } catch (registerError) {
      trackSiteEvent('registration_failed', { ...analyticsContext, error_stage: 'registration' })
      const message = registerError?.response?.data?.error || registerError?.message || "Échec de l'inscription"
      const accountCreated = localStorage.getItem('pending_registration_email') === email.trim().toLowerCase()
      setError(accountCreated ? `Ton compte est créé, mais l'enregistrement n'est pas terminé : ${message} Tu peux réessayer sans recréer ton compte.` : message)
      if (needsNewAccount && !accountCreated) {
        setCaptchaToken('')
        setCaptchaResetKey((value) => value + 1)
      }
    } finally {
      setLoading('')
    }
  }

  return (
    <main className="auth-page register-page">
      <SEO
        title="Inscription gratuite - Crée ton espace Zélia"
        description="Crée gratuitement ton compte Zélia pour sauvegarder ton test d'orientation, découvrir ton profil complet et explorer tes formations."
        url="https://zelia.io/register"
      />
      <div className="auth-shell register-shell">
        <header className="auth-nav register-nav">
          <div className="auth-nav-lead">
            <Link to="/" className="auth-back-button" aria-label="Accueil Zélia" title="Accueil Zélia">
              <PiArrowLeft aria-hidden="true" />
            </Link>
            <img src={ZELIA_LOGO_SRC} alt="Zélia" width="581" height="188" />
          </div>
          <span className="auth-step-label">Inscription</span>
        </header>

        <form className="auth-card register-card" onSubmit={handleEmailRegister} aria-busy={Boolean(loading)}>
          <h1 className="register-heading">{hasOrientationCache ? 'Découvre ton profil complet' : 'Créer ton espace'}</h1>

          <div className="register-form-grid">
            <label>
              <span>Prénom</span>
              <input
                type="text"
                value={identity.firstName}
                onChange={(event) => setIdentity((current) => ({ ...current, firstName: event.target.value }))}
                autoComplete="given-name"
                required
              />
            </label>
            <label>
              <span>Nom</span>
              <input
                type="text"
                value={identity.lastName}
                onChange={(event) => setIdentity((current) => ({ ...current, lastName: event.target.value }))}
                autoComplete="family-name"
                required
              />
            </label>
            {needsRegistrationDepartment && (
              <label>
                <span id="registration-department-label">Département</span>
                <select
                  aria-labelledby="registration-department-label"
                  value={departmentCode}
                  onChange={(event) => setDepartmentCode(event.target.value)}
                  required
                >
                  <option value="">Choisir mon département</option>
                  {DEPARTMENTS.map(([code, name]) => (
                    <option key={code} value={code}>{code} - {name}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <span>Téléphone (facultatif)</span>
              <input
                type="tel"
                value={phoneNumber}
                onChange={(event) => setPhoneNumber(event.target.value)}
                placeholder="06 12 34 56 78"
                inputMode="tel"
                autoComplete="tel"
                maxLength={32}
              />
            </label>
            <label>
              <span>Email</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="toi@email.com"
                autoComplete="email"
                required
              />
            </label>
            <label>
              <span>Mot de passe</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="6 caractères minimum"
                autoComplete="new-password"
                minLength={6}
                required
              />
            </label>
          </div>

          <div className="register-consent">
            <label className="register-consent-row">
              <input type="checkbox" required checked={acceptTerms} onChange={(event) => setAcceptTerms(event.target.checked)} />
              <span>
                J'accepte les <Link to="/legal/conditions">conditions du service et la politique de confidentialité</Link> (obligatoire).
                <small>J'autorise les écoles que je sollicite à recevoir mes coordonnées, mon profil scolaire, mes réponses au questionnaire et mon bilan d’orientation pour me recontacter. Je peux retirer cet accord depuis mon profil.</small>
              </span>
            </label>
          </div>

          <TurnstileWidget
            siteKey={TURNSTILE_SITE_KEY}
            resetKey={captchaResetKey}
            onVerify={(token) => {
              setCaptchaToken(token)
              if (token) setCaptchaError('')
            }}
            onError={setCaptchaError}
          />
          {captchaError && <div className="auth-feedback auth-feedback--error" role="alert"><p>{captchaError}</p></div>}
          {error && <div className="auth-feedback auth-feedback--error" role="alert"><p>{error}</p></div>}

          <button
            className="primary-action register-submit"
            type="submit"
            disabled={Boolean(loading) || (createdAccountEmail !== email.trim().toLowerCase() && !captchaToken)}
          >
            {loading === 'email' ? 'Enregistrement…' : createdAccountEmail && createdAccountEmail === email.trim().toLowerCase() ? 'Réessayer et continuer' : hasOrientationCache ? 'Voir mon profil complet' : 'Créer avec email'}
          </button>
        </form>

        <p className="auth-switch">
          Déjà un compte ? <Link to={`/login${after ? `?after=${after}` : ''}`}>Se connecter</Link>
        </p>
      </div>
    </main>
  )
}
