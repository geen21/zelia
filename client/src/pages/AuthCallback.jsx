import React, { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import SEO from '../components/SEO'
import { supabase } from '../lib/supabase'
import { buildProfileFromSupabaseUser, persistAuthSessionAndOnboarding, resolveAuthAfter } from '../lib/authFlow'
import { queueAuthAnalyticsEvent } from '../lib/analytics.js'
import './Login.css'

export default function AuthCallback() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const [message, setMessage] = useState('Connexion en cours')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const after = resolveAuthAfter(params.get('after') || '')
        const code = params.get('code')
        const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''))
        const accessToken = hashParams.get('access_token')
        const refreshToken = hashParams.get('refresh_token')

        if (code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code)
          if (exchangeError) throw exchangeError
        } else if (accessToken && refreshToken) {
          const { error: sessionError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken
          })
          if (sessionError) throw sessionError
        }

        const { data, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const user = data?.session?.user
        if (!user) throw new Error('Session Supabase introuvable')

        if (active) setMessage('Préparation de ton espace')
        const target = await persistAuthSessionAndOnboarding({
          after,
          profileData: buildProfileFromSupabaseUser(user)
        })

        if (active) {
          queueAuthAnalyticsEvent('login', {
            method: user.app_metadata?.provider === 'google' ? 'google' : 'email',
            auth_context: after === 'orientation-analysis' ? 'orientation' : 'standalone'
          })
          navigate(target, { replace: true })
        }
      } catch (callbackError) {
        console.error('Auth callback error:', callbackError)
        if (!active) return
        setError(callbackError?.message || 'Connexion impossible')
      }
    })()
    return () => { active = false }
  }, [location.hash, navigate, params])

  return (
    <main className="auth-page auth-callback">
      <SEO
        title="Authentification - Zélia"
        description="Connexion à votre compte Zélia."
        url=""
        noindex
      />
      <section className="auth-card auth-callback-card" aria-live="polite" aria-busy={!error}>
        <img src="/static/images/logo-dark.png" alt="Zélia" className="auth-callback-logo" />
        {error ? (
          <>
            <h1>Connexion interrompue</h1>
            <div className="auth-feedback auth-feedback--error" role="alert"><p>{error}</p></div>
            <button onClick={() => navigate('/login', { replace: true })} className="zelia-button">
              Retour à la connexion
            </button>
          </>
        ) : (
          <>
            <span className="auth-spinner" aria-hidden="true" />
            <h1>{message}</h1>
            <p className="auth-callback-copy">Je récupère ton compte et tes réponses.</p>
          </>
        )}
      </section>
    </main>
  )
}
