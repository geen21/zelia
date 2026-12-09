import React, { useEffect, useRef, useState } from 'react'
import { PiArrowRight } from 'react-icons/pi'
import { isValidPhoneNumber, normalizePhoneNumber } from '../lib/phoneNumber.js'
import { ZELIA_MASCOT_SRC } from '../lib/brandAssets.js'
import { SCHOOL_SHARING_NOTICE } from '../lib/schoolSharing.js'

export default function OrientationPartnerContact({ schools, saving, error, onContinue, onBack }) {
  const headingRef = useRef(null)
  const [phone, setPhone] = useState('')
  const [phoneError, setPhoneError] = useState('')
  const plural = schools.length > 1
  const names = new Intl.ListFormat('fr', { type: 'conjunction' }).format(schools)

  useEffect(() => { headingRef.current?.focus() }, [])

  const submit = (event) => {
    event.preventDefault()
    const normalized = normalizePhoneNumber(phone)
    if (!isValidPhoneNumber(normalized)) {
      setPhoneError('Indique un numéro de téléphone valide.')
      return
    }
    onContinue(normalized)
  }

  return (
    <section className="zelia-card bilan-card orientation-partner-contact" aria-labelledby="orientation-partner-contact-title">
      <div className="orientation-partner-contact-head">
        <img src={ZELIA_MASCOT_SRC} width="72" height="72" alt="" />
        <h1 ref={headingRef} tabIndex={-1} className="bilan-section-title" id="orientation-partner-contact-title">On fait le lien avec les écoles</h1>
      </div>
      <p>{plural ? 'Les écoles' : 'L’école'} <strong>{names}</strong> {plural ? 'vont' : 'va'} te contacter pour aller de l’avant avec toi. Est-ce que tu veux bien renseigner ton numéro de téléphone ?</p>
      <form onSubmit={submit} className="orientation-partner-contact-form">
        <label htmlFor="orientation-partner-phone">Numéro de téléphone</label>
        <input id="orientation-partner-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={32}
          value={phone} placeholder="06 12 34 56 78" required disabled={saving}
          aria-describedby="orientation-partner-phone-hint" aria-invalid={Boolean(phoneError)}
          onChange={(event) => { setPhone(event.target.value); setPhoneError('') }} />
        <p id="orientation-partner-phone-hint">{SCHOOL_SHARING_NOTICE}</p>
        {(phoneError || error) && <p className="orientation-selection-error" role="alert">{phoneError || error}</p>}
        <div className="orientation-partner-contact-actions">
          <button type="submit" className="zelia-button zelia-button--lime" disabled={saving} aria-describedby="orientation-partner-phone-hint">
            {saving ? 'Enregistrement…' : 'Continuer'} <PiArrowRight aria-hidden="true" />
          </button>
          <button type="button" className="zelia-button zelia-button--secondary" disabled={saving} onClick={onBack}>Revenir à mes choix</button>
        </div>
      </form>
    </section>
  )
}
