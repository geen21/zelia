import React from 'react'
import PublicHeader from '../components/PublicHeader'
import PublicFooter from '../components/PublicFooter'

export default function SurfaceShell({ surface, pathname, children }) {
  if (surface === 'public') {
    const skipTo = pathname === '/'
      ? '#landing-content'
      : pathname === '/parents'
        ? '#parents-content'
        : /^\/metiers(?:\/|$)/.test(pathname)
          ? '#metier-content'
          : /^\/blog\/.+/.test(pathname)
            ? '#contenu-article'
            : '#zelia-public-content'

    return (
      <>
        <div className="zelia-ui__public-content">
          <PublicHeader compact={pathname === '/'} skipTo={skipTo} />
          <div id="zelia-public-content" className="zelia-ui__public-main" tabIndex={-1}>{children}</div>
        </div>
        <PublicFooter />
      </>
    )
  }

  return <div className={`zelia-ui__surface zelia-ui__surface--${surface}`}>{children}</div>
}
