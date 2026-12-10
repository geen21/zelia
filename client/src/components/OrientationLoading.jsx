import React, { useEffect, useState } from 'react'
import { PiCompass, PiGraduationCap, PiStarFourFill } from 'react-icons/pi'
import { ZELIA_MASCOT_SRC } from '../lib/brandAssets.js'

const waitingTips = [
  'Pas besoin d’avoir tout décidé. Ton bilan te donne des pistes à essayer.',
  'Un même métier peut s’explorer par plusieurs chemins.',
  'Tu pourras garder les formations qui t’intéressent, sans t’engager.'
]
const waitingBeatMs = 2200

export default function OrientationLoading({ label, illustrated = false }) {
  const [tipIndex, setTipIndex] = useState(0)
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => {
    if (!illustrated) return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(preference.matches)
    preference.addEventListener('change', update)
    return () => preference.removeEventListener('change', update)
  }, [illustrated])

  useEffect(() => {
    if (!illustrated || reducedMotion) return
    const timers = waitingTips.slice(1).map((_, index) => window.setTimeout(() => setTipIndex(index + 1), (index + 1) * waitingBeatMs))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [illustrated, reducedMotion])

  return (
    <div className={`orientation-loading${illustrated ? ' orientation-loading--illustrated' : ''}`}>
      {illustrated && (
        <div className="loading-scene" aria-hidden="true" style={{ '--loading-beat': `${waitingBeatMs}ms` }}>
          <span className="loading-sticker loading-sticker--compass"><PiCompass /></span>
          <img className="loading-mascot" src={ZELIA_MASCOT_SRC} width="420" height="520" alt="" />
          <span className="loading-sticker loading-sticker--study"><PiGraduationCap /></span>
          <PiStarFourFill className="loading-spark loading-spark--top" />
          <PiStarFourFill className="loading-spark loading-spark--bottom" />
        </div>
      )}
      <p className="loading-label" role="status">{label}</p>
      <div className="loading-track" role="progressbar" aria-label={label}>
        <span />
      </div>
      {illustrated && <p key={tipIndex} className="loading-message">{waitingTips[tipIndex]}</p>}
    </div>
  )
}
