import React, { Suspense } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { HelmetProvider } from 'react-helmet-async'
import ZeliaTheme from '../components/ZeliaTheme.jsx'
import Home from './Home.jsx'
import Equipe from './Equipe.jsx'

export function renderStaticPublicPage(path) {
  let content
  if (path === '/') content = <Home />
  else if (path === '/equipe') content = <Suspense><Equipe /></Suspense>
  else return ''

  return renderToString(
    <HelmetProvider context={{}}>
      <StaticRouter location={path}>
        <ZeliaTheme>
          <Suspense>{content}</Suspense>
        </ZeliaTheme>
      </StaticRouter>
    </HelmetProvider>
  )
}
