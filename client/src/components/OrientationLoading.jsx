import React from 'react'

export default function OrientationLoading({ label }) {
  return (
    <div className="orientation-loading">
      <p className="loading-label" role="status">{label}</p>
      <div className="loading-track" role="progressbar" aria-label={label}>
        <span />
      </div>
    </div>
  )
}
