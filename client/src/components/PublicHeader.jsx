import React, { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { FiArrowUpRight, FiMenu, FiX } from 'react-icons/fi'
import { ZELIA_LOGO_SRC } from '../lib/brandAssets.js'
import './PublicHeader.css'

export default function PublicHeader({ compact = false, skipTo = '#zelia-public-content' }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const menuToggle = useRef(null)
  const location = useLocation()
  const closeMenu = () => setMobileMenuOpen(false)

  useEffect(() => {
    setMobileMenuOpen(false)
  }, [location.pathname, location.search, location.hash])

  return (
    <header className={`public-header${compact ? ' public-header--compact' : ''}`}>
      <a className="public-header__skip" href={skipTo}>Aller au contenu</a>
      <nav
        className="public-header__nav"
        aria-label="Navigation principale"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && mobileMenuOpen) {
            closeMenu()
            menuToggle.current?.focus()
          }
        }}
      >
        <Link to="/" className="public-header__logo" aria-label="Accueil zélia" onClick={closeMenu}>
          <img src={ZELIA_LOGO_SRC} alt="zélia" width="581" height="188" />
        </Link>
        {compact && <Link to="/orientation?nouveau=1" className="public-header__cta" onClick={closeMenu}>Commencer</Link>}
        <button
          ref={menuToggle}
          type="button"
          className="public-header__toggle"
          onClick={() => setMobileMenuOpen((open) => !open)}
          aria-expanded={mobileMenuOpen}
          aria-controls="public-header-menu"
          aria-label={mobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
        >
          {mobileMenuOpen ? <FiX aria-hidden="true" /> : <FiMenu aria-hidden="true" />}
        </button>
        <div id="public-header-menu" className={`public-header__links${mobileMenuOpen ? ' is-open' : ''}`}>
          <Link to="/espace-ecoles" className="public-header__link" onClick={closeMenu}>Écoles</Link>
          <Link to="/parents" className="public-header__link" onClick={closeMenu}>Parents</Link>
          <Link to="/blog" className="public-header__link public-header__link--blog" onClick={closeMenu}>Le blog</Link>
          {import.meta.env.VITE_METIER_PAGES_ENABLED === 'true' && <Link to="/metiers/" className="public-header__link" onClick={closeMenu}>Métiers</Link>}
          <Link to="/formations" className="public-header__link" onClick={closeMenu}>Formations</Link>
          <Link to="/equipe" className="public-header__link" onClick={closeMenu}>L'équipe</Link>
          <Link to="/login" className="public-header__link" onClick={closeMenu}>Me connecter</Link>
          {!compact && <Link to="/orientation?nouveau=1" className="public-header__cta" onClick={closeMenu}>
            Me découvrir <FiArrowUpRight aria-hidden="true" />
          </Link>}
        </div>
      </nav>
    </header>
  )
}
