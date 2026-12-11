import React, { useRef } from 'react'
import { PiSparkleFill, PiStarFourFill } from 'react-icons/pi'
import { ZELIA_MASCOT_SRC } from '../lib/brandAssets.js'

export default function OrientationMilestoneReward({ milestone }) {
  const tiltRef = useRef(null)

  if (!milestone) return null

  const handlePointerMove = (event) => {
    const target = tiltRef.current
    if (!target || event.pointerType !== 'mouse') return
    const rect = event.currentTarget.getBoundingClientRect()
    const nx = ((event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 2
    const ny = ((event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 2
    target.style.setProperty('--milestone-tilt-y', `${(nx * 14).toFixed(2)}deg`)
    target.style.setProperty('--milestone-tilt-x', `${(-ny * 10).toFixed(2)}deg`)
  }

  const handlePointerLeave = () => {
    const target = tiltRef.current
    if (!target) return
    target.style.setProperty('--milestone-tilt-y', '0deg')
    target.style.setProperty('--milestone-tilt-x', '0deg')
  }

  return (
    <div
      className={`question-milestone question-milestone--${milestone.tone}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div className="milestone-zelia-stage" aria-hidden="true">
        <div ref={tiltRef} className="milestone-zelia-tilt">
          <div className="milestone-zelia-rig">
            <span className="milestone-zelia-back">
              <PiSparkleFill aria-hidden="true" />
            </span>
            <span className="milestone-zelia-disc" />
            <span className="milestone-zelia-orbit" />
            <img
              className="milestone-zelia-avatar"
              src={ZELIA_MASCOT_SRC}
              alt=""
              width="80"
              height="99"
              decoding="async"
            />
            <span className="milestone-zelia-sheen" />
            <PiStarFourFill className="milestone-zelia-spark milestone-zelia-spark--1" aria-hidden="true" />
            <PiStarFourFill className="milestone-zelia-spark milestone-zelia-spark--2" aria-hidden="true" />
            <PiStarFourFill className="milestone-zelia-spark milestone-zelia-spark--3" aria-hidden="true" />
          </div>
        </div>
        <span className="milestone-zelia-shadow" />
      </div>
      <div className="milestone-copy">
        <span className="milestone-badge">
          <PiSparkleFill aria-hidden="true" />
          {milestone.badge}
        </span>
        <p className="milestone-text">{milestone.text}</p>
      </div>
    </div>
  )
}
