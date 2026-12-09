import React, { Suspense } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { HelmetProvider } from 'react-helmet-async'
import ZeliaTheme from '../components/ZeliaTheme.jsx'
import Home from './Home.jsx'

export function renderHomePage() {
  return renderToString(
    <HelmetProvider context={{}}>
      <StaticRouter location="/">
        <ZeliaTheme>
          <Suspense>
            <Home />
          </Suspense>
        </ZeliaTheme>
      </StaticRouter>
    </HelmetProvider>
  )
}
