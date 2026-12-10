import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { assertSharedUX } from './fixtures/assert-shared-ux.mjs'

const base = process.env.UNIFIED_UI_TEST_URL || 'http://127.0.0.1:5187'
const browser = await chromium.launch({ headless: true })

const routeMatrix = [
  ['/', 'public'],
  ['/parents', 'public'],
  ['/espace-ecoles', 'public'],
  ['/equipe', 'public'],
  ['/blog', 'public'],
  ['/formations', 'public'],
  ['/metiers/', 'public'],
  ['/legal/mentions-legales', 'public'],
  ['/page-introuvable-pour-test', 'public'],
  ['/login', 'auth'],
  ['/register', 'auth'],
  ['/orientation', 'orientation'],
  ['/espace-ecoles/inscription', 'partner'],
  ['/espace-ecoles/connexion', 'partner'],
  ['/admin/connexion', 'admin']
]

try {
  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
    { width: 320, height: 740 }
  ]) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' })
    const page = await context.newPage()
    const scriptErrors = []
    page.on('pageerror', (error) => scriptErrors.push(error.message))
    page.setDefaultTimeout(15000)
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin === new URL(base).origin && url.pathname === '/api/payments/parent-training/config') {
        return route.fulfill({ json: { enabled: true, priceAmount: 2500, priceCurrency: 'eur' } })
      }
      if (url.origin === new URL(base).origin && url.pathname === '/api/formations') {
        return route.fulfill({ json: { formations: [], total: 0 } })
      }
      if (url.origin === new URL(base).origin && /^\/api\/formations\/[^/]+$/.test(url.pathname)) {
        return route.fulfill({ status: 404, json: { error: 'Fixture formation absente' } })
      }
      if (url.origin === new URL(base).origin && url.pathname.startsWith('/metiers-data/')) {
        return route.fulfill({ status: 404, json: { error: 'Fixture métier absente' } })
      }
      if (url.origin === new URL(base).origin && url.pathname.startsWith('/api/')) {
        return route.fulfill({ status: 404, json: { error: 'Fixture indisponible' } })
      }
      if (url.origin === new URL(base).origin) return route.continue()
      return route.abort()
    })

    for (const [path, surface] of routeMatrix) {
      await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' })
      await expect(page.locator(`.zelia-ui[data-ui-surface="${surface}"]`)).toHaveCount(1)
      await assertSharedUX(page)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
      assert.equal(overflow, false, `${path} overflows at ${viewport.width}px`)
      await expect(page.locator('.public-header')).toHaveCount(surface === 'public' ? 1 : 0)
      await expect(page.locator('.public-footer')).toHaveCount(surface === 'public' ? 1 : 0)
      assert.deepEqual(scriptErrors, [], `${path} emitted a runtime error`)
      console.log(`OK ${surface} ${viewport.width}px ${path}`)
    }

    await context.close()
  }
  console.log('Unified UI verified across public, auth, orientation, partner and admin entry surfaces.')
} finally {
  await browser.close()
}
