import React from 'react'
import { useLocation } from 'react-router-dom'
import PublicHeader from './PublicHeader'
import PublicFooter from './PublicFooter'
import '../zelia-ui.css'

export default function ZeliaTheme({ children }) {
  const { pathname } = useLocation()
  const isSchoolLanding = /^\/espace-ecoles\/?$/.test(pathname)
  if (/^\/admin(?:\/|$)/.test(pathname) || (/^\/espace-ecoles\//.test(pathname) && !isSchoolLanding)) return children

  const isPublic = pathname === '/' || isSchoolLanding || /^\/(?:parents|equipe|blog|formations|metiers|legal)(?:\/|$)/.test(pathname)
  const isHome = pathname === '/'
  const isLegal = pathname.startsWith('/legal/')

  return (
    <div className={`zelia-ui${isPublic ? ' zelia-ui--public' : ''}${isHome ? ' zelia-ui--home' : ''}`}>
      {isPublic ? (
        <>
          <div className="zelia-ui__public-content">
            {isLegal && <PublicHeader />}
            {children}
          </div>
          <PublicFooter />
        </>
      ) : children}
    </div>
  )
}
