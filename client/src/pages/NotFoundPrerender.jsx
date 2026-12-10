import React from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { HelmetProvider } from 'react-helmet-async'
import ZeliaTheme from '../components/ZeliaTheme.jsx'
import NotFound from './NotFound.jsx'

export function renderNotFoundPage() {
  return renderToString(
    <HelmetProvider context={{}}>
      <StaticRouter location="/404">
        <ZeliaTheme>
          <NotFound />
        </ZeliaTheme>
      </StaticRouter>
    </HelmetProvider>
  )
}
