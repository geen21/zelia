import React from 'react'
import { useLocation } from 'react-router-dom'
import SurfaceShell from '../ui/SurfaceShell'
import '../zelia-ui.css'

function getSurface(pathname) {
  if (/^\/admin(?:\/|$)/.test(pathname)) return 'admin'
  if (/^\/app(?:\/|$)/.test(pathname)) return 'student'
  if (/^\/orientation(?:\/|$)/.test(pathname)) return 'orientation'
  if (/^\/(?:login|register)(?:\/|$)/.test(pathname) || /^\/auth\/callback(?:\/|$)/.test(pathname)) return 'auth'
  if (/^\/espace-ecoles\/.+/.test(pathname)) return 'partner'
  return 'public'
}

export default function ZeliaTheme({ children }) {
  const { pathname } = useLocation()
  const surface = getSurface(pathname)
  const isHome = pathname === '/'

  return (
    <div
      className={`zelia-ui zelia-ui--${surface}${isHome ? ' zelia-ui--home' : ''}`}
      data-ui-surface={surface}
    >
      <SurfaceShell surface={surface} pathname={pathname}>
        {children}
      </SurfaceShell>
    </div>
  )
}
