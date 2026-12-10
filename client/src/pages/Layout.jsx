import React, { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { usersAPI } from '../lib/api'
import { buildAvatarFromProfile } from '../lib/avatar'
import { supabase } from '../lib/supabase'
import { TOOLBOX_ITEMS } from '../lib/levelMapping'
import ToolExperience, { ToolIcon } from '../components/ToolExperience'
import { trackSiteEvent } from '../lib/analytics.js'
import './Layout.css'

const HOME_NAV_ITEM = { to: '/app', label: "Conseiller d'orientation", icon: 'ph-compass', end: true }

const PRIMARY_NAV_ITEMS = [
  { to: '/app/discuter', label: 'Discuter', icon: 'ph-chat-circle-dots' },
  { to: '/app/outils', label: 'Outils', icon: 'ph-toolbox' },
  { to: '/app/formations', label: 'Formations et écoles', icon: 'ph-graduation-cap', matches: ['/app/formations', '/app/ecoles-partenaires'] }
]

const BOTTOM_NAV_ITEMS = [
  { to: '/app/results', label: 'Résultats', icon: 'ph-chart-line-up' }
]

const TOP_NAV_ITEMS = [HOME_NAV_ITEM, ...PRIMARY_NAV_ITEMS, ...BOTTOM_NAV_ITEMS]

function isNavItemActive(item, pathname) {
  if (item.end) return pathname === item.to
  const matches = item.matches || [item.to]
  return matches.some((match) => pathname === match || pathname.startsWith(`${match}/`))
}

function clearLocalAuthState() {
  localStorage.removeItem('token')
  localStorage.removeItem('supabase_auth_token')
  localStorage.removeItem('zelia_auth_after')
  localStorage.removeItem('pending_registration_email')
  localStorage.removeItem('pending_registration_after')
}

export default function Layout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [avatarUrl, setAvatarUrl] = useState('/static/images/logo-dark.png')
  const [userName, setUserName] = useState('Utilisateur')
  const [loggingOut, setLoggingOut] = useState(false)

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        const profileResponse = await usersAPI.getProfile().catch(() => null)
        if (!mounted) return

        const profile = profileResponse?.data?.profile
        if (profile) {
          if (user) setAvatarUrl(buildAvatarFromProfile(profile, user.id))
          setUserName(profile.first_name || profile.prenom || 'Utilisateur')
        }
      } catch {
        if (mounted) {
          setAvatarUrl('/static/images/logo-dark.png')
          setUserName('Utilisateur')
        }
      }
    })()
    return () => { mounted = false }
  }, [])

  const isChatSurface = location.pathname.startsWith('/app/discuter')
  const currentTool = TOOLBOX_ITEMS.find((tool) => tool.path === location.pathname.replace(/\/$/, '') && tool.id !== 'formations')

  async function logout() {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await supabase.auth.signOut({ scope: 'local' })
    } catch (error) {
      console.warn('Supabase logout failed', error)
    } finally {
      clearLocalAuthState()
      trackSiteEvent('logout')
      navigate('/login', { replace: true })
    }
  }

  const renderTopNavItem = (item) => {
    const isActive = isNavItemActive(item, location.pathname)
    return (
      <Link
        key={item.to}
        to={item.to}
        aria-label={item.label}
        aria-current={isActive ? 'page' : undefined}
        className={`zelia-topnav-link ${isActive ? 'is-active' : ''}`}
      >
        <ToolIcon name={item.icon} size={18} />
        <span>{item.label}</span>
      </Link>
    )
  }

  return (
    <div className="zelia-app-shell">
      <header className="zelia-app-topbar">
        <div className="zelia-topbar-inner">
          <Link to="/app" className="zelia-topbar-logo" title="Accueil Zélia" aria-label="Accueil Zélia">
            <img src="/static/images/logo-dark.png" alt="Zélia" />
          </Link>

          <nav className="zelia-topnav" aria-label="Navigation principale">
            {TOP_NAV_ITEMS.map(renderTopNavItem)}
          </nav>

          <div className="zelia-topbar-actions">
            <Link
              to="/app/profile"
              className="zelia-topbar-profile"
              title="Profil"
              aria-label="Profil"
            >
              <img src={avatarUrl} alt="" />
              <span className="zelia-topbar-profile-name">{userName}</span>
            </Link>
            <button
              type="button"
              onClick={logout}
              disabled={loggingOut}
              className="zelia-topbar-logout"
              title="Déconnexion"
              aria-label="Déconnexion"
            >
              <ToolIcon name={loggingOut ? 'ph-spinner-gap' : 'ph-sign-out'} size={18} className={loggingOut ? 'is-spinning' : undefined} />
            </button>
          </div>
        </div>
      </header>

      <div className="zelia-app-main">
      <main className={isChatSurface ? 'zelia-app-viewport is-chat' : 'zelia-app-viewport'}>
        <div className={isChatSurface ? 'zelia-app-content is-chat' : 'zelia-app-content'}>
          {currentTool ? <ToolExperience key={currentTool.id} tool={currentTool}><Outlet /></ToolExperience> : <Outlet />}
        </div>
      </main>
      </div>
    </div>
  )
}
