import React, { useEffect, useState } from 'react'
import { PiCompass, PiGraduationCap } from 'react-icons/pi'
import { ZELIA_MASCOT_SRC } from '../lib/brandAssets.js'

const waitingTips = [
  'Pas besoin d’avoir tout décidé. Ton bilan te donne des pistes à essayer.',
  'Un même métier peut s’explorer par plusieurs chemins.',
  'Tu pourras garder les formations qui t’intéressent, sans t’engager.'
]

export default function OrientationLoading({ label, illustrated = false }) {
  const [tipIndex, setTipIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => {
    if (!illustrated) return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(preference.matches)
    preference.addEventListener('change', update)
    return () => preference.removeEventListener('change', update)
  }, [illustrated])

  useEffect(() => {
    if (!illustrated || paused || reducedMotion) return
    const interval = window.setInterval(() => setTipIndex((index) => (index + 1) % waitingTips.length), 4500)
    return () => window.clearInterval(interval)
  }, [illustrated, paused, reducedMotion])

  return (
    <div className={`orientation-loading${illustrated ? ' orientation-loading--illustrated' : ''}${paused ? ' is-paused' : ''}`}>
      {illustrated && (
        <div className="loading-scene" aria-hidden="true">
          <span className="loading-sticker loading-sticker--compass"><PiCompass /></span>
          <img className="loading-mascot" src={ZELIA_MASCOT_SRC} width="420" height="520" alt="" />
          <span className="loading-sticker loading-sticker--study"><PiGraduationCap /></span>
        </div>
      )}
      <p className="loading-label" role="status">{label}</p>
      <div className="loading-track" role="progressbar" aria-label={label}>
        <span />
      </div>
      {illustrated && (
        <>
          <p key={tipIndex} className="loading-message">{waitingTips[tipIndex]}</p>
          {!reducedMotion && <button type="button" className="loading-motion-toggle" onClick={() => setPaused((value) => !value)}>
            {paused ? 'Reprendre l’animation' : 'Mettre l’animation en pause'}
          </button>}
        </>
      )}
    </div>
  )
}
