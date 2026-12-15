import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect as baseExpect } from '@playwright/test'
import { blogPosts } from '../src/pages/blog/posts.js'
import { HOME_SEO_TITLE, ZELIA_HERO_MASCOT_MOBILE_SRC, ZELIA_HERO_MASCOT_SRC, ZELIA_MASCOT_SRC } from '../src/lib/brandAssets.js'
import { assertSharedUX } from './fixtures/assert-shared-ux.mjs'

const expect = baseExpect.configure({ timeout: 15000 })
const base = process.env.LANDING_TEST_URL || 'http://127.0.0.1:5187'
const origin = new URL(base).origin
const originalOrder = blogPosts.map((post) => post.slug)
const latestPosts = [...blogPosts].sort((a, b) => new Date(b.dateIso) - new Date(a.dateIso)).slice(0, 3)
const output = await mkdtemp(join(tmpdir(), 'zelia-landing-'))
console.log(`Landing screenshots: ${output}`)
const browser = await chromium.launch({ headless: true })
const user = { id: 'landing-fixture', email: 'landing@example.com', user_metadata: {} }

async function prepare(width, storageKey) {
  const context = await browser.newContext({
    viewport: { width, height: width <= 390 ? 844 : 1000 },
    reducedMotion: width === 320 ? 'reduce' : 'no-preference'
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.text().includes('Landing session check failed')) errors.push(message.text())
  })
  await context.addInitScript(({ origin, storageKey }) => {
    if (location.origin !== origin || window !== window.top) return
    window.tailwind = { config: {} }
    if (storageKey) localStorage.setItem(storageKey, 'landing-fixture-token')
    window.landingShares = { copied: [], native: [], prompts: [], failure: false, cancel: false }
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          if (window.landingShares.failure) throw new Error('Clipboard fixture failure')
          window.landingShares.copied.push(text)
        }
      }
    })
    window.prompt = (message, value) => {
      window.landingShares.prompts.push({ message, value })
      return value
    }
  }, { origin, storageKey })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'cdn.tailwindcss.com') {
      return route.fulfill({ contentType: 'application/javascript', body: 'window.tailwind = { config: {} }' })
    }
    if (url.pathname.includes('/auth/v1/')) return route.fulfill({ json: user })
    // Test the landing's destinations without running their onboarding or payment flows.
    if (url.origin === origin && /\/src\/pages\/(?:Login|Questionnaire|ParentsFormation|ConversationalHome|AuthCallback|school-portal\/SchoolPortalHome)\.jsx$/.test(url.pathname)) {
      return route.fulfill({ contentType: 'application/javascript', body: "export default function LandingDestination() { return 'Destination landing simulée' }" })
    }
    if (url.origin === origin && url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/users/me') return route.fulfill({ json: { user } })
      if (url.pathname === '/api/users/profile') return route.fulfill({ json: { profile: user } })
      errors.push(`Unexpected landing fixture request: ${route.request().method()} ${url.pathname}`)
      return route.fulfill({ status: 404, json: { error: 'Unexpected fixture request' } })
    }
    if (url.origin === origin) return route.continue()
    return route.abort()
  })
  return { context, page, errors }
}

async function assertLayout(page) {
  await page.evaluate(() => document.fonts.ready)
  await assertSharedUX(page)
  const issues = await page.evaluate(() => {
    const problems = []
    for (const element of document.querySelectorAll(
      '.home-copy, .zelia-home-avatar-frame, .home-orbit-card, .home-comparison, .home-how .zelia-card, ' +
      '.home-how blockquote, .zelia-home-blog-card, .home-audience, .home-faq-item, .home-persona'
    )) {
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      if (rect.left < -1 || rect.right > innerWidth + 1) problems.push(`Off-screen: ${element.className}`)
      if (element.scrollWidth > element.clientWidth + 1) problems.push(`Clipped: ${element.className}`)
    }
    const content = document.querySelector('.home-hero .home-copy').getBoundingClientRect()
    const art = document.querySelector('.zelia-home-avatar-scene').getBoundingClientRect()
    if (content.right > art.left && art.right > content.left && content.bottom > art.top && art.bottom > content.top) problems.push('Hero overlap')
    if (innerWidth <= 600 && content.bottom >= art.top) problems.push('Hero artwork must follow the text on mobile')
    if (art.width > 520 || art.width < 270) problems.push('Hero illustration is out of proportion')
    const luminance = (rgb) => {
      const channels = rgb.match(/\d+/g).slice(0, 3).map((n) => +n / 255)
      return channels.reduce((sum, n, i) => sum + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4), 0)
    }
    for (const text of document.querySelectorAll(
      '.home-hero h1 span, .home-copy > p, .home-how blockquote, .home-contact-card > p, .home-comparison td, .home-actions > *, .home-faq-item summary, .home-hero-cta'
    )) {
      let background = text
      while (getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)') background = background.parentElement
      const colors = [getComputedStyle(text).color, getComputedStyle(background).backgroundColor].map(luminance).sort((a, b) => a - b)
      if ((colors[1] + .05) / (colors[0] + .05) < 4.5) problems.push(`Insufficient contrast: ${text.textContent.trim()}`)
    }
    if (parseFloat(getComputedStyle(document.querySelector('.home-how blockquote')).fontSize) < 17) problems.push('Quiz example text is too small')
    return problems
  })
  assert.deepEqual(issues, [])
}

async function verifySharing(page) {
  const share = page.getByRole('button', { name: 'Partager à un proche', exact: true })
  await share.click()
  await expect(page.getByRole('status')).toHaveText('Lien copié ! À toi de le partager.')
  const copied = await page.evaluate(() => window.landingShares.copied)
  assert.equal(copied.length, 1)
  assert.ok(copied[0].includes(`${base}/`))

  await page.evaluate(() => { window.landingShares.failure = true })
  await share.click()
  await expect(page.getByRole('status')).toContainText("Le partage n'a pas fonctionné")
  await page.evaluate(() => {
    window.landingShares.failure = false
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data) => {
        if (window.landingShares.cancel) throw new DOMException('Cancelled', 'AbortError')
        window.landingShares.native.push(data)
      }
    })
  })
  await share.click()
  await expect(page.getByRole('status')).toHaveText('Merci de faire découvrir zélia !')
  assert.equal(await page.evaluate(() => window.landingShares.native[0].url), `${base}/`)
  assert.equal(await page.evaluate(() => window.landingShares.native[0].title), 'zélia')
  assert.ok((await page.evaluate(() => window.landingShares.native[0].text)).startsWith('Découvre zélia'))
  await page.evaluate(() => { window.landingShares.cancel = true })
  await share.click()
  await expect(page.getByRole('status')).toBeEmpty()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
  })
  await share.click()
  const prompts = await page.evaluate(() => window.landingShares.prompts)
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0].value, `${base}/`)
}

try {
  for (const width of [2560, 1920, 1440, 1000, 768, 390, 320]) {
    const { context, page, errors } = await prepare(width)
    try {
      await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
      // Avoid legacy smooth scrolling racing keyboard focus and screenshot capture.
      await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto' })
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
      const title = page.getByRole('heading', { level: 1 })
      await expect(title).toHaveText('Avec zélia, ce sont les écoles qui viennent à toi.')
      await expect(title).toHaveCSS('font-family', /^"Bricolage Grotesque"/)
      await expect(page.locator('.home-hero .home-copy > p')).toContainText('Fini de galérer à chercher la bonne formation.')
      await expect(page.getByRole('heading', { name: 'Comment ça marche', exact: true })).toBeVisible()
      const quote = page.locator('.home-how blockquote')
      await expect(quote).toHaveText('« Je préfère démonter un objet plutôt que lire sa notice. »')
      await expect(quote).toHaveCSS('font-family', /^"Bricolage Grotesque"/)
      assert.ok(await page.evaluate(async () => {
        const faces = await document.fonts.load('650 17px "Bricolage Grotesque"', 'zélia, cœur et études.')
        return faces.some((face) => face.family === 'Bricolage Grotesque' && face.status === 'loaded')
      }), 'Bricolage Grotesque must load, not just appear in the font stack')
      const avatar = page.getByRole('img', { name: /La mascotte zélia/ })
      const expectedHeroSource = width <= 600 ? ZELIA_HERO_MASCOT_MOBILE_SRC : ZELIA_HERO_MASCOT_SRC
      await expect(avatar).toBeVisible()
      await expect(avatar).toHaveAttribute('src', ZELIA_MASCOT_SRC)
      await expect(avatar).toHaveAttribute('fetchpriority', 'high')
      await expect.poll(() => avatar.evaluate((image) => image.complete && image.naturalWidth === (image.currentSrc.includes('-mobile') ? 280 : 420))).toBe(true)
      assert.equal(await avatar.evaluate((image) => new URL(image.currentSrc).pathname), expectedHeroSource)
      assert.deepEqual(
        await page.evaluate((sources) => performance.getEntriesByType('resource').map(({ name }) => new URL(name).pathname).filter((path) => sources.includes(path)), [ZELIA_HERO_MASCOT_SRC, ZELIA_HERO_MASCOT_MOBILE_SRC, ZELIA_MASCOT_SRC]),
        [expectedHeroSource]
      )
      const avatarBounds = await avatar.boundingBox()
      assert.ok(avatarBounds.width >= 140 && avatarBounds.height >= 174, 'The Zelia avatar must be prominent, not a thumbnail.')
      await expect(page.locator('.zelia-home-avatar-frame')).toHaveCSS('background-color', 'rgb(124, 58, 237)')
      await expect(page).toHaveTitle(HOME_SEO_TITLE)
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://zelia.io/')
      await expect(page.locator('.zelia-home')).toHaveCSS('background-color', 'rgb(251, 248, 243)')
      await expect(page.locator('.home-hero-cta')).toHaveCSS('background-color', 'rgb(214, 251, 140)')
      await expect(page.locator('.home-hero-cta')).toHaveAccessibleName('Commencer !')
      await expect(page.locator('#systeme')).toHaveCSS('background-color', 'rgb(20, 20, 20)')
      await expect(page.locator('#choix')).toHaveCSS('background-color', 'rgb(124, 58, 237)')
      await expect(page.locator('#reorientation')).toHaveCSS('background-color', 'rgb(214, 251, 140)')
      await expect(page.locator('.home-proof')).toContainText('20 questions + 6 préférences')
      await expect(page.locator('#carte .persona-profile-summary')).toHaveCount(0)
      assert.deepEqual(await page.locator('main > section').evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-labelledby'))), [
        'landing-title', 'home-systeme-title', 'home-how-title', 'home-choice-title', 'home-persona-title', 'home-reorientation-title',
        'landing-blog-title', null, 'landing-faq-title', 'home-final-title'
      ])
      const blogLinks = page.locator('.zelia-home-blog-card > a')
      await expect(blogLinks).toHaveCount(latestPosts.length)
      for (const [index, post] of latestPosts.entries()) {
        await expect(blogLinks.nth(index)).toHaveAccessibleName(post.title)
        await expect(blogLinks.nth(index)).toHaveAttribute('href', `/blog/${post.slug}`)
        await expect(blogLinks.nth(index)).toContainText(post.readingTime)
      }
      const sourceOrder = await page.evaluate(async () => {
        const { blogPosts } = await import('/src/pages/blog/posts.js')
        return blogPosts.map((post) => post.slug)
      })
      assert.deepEqual(sourceOrder, originalOrder, 'The landing must not reorder the blog catalogue.')
      await expect(page.locator('.public-footer').getByRole('link', { name: 'Le blog', exact: true })).toHaveAttribute('href', '/blog')
      await expect(page.locator('.public-footer')).toHaveCSS('margin-top', '0px')
      await expect(page.locator('.home-actions a')).toHaveAttribute('href', '/orientation?nouveau=1')
      await expect(page.locator('#carte a')).toHaveAttribute('href', '/orientation?nouveau=1')
      await expect(page.getByRole('link', { name: 'Découvrir la formation parents', exact: true })).toHaveAttribute('href', '/parents')
      await expect(page.locator('.home-audiences').getByRole('link', { name: 'Devenir école partenaire' })).toHaveAttribute('href', '/espace-ecoles')
      await expect(page.getByRole('link', { name: 'Mentions légales', exact: true })).toHaveAttribute('href', '/legal/mentions-legales')
      await expect(page.getByRole('link', { name: 'CGU, CGV & confidentialité', exact: true })).toHaveAttribute('href', '/legal/conditions')
      const nav = page.getByRole('navigation', { name: 'Navigation principale' })
      if (width === 1440) {
        await page.getByRole('link', { name: 'Aller au contenu' }).press('Enter')
        await expect(page.getByRole('main')).toBeFocused()
        await page.evaluate(() => history.replaceState(null, '', location.pathname))
      }
      if (process.env.VITE_METIER_PAGES_ENABLED !== undefined) {
        await expect(nav.getByRole('link', { name: 'Métiers', exact: true, includeHidden: true })).toHaveCount(process.env.VITE_METIER_PAGES_ENABLED === 'true' ? 1 : 0)
      }
      await expect(nav.getByRole('link', { name: 'Formations', exact: true, includeHidden: true })).toHaveAttribute('href', '/formations')
      const toggle = nav.getByRole('button')
      await expect(nav.getByRole('link', { name: 'Commencer', exact: true })).toBeVisible()
      if (width <= 980) {
        await expect(nav.getByRole('link', { name: 'Le blog', exact: true })).toBeHidden()
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await toggle.press('Enter')
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await expect(nav.getByRole('link', { name: 'Le blog', exact: true })).toBeVisible()
        await toggle.press('Tab')
        await expect(nav.getByRole('link', { name: 'Écoles', exact: true })).toBeFocused()
        await page.keyboard.press('Escape')
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect(toggle).toBeFocused()
        await toggle.click()
      } else {
        await expect(toggle).toBeHidden()
        await expect(nav.getByRole('link', { name: 'Le blog', exact: true })).toBeVisible()
      }
      await expect(nav.getByRole('link', { name: 'Me connecter', exact: true })).toHaveAttribute('href', '/login')
      await nav.getByRole('link', { name: 'Le blog', exact: true }).click()
      await expect(page).toHaveURL(`${base}/blog`)
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Les coulisses')
      await page.goBack()
      if (width <= 980) await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await page.locator('.zelia-home-blog-card > a').first().click()
      await expect(page).toHaveURL(`${base}/blog/${latestPosts[0].slug}`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(latestPosts[0].title)
      await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0)
      await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
      await page.goBack()
      await page.getByRole('link', { name: 'Voir tous les articles', exact: true }).click()
      await expect(page).toHaveURL(`${base}/blog`)
      await page.goBack()
      const summary = page.locator('.home-faq-item summary').first()
      await summary.focus()
      await summary.press('Enter')
      await expect(page.locator('.home-faq-item').first()).toHaveAttribute('open', '')
      await expect(page.locator('.home-faq-item').first().locator('p')).toContainText('Aimer une formation ne transmet rien.')
      await expect(summary).toHaveCSS('outline-style', 'solid')
      await summary.press('Space')
      await expect(page.locator('.home-faq-item').first()).not.toHaveAttribute('open')
      await page.locator('#carte').evaluate((section) => section.scrollIntoView())
      const card = page.locator('#carte .persona-profile-summary')
      await expect(card.getByRole('heading', { name: 'Ton profil zélia' })).toBeVisible()
      await expect(card.getByRole('heading', { name: 'Le Compétiteur' })).toBeVisible()
      await expect(card.getByText('Leadership', { exact: true })).toBeVisible()
      await expect(card.getByText('Sport & performance', { exact: true })).toBeVisible()
      const brandingViolations = await page.evaluate(() => {
        const metadataNames = new Set([
          'author', 'description', 'keywords', 'og:description', 'og:image:alt',
          'og:site_name', 'og:title', 'twitter:description', 'twitter:image:alt', 'twitter:title'
        ])
        const values = [
          document.title,
          document.body.innerText,
          ...Array.from(document.querySelectorAll('meta[content]'))
            .filter((meta) => metadataNames.has(meta.getAttribute('name') || meta.getAttribute('property')))
            .map((meta) => meta.getAttribute('content')),
          ...Array.from(document.querySelectorAll('[alt], [aria-label], [title]'))
            .flatMap((element) => ['alt', 'aria-label', 'title'].map((attribute) => element.getAttribute(attribute)))
            .filter(Boolean)
        ]
        return values.flatMap((value) => (
          value.match(/\bz(?:e|é)lia\b/giu) || []
        ).filter((brand) => brand !== 'zélia'))
      })
      assert.deepEqual(brandingViolations, [])
      const mobileCta = page.locator('.home-mobile-cta a')
      if (width <= 600) {
        await expect(mobileCta).toBeInViewport({ ratio: 1 })
        await expect(mobileCta).toHaveAttribute('href', '/orientation?nouveau=1')
        await page.locator('.public-footer').evaluate((footer) => footer.scrollIntoView())
        await expect(mobileCta).toBeHidden()
      } else {
        await expect(mobileCta).toBeHidden()
      }
      await assertLayout(page)
      if (width === 320) {
        await expect(page.locator('.zelia-home-blog-card').first()).toHaveCSS('transition-duration', '0s')
        await expect(page.locator('.home-orbit-card').first()).toHaveCSS('animation-name', 'none')
      }
      await page.evaluate(() => {
        document.activeElement?.blur()
        window.scrollTo({ top: 0, behavior: 'instant' })
      })
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
      await expect(mobileCta).toBeHidden()
      await expect(nav).toBeInViewport({ ratio: 1 })
      await page.screenshot({ path: join(output, `landing-${width}.png`) })
      await expect(nav).toBeInViewport({ ratio: 1 })
      if (width === 1440 || width === 320) {
        await page.locator('.zelia-home-blog-grid').evaluate((grid) => grid.scrollIntoView({ block: 'start', behavior: 'instant' }))
        await page.screenshot({ path: join(output, `landing-blog-${width}.png`) })
      }
      if (width === 1440) {
        await verifySharing(page)
        for (const [selector, path] of [
          ['.home-actions a', '/orientation?nouveau=1'],
          ['.public-header__nav a[href="/login"]', '/login'],
          ['.home-audiences a[href="/parents"]', '/parents'],
          ['.home-audiences a[href="/espace-ecoles"]', '/espace-ecoles']
        ]) {
          if (path === '/login' && width <= 980) await toggle.click()
          await page.locator(selector).click()
          await expect(page).toHaveURL(`${base}${path}`)
          await expect(page.getByText('Destination landing simulée', { exact: true })).toBeVisible()
          await page.goBack()
        }
      }
      assert.deepEqual(errors, [])
      console.log(`OK landing ${width}px: layout, blog links, latest posts, keyboard and navigation`)
    } finally {
      await context.close()
    }
  }

  for (const storageKey of ['supabase_auth_token', 'token']) {
    const { context, page, errors } = await prepare(390, storageKey)
    try {
      await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' })
      await expect(page).toHaveURL(`${base}/app`)
      assert.deepEqual(errors, [])
      console.log(`OK landing authenticated redirect (${storageKey})`)
    } finally {
      await context.close()
    }
  }
  const { context, page } = await prepare(390)
  try {
    const hash = '#access_token=landing-fixture-token&refresh_token=landing-fixture-refresh'
    await page.goto(`${base}/${hash}`, { waitUntil: 'domcontentloaded' })
    await expect(page).toHaveURL(`${base}/auth/callback${hash}`)
    await expect(page.getByText('Destination landing simulée', { exact: true })).toBeVisible()
    console.log('OK landing auth callback preserves the token hash')
  } finally {
    await context.close()
  }
  console.log(`Landing verification passed. Screenshots: ${output}`)
} finally {
  await browser.close()
}
