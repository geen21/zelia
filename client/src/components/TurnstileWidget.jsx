import React, { useEffect, useId, useRef, useState } from 'react'

const SCRIPT_ID = 'cloudflare-turnstile-api'
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let scriptPromise

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (scriptPromise) return scriptPromise

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID)
    const script = existing || document.createElement('script')
    const ready = () => window.turnstile
      ? resolve(window.turnstile)
      : reject(new Error('Turnstile did not initialize'))
    script.addEventListener('load', ready, { once: true })
    script.addEventListener('error', () => {
      script.remove()
      reject(new Error('Turnstile could not load'))
    }, { once: true })
    if (existing) return
    script.id = SCRIPT_ID
    script.src = SCRIPT_URL
    script.async = true
    script.defer = true
    document.head.appendChild(script)
  }).catch((error) => {
    scriptPromise = undefined
    throw error
  })

  return scriptPromise
}

export default function TurnstileWidget({
  siteKey,
  action = 'register',
  resetKey = 0,
  onVerify,
  onError
}) {
  const containerRef = useRef(null)
  const callbacksRef = useRef({ onVerify, onError })
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState(siteKey ? 'loading' : 'unavailable')
  const statusId = useId()

  callbacksRef.current = { onVerify, onError }

  useEffect(() => {
    let active = true
    let widgetId
    callbacksRef.current.onVerify?.('')

    if (!siteKey) {
      setStatus('unavailable')
      callbacksRef.current.onError?.('La vérification anti-bot n’est pas configurée.')
      return undefined
    }

    setStatus('loading')
    loadTurnstile()
      .then((turnstile) => {
        if (!active || !containerRef.current) return
        widgetId = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: 'light',
          size: 'flexible',
          callback: (token) => {
            if (!active) return
            setStatus('verified')
            callbacksRef.current.onVerify?.(token)
          },
          'expired-callback': () => {
            if (!active) return
            setStatus('expired')
            callbacksRef.current.onVerify?.('')
          },
          'error-callback': () => {
            if (!active) return
            setStatus('error')
            callbacksRef.current.onVerify?.('')
            callbacksRef.current.onError?.('La vérification anti-bot n’a pas pu être chargée. Réessaie.')
          }
        })
        if (active) setStatus((current) => current === 'loading' ? 'ready' : current)
      })
      .catch(() => {
        if (!active) return
        setStatus('error')
        callbacksRef.current.onError?.('La vérification anti-bot n’a pas pu être chargée. Réessaie.')
      })

    return () => {
      active = false
      if (widgetId !== undefined && window.turnstile) window.turnstile.remove(widgetId)
    }
  }, [siteKey, action, resetKey, attempt])

  const message = status === 'loading'
    ? 'Chargement de la vérification anti-bot…'
    : status === 'expired'
      ? 'La vérification a expiré. Recommence le contrôle.'
      : ''

  return (
    <div className="turnstile-widget" aria-busy={status === 'loading'} aria-describedby={message ? statusId : undefined}>
      <div ref={containerRef} className="turnstile-widget-control" />
      {message && <p className="turnstile-widget-message" id={statusId} role="status">{message}</p>}
      {status === 'error' && (
        <button type="button" className="secondary-action turnstile-widget-retry" onClick={() => setAttempt((value) => value + 1)}>
          Réessayer la vérification
        </button>
      )}
    </div>
  )
}
