import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { assertSharedUX } from './fixtures/assert-shared-ux.mjs'
import { withZeliaUtm } from '../src/lib/outboundUrl.js'

const base = process.env.PARENTS_TEST_URL || 'http://127.0.0.1:5191'
const browser = await chromium.launch({ headless: true })
const videoUrl = 'https://www.youtube.com/embed/__cJzw_RYnM?si=pdYeNzrpT6uN0tOO'
const bookingFormUrl = withZeliaUtm('https://forms.gle/8gD7Uyab8Xf31HgV7')
const checkoutPath = '/__parent-checkout-test'
const parentSurvey2026Url = withZeliaUtm('https://www.letudiant.fr/etudes/parcoursup/parcoursup-77-des-parents-anxieux-face-a-la-plateforme-selon-un-dondage-exclusif-l-etudiant-et-fcpe.html')
const parentSurvey2025Url = withZeliaUtm('https://www.letudiant.fr/lycee/lorientation-une-affaire-de-famille-de-confiance-et-de-fiabilite-selon-notre-sondage-exclusif.html')

async function prepare(viewport, options = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: options.reducedMotion || 'no-preference' })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  const state = {
    enabled: true,
    priceAmount: 2490,
    paid: true,
    checkoutError: null,
    verificationError: null,
    kitError: null,
    checkoutRequests: [],
    verificationRequests: [],
    kitRequests: [],
    scriptErrors: [],
    ...options
  }
  page.on('pageerror', (error) => state.scriptErrors.push(error.message))
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const reply = (data, status = 200) => route.fulfill({
      status, contentType: 'application/json', body: JSON.stringify(data)
    })
    if (url.pathname.endsWith('/parents/kit/leads')) {
      state.kitRequests.push(request.postDataJSON())
      return state.kitError
        ? reply({ error: state.kitError }, 503)
        : reply({
            ok: true,
            downloadUrl: '/static/downloads/zelia-kit-allie-orientation.pdf',
            fileName: "Zélia – Le kit de l'allié orientation.pdf",
            emailSent: true
          }, 201)
    }
    if (url.pathname.endsWith('/payments/parent-training/config')) {
      if (state.configDelay) await new Promise((resolve) => setTimeout(resolve, state.configDelay))
      return reply({ enabled: state.enabled, priceAmount: state.priceAmount, priceCurrency: 'eur' })
    }
    if (url.pathname.endsWith('/payments/parent-training/checkout')) {
      state.checkoutRequests.push(request.postDataJSON())
      return state.checkoutError
        ? reply({ error: state.checkoutError }, 503)
        : reply({ url: `${base}${checkoutPath}` })
    }
    if (url.pathname.endsWith('/payments/parent-training/verify')) {
      state.verificationRequests.push(request.postDataJSON())
      return state.verificationError
        ? reply({ error: state.verificationError }, 503)
        : reply({ paid: state.paid })
    }
    if (url.pathname === checkoutPath) {
      return route.fulfill({ contentType: 'text/html', body: '<h1>Checkout fixture</h1>' })
    }
    if (url.href === videoUrl) {
      return route.fulfill({ contentType: 'text/html', body: '<body>Video fixture</body>' })
    }
    if (url.href === 'https://assets.calendly.com/assets/external/widget.js') {
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    }
    if (url.hostname === 'cdn.tailwindcss.com') {
      return route.fulfill({ contentType: 'application/javascript', body: 'window.tailwind = {}' })
    }
    if (url.origin === new URL(base).origin && !url.pathname.startsWith('/api/')) {
      return route.continue()
    }
    return route.abort()
  })
  return { context, page, state }
}

async function verifyLayout(page) {
  await assertSharedUX(page)
  await page.mouse.move(0, 0)
  await page.waitForTimeout(180)
  const problems = await page.evaluate(() => {
    const root = document.querySelector('.parents-landing')
    const issues = root.scrollWidth > root.clientWidth + 1 ? ['Landing overflow'] : []
    for (const element of document.querySelectorAll(
      '.public-header, .parents-hero, .parents-hero-cta, .parents-video iframe, .parents-kit-band, .parents-kit-card, .parents-kit-preview, .parents-module-card, .parents-situation-card, ' +
      '.parents-stat-card, .parents-stat-source, .parents-pricing-card, .identity-form-grid input, ' +
      '.parents-confirmation, .parents-booking-link'
    )) {
      const rect = element.getBoundingClientRect()
      if (rect.left < -1 || rect.right > innerWidth + 1) issues.push(element.className || element.tagName)
    }
    return issues
  })
  assert.deepEqual(problems, [])
  const spacingProblems = await page.evaluate(() => {
    const issues = []
    const hero = document.querySelector('.parents-hero').getBoundingClientRect()
    const expectedLeft = (document.documentElement.clientWidth - hero.width) / 2
    if (Math.abs(hero.left - expectedLeft) > 1) issues.push(`Hero width and centering: ${hero.width}px at ${hero.left}px`)
    for (const section of document.querySelectorAll('.parents-section')) {
      const rect = section.getBoundingClientRect()
      if (Math.abs(rect.left - hero.left) > 1 || Math.abs(rect.width - hero.width) > 1) {
        issues.push(`Misaligned section: ${section.className}`)
      }
      const style = getComputedStyle(section)
      const expectedPadding = innerWidth <= 600 ? 44 : 64
      if (Math.abs(parseFloat(style.paddingBottom) - expectedPadding) > 1 ||
          Math.abs(parseFloat(style.paddingTop) - expectedPadding) > 1) {
        issues.push(`Inconsistent section spacing: ${section.className}`)
      }
    }
    if (innerWidth > 1000) {
      const copy = document.querySelector('.parents-kit-copy').getBoundingClientRect()
      const card = document.querySelector('.parents-kit-card').getBoundingClientRect()
      const gap = card.left - copy.right
      if (gap < 24 || gap > 49) issues.push(`Kit columns spacing out of range: ${gap}`)
    }
    return issues
  })
  assert.deepEqual(spacingProblems, [])
  const bounds = await page.locator('.parents-video iframe').boundingBox()
  assert.ok(bounds && Math.abs(bounds.width / bounds.height - 16 / 9) < 0.01)
  // Read every box in one frame, including during the post-payment smooth scroll.
  const { heroCopy, heroMedia, boxes, details, form } = await page.evaluate(() => {
    const box = (element) => {
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return { x: rect.left, y: rect.top + scrollY, width: rect.width, height: rect.height }
    }
    return {
      heroCopy: box(document.querySelector('.parents-hero-copy')),
      heroMedia: box(document.querySelector('.parents-hero-media')),
      boxes: [...document.querySelectorAll('.parents-module-card')].map(box),
      details: box(document.querySelector('.parents-registration-details')),
      form: box(document.querySelector('.parents-pricing-card'))
    }
  })
  assert.ok(heroCopy && heroMedia)
  if (page.viewportSize().width > 1000) {
    assert.ok(heroMedia.x >= heroCopy.x + heroCopy.width, 'Desktop video must sit beside the introduction')
    assert.ok(heroMedia.y < page.viewportSize().height, 'Desktop video must be visible in the first viewport')
    assert.ok(boxes.every((box) => box && Math.abs(box.y - boxes[0].y) < 1), 'Desktop modules must share a row')
    if (form) {
      assert.ok(details && form && form.x >= details.x + details.width, 'Desktop registration must have a separate form column')
    }
  } else {
    assert.ok(heroMedia.y >= heroCopy.y + heroCopy.height, 'Mobile/tablet video must follow the introduction')
    assert.ok(boxes.every((box, index) => box && (!index || box.y >= boxes[index - 1].y + boxes[index - 1].height)),
      'Mobile/tablet modules must stack without overlap')
  }
}

async function verifySectionScroll(page, id) {
  try {
    await expect.poll(() => page.evaluate((targetId) => {
      const top = document.getElementById(targetId).getBoundingClientRect().top
      const headerBottom = document.querySelector('.public-header').getBoundingClientRect().bottom
      const target = parseFloat(getComputedStyle(document.getElementById(targetId)).scrollMarginTop)
      return top >= headerBottom - 1 && Math.abs(top - target) < 1
    }, id)).toBe(true)
  } catch (error) {
    console.error(`${id} scroll position:`, await page.evaluate((targetId) => ({
      url: location.href, width: innerWidth, height: innerHeight, scrollY,
      top: document.getElementById(targetId).getBoundingClientRect().top,
      headerBottom: document.querySelector('.public-header').getBoundingClientRect().bottom,
      margin: getComputedStyle(document.getElementById(targetId)).scrollMarginTop,
      focused: document.activeElement?.tagName
    }), id))
    throw error
  }
}

async function verifyInscriptionScroll(page) {
  return verifySectionScroll(page, 'inscription')
}

try {
  for (const viewport of [
    { width: 3840, height: 1080 }, { width: 2560, height: 1080 },
    { width: 1920, height: 1080 }, { width: 1440, height: 1000 }, { width: 1024, height: 900 },
    { width: 1000, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 740 }
  ]) {
    const { context, page, state } = await prepare(viewport)
    await page.goto(`${base}/parents`)
    await expect(page.locator('.parents-price-value')).toHaveText(/24,9\s*€/)
    await expect(page.locator('.parents-price-original')).toHaveCount(1)
    await expect(page.locator('.parents-price-original')).toHaveText('49,9 €')
    await expect(page.locator('.parents-promo-validity')).toHaveCount(1)
    await expect(page.locator('.parents-promo-validity')).toHaveText('Offre valable du 1 décembre au 30 décembre')
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Aller au contenu', exact: true })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#parents-content')).toBeFocused()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'La méthode pas-à-pas pour les parents de lycéens'
    )
    await expect(page.locator('.parents-hero-lead')).toHaveText(
      'Une formation pensée pour les parents et conçue avec eux, pour accompagner leur ado avec des repères simples et concrets.'
    )
    await expect(page.locator('.parents-hero a, .parents-hero button')).toHaveCount(1)
    await expect(page.locator('.parents-hero').getByRole('link', { name: 'Découvrir le programme', exact: true })).toBeVisible()
    await expect(page.locator('.parents-hero').getByRole('button')).toHaveCount(0)
    await expect(page.locator('.parents-hero + .parents-kit-band')).toHaveCount(1)
    await expect(page.locator('.parents-kit-band + #programme')).toHaveCount(1)
    await expect(page.locator('#programme + #inscription')).toHaveCount(1)
    await expect(page.locator('.parents-page-nav')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Une heure pour mieux l’accompagner.', exact: true })).toHaveCount(0)
    await expect(page.getByText("Vous n'avez pas à tout savoir.", { exact: true })).toHaveCount(0)

    await expect(page.locator('.parents-stat-value')).toHaveText(['77 %', '70 %', '51 %'])
    await expect(page.locator('.parents-stat-card p')).toHaveText([
      'des parents ressentent de l’anxiété face à Parcoursup.',
      'des familles déclarent que la mère passe le plus de temps sur l’orientation.',
      'des parents ne savent pas vers qui se tourner pour parler d’orientation scolaire.'
    ])
    await expect(page.locator('.parents-stat-method')).toHaveText([
      'Sondage en ligne auprès de 1 103 parents.',
      'Sondage en ligne auprès de 1 103 parents.',
      'Échantillon représentatif de 649 parents.'
    ])
    for (let index = 0; index < 3; index++) {
      await expect(page.locator('.parents-stat-source').nth(index)).toHaveAttribute('target', '_blank')
      await expect(page.locator('.parents-stat-source').nth(index)).toHaveAttribute('rel', 'noopener noreferrer')
    }
    await expect(page.locator('.parents-stat-source').nth(0)).toHaveAttribute('href', parentSurvey2026Url)
    await expect(page.locator('.parents-stat-source').nth(1)).toHaveAttribute('href', parentSurvey2026Url)
    await expect(page.locator('.parents-stat-source').nth(2)).toHaveAttribute('href', parentSurvey2025Url)
    await expect(page.locator('.parents-situations-grid h4')).toHaveText([
      'Le mur du silence', 'Le sentiment de désarroi', 'La jungle administrative'
    ])
    await expect(page.locator('.parents-modules-grid h3')).toHaveText(['Décoder', 'Le terrain', 'Le monde qui les attend', 'Les outils', 'Le dialogue'])
    await expect(page.locator('.parents-modules-grid ul li')).toHaveCount(20)
    await expect(page.locator('.parents-program-format')).toContainText('15 min de questions incluses')
    assert.equal((await page.locator('.parents-module-time').allTextContents()).reduce((sum, duration) => sum + parseInt(duration, 10), 15), 60)
    await expect(page.locator('.parents-section-copy').last()).toContainText('WhatsApp')
    const video = page.locator('.parents-video iframe')
    await expect(video).toHaveAttribute('src', videoUrl)
    await expect(video).toHaveAttribute('title', 'Présentation de la formation Zélia pour les parents')
    await expect(video).toHaveAttribute('allowfullscreen', '')
    await expect(video).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
    await expect(page.getByRole('heading', { name: "Le kit de l'allié orientation.", exact: true })).toBeVisible()
    await expect(page.locator('.parents-kit-metric-value')).toHaveText(['7', '8', '3'])
    const checkboxBox = await page.locator('#kit-consent').boundingBox()
    assert.ok(checkboxBox && checkboxBox.width <= 22 && checkboxBox.height <= 22, `Consent checkbox oversized: ${JSON.stringify(checkboxBox)}`)
    await expect(page.getByRole('button', { name: /Obtenir mon accès immédiat à la formation/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: "Je m'inscris", exact: true })).toHaveCount(0)
    await expect(page.locator('.parents-pricing-card button[type="submit"]')).toHaveCount(1)
    await expect(page.getByRole('button', { name: "Je m'inscris et je paie", exact: true })).toHaveCount(1)
    await expect(page.locator('.parents-kit-alt-cta')).toHaveCount(0)
    await page.getByRole('link', { name: 'Découvrir le programme', exact: true }).click()
    await verifySectionScroll(page, 'programme')
    for (const target of ['#kit-allie', '#programme', '#inscription', '#constat', '#plan-action']) {
      await expect(page.locator(target)).toHaveCount(1)
    }
    await expect(page.locator('.parents-footer a')).toHaveAttribute('href', 'mailto:nicolas.wiegele@zelia.io')
    await verifyLayout(page)
    assert.deepEqual(state.scriptErrors, [])
    assert.equal(state.checkoutRequests.length, 0)
    await context.close()
  }

  const { context, page, state } = await prepare({ width: 1280, height: 900 })
  await page.goto(`${base}/parents`)
  const kitSection = page.locator('#kit-allie')
  const kitSubmit = kitSection.getByRole('button', { name: 'Recevoir mon kit', exact: true })
  await kitSubmit.click()
  await expect(kitSection.locator('.parents-kit-error')).toHaveText('Merci de renseigner votre prénom, nom et adresse e-mail.')
  assert.equal(state.kitRequests.length, 0)
  await kitSection.getByLabel('Prénom', { exact: true }).fill(' Claire ')
  await kitSection.getByLabel('Nom', { exact: true }).fill(' Durand ')
  await kitSection.getByLabel('E-mail', { exact: true }).fill('claire@example.test')
  await kitSection.getByLabel('Téléphone', { exact: true }).fill('12')
  await kitSubmit.click()
  await expect(kitSection.locator('.parents-kit-error')).toHaveText('Merci de renseigner un numéro de téléphone valide.')
  await kitSection.getByLabel('Téléphone', { exact: true }).fill('06 12 34 56 78')
  await kitSubmit.click()
  await expect(kitSection.locator('.parents-kit-error')).toHaveText('Merci de cocher la case pour recevoir le kit et nos conseils orientation.')
  await kitSection.locator('#kit-consent').check()
  await kitSubmit.click()
  const downloadLink = kitSection.getByRole('link', { name: 'Télécharger le kit (PDF)', exact: true })
  await expect(downloadLink).toHaveAttribute('href', '/static/downloads/zelia-kit-allie-orientation.pdf')
  await expect(downloadLink).toHaveAttribute('download', "Zélia – Le kit de l'allié orientation.pdf")
  assert.deepEqual(state.kitRequests[0], {
    firstName: 'Claire',
    lastName: 'Durand',
    email: 'claire@example.test',
    phone: '06 12 34 56 78',
    consent: true,
    source: 'parents_page'
  })

  const pricingCard = page.locator('#inscription .parents-pricing-card')
  const submit = pricingCard.getByRole('button', { name: "Je m'inscris et je paie" })
  await submit.click()
  assert.equal(state.checkoutRequests.length, 0)
  await pricingCard.getByLabel('Prénom', { exact: true }).fill('   ')
  await pricingCard.getByLabel('Nom', { exact: true }).fill(' Martin ')
  await pricingCard.getByLabel('Email', { exact: true }).fill('camille@example.test')
  await submit.click()
  await expect(pricingCard.locator('.identity-error')).toHaveText('Merci de renseigner votre prénom, nom et email.')
  assert.equal(state.checkoutRequests.length, 0)
  await pricingCard.getByLabel('Prénom', { exact: true }).fill(' Camille ')
  state.checkoutError = 'Paiement indisponible pour le test.'
  await submit.click()
  await expect(pricingCard.locator('.identity-error')).toHaveText(state.checkoutError)
  await expect(submit).toBeEnabled()
  assert.deepEqual(state.checkoutRequests[0], { firstName: 'Camille', lastName: 'Martin', email: 'camille@example.test' })
  state.checkoutError = null
  await submit.click()
  await page.waitForURL(`${base}${checkoutPath}`)
  assert.equal(state.checkoutRequests.length, 2)
  assert.deepEqual(state.scriptErrors, [])
  await context.close()

  for (const scenario of [
    { query: '?checkout=cancelled', banner: 'Paiement annulé.', calendar: false },
    { query: '?checkout=success&session_id=cs_test', banner: 'Paiement confirmé !', calendar: true },
    { query: '?checkout=success&session_id=cs_test', viewport: { width: 320, height: 740 }, configDelay: 500, banner: 'Paiement confirmé !', calendar: true },
    { query: '?checkout=cancelled', reducedMotion: 'reduce', banner: 'Paiement annulé.', calendar: false },
    { query: '?checkout=success&session_id=cs_test', paid: false, banner: 'Paiement en attente ou incomplet.', calendar: false },
    { query: '?checkout=success&session_id=cs_test', verificationError: 'Verification fixture error', banner: 'Impossible de vérifier le paiement.', calendar: false },
    { query: '', enabled: false, banner: "Le paiement n'est pas encore configuré.", calendar: false },
    { query: '', priceAmount: 3500, calendar: false }
  ]) {
    const prepared = await prepare(scenario.viewport || { width: 390, height: 844 }, scenario)
    await prepared.page.goto(`${base}/parents${scenario.query}`)
    if (scenario.banner) await expect(prepared.page.locator('.parents-banner')).toContainText(scenario.banner)
    if (scenario.query) await verifyInscriptionScroll(prepared.page)
    if (scenario.calendar) {
      await expect(prepared.page.locator('.parents-confirmation')).toContainText("Choisissez votre créneau d'une heure")
      const bookingLink = prepared.page.locator('.parents-booking-link')
      await expect(bookingLink).toHaveAttribute('href', bookingFormUrl)
      await expect(bookingLink).toHaveAttribute('target', '_blank')
      await expect(bookingLink).toHaveAttribute('rel', 'noopener noreferrer')
      await expect(prepared.page.locator('script[src*="calendly"]')).toHaveCount(0)
      await expect(prepared.page.locator('.calendly-inline-widget')).toHaveCount(0)
      await expect(prepared.page.locator('.parents-pricing-card')).toHaveCount(0)
    } else {
      await expect(prepared.page.locator('.parents-booking-link')).toHaveCount(0)
      await expect(prepared.page.locator('.parents-pricing-card')).toBeVisible()
    }
    if (scenario.priceAmount) {
      await expect(prepared.page.locator('.parents-price-value')).toHaveText(/35,00\s*€/)
      await expect(prepared.page.locator('.parents-price-value')).toHaveCount(1)
      await expect(prepared.page.locator('.parents-pricing-card button[type="submit"]')).toHaveCount(1)
    }
    assert.deepEqual(prepared.state.verificationRequests, scenario.query.includes('session_id')
      ? [{ sessionId: 'cs_test' }]
      : [])
    assert.equal(prepared.state.checkoutRequests.length, 0)
    assert.deepEqual(prepared.state.scriptErrors, [])
    await verifyLayout(prepared.page)
    await prepared.context.close()
  }
  console.log('Parents page verified: simplified hero, sourced parent statistics, hero/kit/program/checkout order, one payment CTA, pricing, checkout and post-payment booking states (3840–320px).')
} finally {
  await browser.close()
}
