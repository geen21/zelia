import assert from 'node:assert/strict'
import { assertSharedUX } from './fixtures/assert-shared-ux.mjs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { rankPartnerFormations } from '../src/lib/partnerRelevance.js'

const base = process.env.FORMATIONS_TEST_URL || 'http://127.0.0.1:5187'
const output = join(tmpdir(), 'zelia-formations-tests')
await mkdir(output, { recursive: true })
const tailwindResponse = await fetch('https://cdn.tailwindcss.com', { signal: AbortSignal.timeout(30000) })
assert.ok(tailwindResponse.ok, 'The application Tailwind runtime must be available for a representative UI check')
const tailwindScript = await tailwindResponse.text()
const browser = await chromium.launch({ headless: true })
const user = { id: 'formation-explorer-fixture', first_name: 'Camille', department: '75' }
const rows = [
  { id: 1, nm: ['BTS Services informatiques aux organisations'], nmc: 'BTS-SIO', etab_nom: 'Lycée national', commune: 'Paris', departement: 'Paris', etab_url: 'https://example.com/national',
    fiche: 'https://example.com/fiche?utm_source=old&utm_campaign=rentree#inscription', dataviz: 'https://example.com/stats',
    facebook: 'https://www.facebook.com/ecole', linkedin: 'https://www.linkedin.com/school/ecole', youtube: 'https://www.youtube.com/@ecole',
    email: 'contact@example.com', telephone: '0123456789' },
  { id: 2, nm: ['BTS Tourisme'], etab_nom: 'Lycée des voyages', commune: 'Lyon' }
]
const discoveredRows = Array.from({ length: 36 }, (_, i) => ({
  ...rows[0], id: i + 10, etab_nom: `Lycée national ${String(i + 1).padStart(2, '0')}`,
  nm: [`BTS Services informatiques aux organisations - option ${i % 2 ? 'SLAM' : 'SISR'}`]
}))
const partners = Array.from({ length: 31 }, (_, i) => ({
  id: `partner-${String(i).padStart(2, '0')}`, school_name: `École ${String(i).padStart(2, '0')}`,
  formation_name: 'BTS Services informatiques aux organisations', diploma_level: 'Bac+2',
  city: i % 2 ? 'Lyon' : 'Paris', is_active: true, show_in_results: true, highlight_in_results: i !== 2,
  description: 'Objectif: Apprendre à développer. Débouchés: Développement informatique.',
  link: i === 3 ? 'javascript:alert(1)' : 'https://example.com/school'
}))
partners.push({ ...partners[0], id: 'tourism', school_name: 'École des voyages', formation_name: 'BTS Tourisme' })
partners.push({ ...partners[0], id: 'hidden', show_in_results: false, school_name: 'École hors recommandations' })
partners.push({ ...partners[0], id: 'second-campus', city: 'Lyon' })

async function prepare(viewport, options = {}) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(30000)
  const errors = []
  const state = { noTest: false, failure: '', degree: 'BTS SIO', mutations: [], requests: [], ...options }
  page.on('pageerror', (error) => errors.push(error.message))
  await context.addInitScript(() => {
    localStorage.setItem('token', 'formation-explorer-fixture')
    window.tailwind = { config: {} }
  })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'cdn.tailwindcss.com') return route.fulfill({ contentType: 'text/javascript', body: tailwindScript })
    return url.origin === new URL(base).origin || url.pathname.includes('/api/') ? route.continue() : route.abort()
  })
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^.*\/api/, '')
    state.requests.push({ path, q: url.searchParams.get('q'), page: url.searchParams.get('page'), department: url.searchParams.get('departement'),
      levels: url.searchParams.get('study_levels'), matching: url.searchParams.get('matching') })
    if (path === state.failure) return route.fulfill({ status: 503, json: { error: 'Fixture temporarily unavailable' } })
    if (path === state.heldPath) {
      state.heldStarted = true
      await new Promise((resolve) => { state.releaseHeld = resolve })
      state.heldPath = ''
    }
    let data
    const analysis = state.noTest ? null : { studyRecommendations: state.masterCoverage
      ? [{ degree: 'Master sciences politiques' }, { degree: 'Master informatique' }]
      : [{ degree: state.degree }] }
    if (path === '/users/profile') data = { profile: user }
    else if (path === '/users/me') data = { user }
    else if (path === '/users/profile/extra-info') data = { entries: state.noTest ? [] : [
      { question_id: 'orientation_formation_preferences', answer_text: JSON.stringify(state.formationPreferences || ['bts']) },
      { question_id: 'orientation_study_location', answer_text: 'near_home' },
      { question_id: 'orientation_department_name', answer_text: 'Paris' }
    ] }
    else if (path === '/analysis/my-results') {
      if (state.noTest) assert.equal(url.searchParams.get('optional'), 'true', 'No analysis is an expected state, not an API error')
      data = { results: analysis }
    }
    else if (path === '/formations/1' && state.directory) {
      const year = url.searchParams.get('rentree')
      data = { formation: {
        ...rows[0], annee: year || '2026', archive_year: year, session_years: ['2026', '2023'],
        nm: year ? ['Ancien BTS'] : rows[0].nm, canonical_slug: 'bts-1'
      } }
    }
    else if (path === '/formations/1') data = { formation: state.canonicalSlug ? { ...rows[0], canonical_slug: state.canonicalSlug } : rows[0] }
    else if (path === '/formations/2') data = { formation: rows[1] }
    else if (path === '/formations/99') data = { formation: { id: 99, canonical_id: '1', canonical_slug: state.canonicalSlug, nm: ['Ancienne session'] } }
    else if (path === '/formations' && state.directory && !url.searchParams.has('etab_nom')) {
      const offset = Number(url.searchParams.get('offset'))
      const items = url.searchParams.get('rentree') === '2023'
        ? [{ ...rows[0], nm: ['Ancien BTS'], annee: '2023', archive_year: '2023', canonical_slug: 'bts-1' }]
        : url.searchParams.get('q') ? [rows[1]] : discoveredRows
      data = { formations: items.slice(offset, offset + 24), total: items.length, offerCount: 35, availableYears: ['2026', '2023'] }
    }
    else if (path === '/formations') data = { formations: [] }
    else if (path === '/ecoles/partenaires') data = { formations: state.longTitle
      ? partners.map((p, index) => index ? p : { ...p, formation_name: `${p.formation_name} ${'parcours cybersécurité et administration des infrastructures '.repeat(8)}` })
      : partners }
    else if (path === '/ecoles/matched') data = { matched: state.noTest ? [] : rankPartnerFormations(partners.filter((p) => p.show_in_results && p.city === 'Paris'), { analysis, profile: { formation_preferences: ['bts'] } }) }
    else if (path.endsWith('/request-info')) {
      if (request.method() === 'GET') return route.fulfill({ json: { schoolRecipient: path.startsWith('/ecoles/') ? { id: '12', name: 'École 00' } : null } })
      if (state.submitFailure) return route.fulfill({ status: 503, json: { message: 'Demande temporairement indisponible' } })
      const body = request.postDataJSON()
      assert.ok(!('sharingVersion' in body))
      state.mutations.push(body)
      data = { sharedWithSchool: body.shareWithSchool }
    } else if (path.startsWith('/ecoles/partenaires/')) {
      data = { formation: partners.find((p) => p.id === path.split('/').at(-1)) }
    } else if (path === '/catalog/formations/search') {
      if (state.masterCoverage) {
        return route.fulfill({ json: {
          items: [
            { id: 5604, nmc: 'ScPo', nm: ['Sciences Po - Instituts d’études politiques - Grade Master'], fl: ['Grade Master'], etab_nom: 'Établissement exemple', commune: 'Paris', departement: 'Paris' },
            { id: 3661, nmc: 'CMI-Info', nm: ['Cursus Master en Ingénierie - Informatique'], etab_nom: 'Université exemple', commune: 'Paris', departement: 'Paris' }
          ],
          has_more: false
        } })
      }
      if (url.searchParams.get('q') === 'retard') {
        state.delayedStarted = true
        await new Promise((resolve) => { state.releaseDelayed = resolve })
      }
      if (state.discovery && !state.noTest) {
        const q = url.searchParams.get('q')
        const pageNumber = Number(url.searchParams.get('page'))
        const offset = (pageNumber - 2) * 24
        data = q === 'services informatiques organisations'
          ? pageNumber === 1
            ? { items: [rows[1]], has_more: true }
            : { items: discoveredRows.slice(offset, offset + 24), has_more: offset + 24 < discoveredRows.length }
          : { items: [rows[1]], has_more: false }
      } else data = {
        items: url.searchParams.get('q') === 'retard' ? [{ ...rows[0], id: 999, nm: ['Résultat obsolète'] }]
          : url.searchParams.get('page') === '2' ? [{ ...rows[0], id: 3, etab_nom: 'Autre lycée' }] : rows,
        has_more: url.searchParams.get('q') === 'informatique' && url.searchParams.get('page') === '1'
      }
    } else {
      errors.push(`Unexpected request: ${path}`)
      return route.fulfill({ status: 404, json: { error: 'Unexpected fixture request' } })
    }
    return route.fulfill({ json: data })
  })
  return { context, page, state, errors }
}

async function ready(page) {
  await expect(page.getByRole('heading', { name: 'Les formations à explorer' })).toBeVisible()
  await expect(page.getByRole('status')).toHaveCount(0)
}

async function noOverflow(page) {
  await assertSharedUX(page)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'No horizontal overflow')
}

async function showAllLoaded(page) {
  const more = page.getByRole('button', { name: /Afficher plus de formations/ })
  while (await more.count()) await more.click()
}

try {
  {
    const { context, page, errors } = await prepare({ width: 390, height: 844 }, { directory: true })
    try {
      await page.goto(`${base}/formations`)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('36 fiches de formation en France.')
      await expect(page.getByText(/35 formations distinctes/)).toBeVisible()
      const next = page.getByRole('link', { name: 'Page 2', exact: true })
      await expect(next).toHaveAttribute('href', '/formations?page=2')
      await next.click()
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://zelia.io/formations?page=2')
      await expect(page.locator('.fp-result-card')).toHaveCount(12)
      await expect(page.locator('.fp-result-card').first()).toContainText('Lycée national 25')
      await noOverflow(page)
      await page.getByLabel('Rechercher une formation').fill('Tourisme')
      await expect(page.locator('.fp-result-card')).toHaveCount(1)
      await expect(page.locator('.fp-result-card')).toContainText('BTS Tourisme')
      await expect(page.getByRole('navigation', { name: 'Pages de formations' })).toHaveCount(0)
      await page.getByLabel('Rechercher une formation').clear()
      await page.getByRole('combobox', { name: 'Rentrée' }).selectOption('2023')
      const card = page.locator('.fp-result-card')
      await expect(card).toHaveAttribute('href', '/formations/bts-1?rentree=2023')
      await expect(card).toContainText('Rentrée 2023')
      await card.click()
      await expect(page.locator('h1')).toHaveText('Ancien BTS — rentrée 2023')
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://zelia.io/formations/bts-1?rentree=2023')
      await expect(page.locator('#demande-informations')).toHaveCount(0)
      await noOverflow(page)
      const years = page.getByRole('navigation', { name: 'Rentrées Parcoursup' })
      await years.getByRole('link', { name: '2026' }).click()
      await expect(page.locator('h1')).toHaveText(rows[0].nm[0])
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://zelia.io/formations/bts-1')
      await years.getByRole('link', { name: '2023' }).click()
      await expect(page.locator('h1')).toHaveText('Ancien BTS — rentrée 2023')
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  {
    const historicalSlug = 'ancienne-formation-informatique-1'
    const { context, page, errors } = await prepare({ width: 390, height: 844 }, { canonicalSlug: historicalSlug })
    try {
      for (const slug of [historicalSlug, 'nouveau-libelle-enrichi-1']) {
        await page.goto(`${base}/formations/${slug}`)
        await expect(page.getByRole('heading', { name: rows[0].nm[0], exact: true, level: 1 })).toBeVisible()
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://zelia.io/formations/${historicalSlug}`)
        await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', `https://zelia.io/formations/${historicalSlug}`)
        const graph = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph']
        assert.equal(graph.find((item) => item['@type'] === 'Course').url, `https://zelia.io/formations/${historicalSlug}`)
      }
      await page.goto(`${base}/formations/ancienne-session-99?source=catalogue#demande-informations`)
      await expect(page).toHaveURL(`${base}/formations/${historicalSlug}?source=catalogue#demande-informations`)
      await expect(page.getByRole('heading', { name: rows[0].nm[0], exact: true, level: 1 })).toBeVisible()
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  for (const heldPath of ['/catalog/formations/search', '/ecoles/partenaires', '/ecoles/matched']) {
    const { context, page, state, errors } = await prepare({ width: 390, height: 844 }, { discovery: true, heldPath })
    try {
      await page.goto(`${base}/app/formations`)
      await expect.poll(() => state.heldStarted).toBe(true)
      await expect.poll(() => state.requests.filter((r) => r.path === '/ecoles/matched').length).toBeGreaterThan(0)
      await page.waitForTimeout(500)
      await expect(page.getByRole('status')).toBeVisible()
      await expect(page.locator('.fe-card')).toHaveCount(0, 'Neither source appears alone while the first batch is pending')
      state.releaseHeld()
      await ready(page)
      await expect(page.locator('.fe-card[data-source=national]')).toHaveCount(18)
      await expect(page.locator('.fe-card[data-source=partner]')).toHaveCount(6)
      const initialRequests = state.requests.filter((r) => r.path === '/catalog/formations/search').length
      assert.equal(initialRequests, 3)
      await page.waitForTimeout(500)
      assert.equal(state.requests.filter((r) => r.path === '/catalog/formations/search').length, initialRequests, 'No automatic background scan')
      state.heldPath = '/catalog/formations/search'
      state.heldStarted = false
      await page.getByRole('button', { name: 'Chercher d’autres formations nationales' }).click()
      await expect.poll(() => state.heldStarted).toBe(true)
      await expect(page.locator('.fe-card[data-source=national]').first()).toBeVisible()
      await expect(page.locator('.fe-card[data-source=partner]').first()).toBeVisible()
      state.releaseHeld()
      await ready(page)
      await showAllLoaded(page)
      await expect(page.locator('.fe-card[data-source=national]')).toHaveCount(discoveredRows.length)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  for (const [name, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['mobile', { width: 390, height: 844 }],
    ['small', { width: 320, height: 740 }]
  ]) {
    const { context, page, state, errors } = await prepare(viewport, { discovery: true })
    try {
      await page.goto(`${base}/formations/1`)
      await expect(page.getByRole('link', { name: 'Voir la fiche Parcoursup' })).toHaveAttribute('href',
        'https://example.com/fiche?utm_source=zelia&utm_campaign=rentree&utm_medium=referral#inscription')
      const outbound = page.locator('a[target="_blank"]')
      await expect(outbound).toHaveCount(9)
      for (const href of await outbound.evaluateAll((links) => links.map((link) => link.href))) {
        const url = new URL(href)
        assert.deepEqual(url.searchParams.getAll('utm_source'), ['zelia'])
        assert.equal(url.searchParams.get('utm_medium'), 'referral')
      }
      await expect(page.locator('a[href="mailto:contact@example.com"]')).toHaveCount(1)
      await expect(page.locator('a[href="tel:0123456789"]')).toHaveCount(1)
      await page.goto(`${base}/app/formations?tab=formations`)
      await ready(page)
      await expect(page.getByRole('tablist')).toHaveCount(0)
      await expect(page.locator('.fe-grid')).toHaveCount(1)
      await expect(page.getByText('Retrouve les formations qui te correspondent', { exact: false })).toHaveCount(0)
      await expect(page.locator('.fe-intro > p')).toHaveCount(0)
      await expect(page.locator('.fe-intro details')).not.toHaveAttribute('open')
      await expect(page.locator('.fe-card[data-source=national]')).toHaveCount(18)
      await expect(page.locator('.fe-card[data-source=partner]')).toHaveCount(6)
      await expect(page.locator('.fe-card[data-source=national] .fe-score').first()).toHaveText('92 % de correspondance')
      assert.deepEqual(await page.locator('.fe-card').evaluateAll((cards) => cards.slice(0, 4).map((card) => card.dataset.source)), ['national', 'national', 'national', 'partner'])
      await expect(page.getByLabel('Ville', { exact: true })).toHaveValue('')
      await expect(page.locator('#formation-partner-00 .fe-score')).toHaveText('92 % de correspondance')
      assert.equal(state.mutations.length, 0)
      assert.ok(state.requests.some((r) => r.path === '/catalog/formations/search' && r.department === '75'))
      assert.ok(state.requests.some((r) => r.q === 'services informatiques organisations' && r.page === '2'), 'Recover national formations after the exact title and first SQL page give no thematic matches')
      await noOverflow(page)
      await page.screenshot({ path: join(output, `${name}.png`), fullPage: true })
      await page.getByRole('button', { name: 'Chercher d’autres formations nationales' }).click()
      await ready(page)
      await showAllLoaded(page)
      await expect(page.locator('.fe-card[data-source=national]')).toHaveCount(discoveredRows.length)
      await expect(page.locator('.fe-card[data-source=partner]')).toHaveCount(partners.length)
      await expect(page.locator('#formation-tourism .fe-explore')).toHaveText('À explorer')
      await expect(page.locator('#formation-hidden .fe-explore')).toHaveText('À explorer')
      await expect(page.locator('#formation-second-campus')).toBeVisible()
      await expect(page.locator('#formation-partner-02')).not.toHaveClass(/fe-card-highlight/)
      await expect(page.locator('#formation-partner-03 a[href^="javascript:"]')).toHaveCount(0)
      await expect(page.locator('.fe-best-match')).toHaveCount(1)
      await expect(page.locator('#formation-partner-02 .fe-partner-label')).toHaveText('Notre recommandation')
      assert.equal(await page.locator('#formation-partner-02').evaluate((el) => getComputedStyle(el).backgroundColor), await page.locator('#formation-partner-00').evaluate((el) => getComputedStyle(el).backgroundColor), 'Every partner keeps the partner colour')
      assert.notEqual(await page.locator('#formation-partner-00').evaluate((el) => getComputedStyle(el).backgroundColor), await page.locator('.fe-card[data-source=national]').first().evaluate((el) => getComputedStyle(el).backgroundColor))
      await noOverflow(page)
      await page.locator('main').evaluate((element) => { element.scrollTop = 0 })
      await page.getByLabel('Ville', { exact: true }).selectOption('Lyon')
      await expect(page.locator('.fe-card')).toHaveCount(16)
      await page.getByRole('button', { name: 'Réinitialiser les filtres' }).click()
      await ready(page)
      const partner = page.locator('#formation-partner-00')
      await expect(partner.getByRole('link', { name: 'Site de l’établissement' })).toHaveAttribute('href', 'https://example.com/school?utm_source=zelia&utm_medium=referral')
      await expect(page.locator('.fe-card[data-source=national]').first().getByRole('link', { name: 'Site de l’établissement' })).toHaveAttribute('href', 'https://example.com/national?utm_source=zelia&utm_medium=referral')
      await expect(partner.getByRole('link', { name: 'Explorer la formation' })).toHaveAttribute('href', '/app/ecoles-partenaires/partner-00')
      await expect(page.locator('.fe-card[data-source=national]').first().getByRole('link', { name: 'Explorer la formation' })).toHaveAttribute('href', /\/formations\/.*-10$/)
      await partner.getByRole('link', { name: 'Explorer la formation' }).click()
      await expect(page.getByRole('heading', { name: partners[0].formation_name })).toBeVisible({ timeout: 15000 })
      await expect(page.getByRole('link', { name: 'Explorer le site de l’établissement' })).toHaveAttribute('href', 'https://example.com/school?utm_source=zelia&utm_medium=referral')
      await expect(page.getByText('92 % de correspondance', { exact: true })).toBeVisible()
      assert.equal(state.mutations.length, 0, 'Exploration never sends data')
      await page.getByRole('button', { name: 'Retour', exact: true }).click()
      await ready(page)
      const ask = partner.getByRole('link', { name: 'Demander des informations' })
      await ask.focus()
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Demander des informations')
      await ask.press('Enter')
      await expect(page.getByLabel('Adresse e-mail')).toBeVisible()
      assert.deepEqual(state.mutations, [], 'Opening the form does not send data')
      state.degree = 'BTS Tourisme'
      await page.goto(`${base}/app/formations`)
      await ready(page)
      await expect(page.locator('#formation-tourism .fe-score')).toHaveText('92 % de correspondance')
      await expect(page.locator('#formation-partner-00 .fe-score')).toHaveCount(0)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  for (const failure of ['/ecoles/partenaires', '/ecoles/matched', '/analysis/my-results', '/catalog/formations/search']) {
    const { context, page, state, errors } = await prepare({ width: 390, height: 844 }, { failure })
    try {
      await page.goto(`${base}/app/ecoles-partenaires`)
      await ready(page)
      await expect(page.getByRole('alert')).toHaveCount(1)
      assert.ok(await page.locator('.fe-card').count() > 0, 'Other sources remain available')
      state.failure = ''
      await page.getByRole('alert').getByRole('button', { name: /Réessayer/ }).click()
      await ready(page)
      await expect(page.getByRole('alert')).toHaveCount(0)
      await expect(page.locator('#formation-partner-00 .fe-score')).toHaveText('92 % de correspondance')
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  {
    const { context, page, state, errors } = await prepare({ width: 320, height: 740 }, { longTitle: true, submitFailure: true })
    try {
      await page.goto(`${base}/app/formations`)
      await ready(page)
      await expect(page.locator('#formation-partner-00 h2')).toContainText('parcours cybersécurité')
      await noOverflow(page)
      await page.getByRole('checkbox', { name: 'Élargir la recherche nationale à toute la France' }).check()
      await expect.poll(() => state.requests.filter((r) => r.path === '/catalog/formations/search' && !r.department).length).toBeGreaterThan(0)
      await expect(page.getByText('Recherche élargie : vérifie la localisation avant de poursuivre.')).toBeVisible()
      const card = page.locator('#formation-partner-00')
      await card.getByRole('link', { name: 'Demander des informations' }).click()
      await expect(page).toHaveURL(/partner-00#demande-informations$/)
      const form = page.locator('#demande-informations')
      await form.getByLabel('Prénom', { exact: true }).fill('Camille')
      await form.getByLabel('Nom', { exact: true }).fill('Exemple')
      await form.getByLabel('Adresse e-mail').fill('camille@example.com')
      await form.getByLabel('Ta question').fill('Y a-t-il des portes ouvertes ?')
      await expect(form.getByRole('checkbox')).not.toBeChecked()
      await form.getByRole('checkbox').check()
      await form.getByRole('button', { name: 'Envoyer ma demande' }).click()
      await expect(page.getByRole('alert')).toContainText('Demande temporairement indisponible')
      await expect(form.getByRole('button', { name: 'Envoyer ma demande' })).toBeEnabled()
      assert.equal(state.mutations.length, 0)
      state.submitFailure = false
      await form.getByRole('button', { name: 'Envoyer ma demande' }).click()
      await expect(form.getByRole('status')).toContainText('à Zélia et à École 00')
      assert.equal(state.mutations[0].schoolRecipientId, '12')
      await noOverflow(page)
      state.failure = '/ecoles/matched'
      await page.goto(`${base}/app/ecoles-partenaires/partner-00`)
      await expect(page.getByRole('alert')).toContainText('Impossible de charger ton pourcentage')
      state.failure = ''
      await page.getByRole('button', { name: 'Réessayer', exact: true }).click()
      await expect(page.getByText('92 % de correspondance', { exact: true })).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  {
    const { context, page, state } = await prepare({ width: 390, height: 844 })
    await context.addInitScript(() => localStorage.removeItem('token'))
    try {
      await page.goto(`${base}/formations/2`)
      await page.getByRole('link', { name: 'Demande d’informations' }).click()
      const form = page.locator('#demande-informations')
      await form.getByLabel('Prénom', { exact: true }).fill('Alex')
      await form.getByLabel('Nom', { exact: true }).fill('Exemple')
      await form.getByLabel('Adresse e-mail').fill('alex@example.com')
      await form.getByRole('button', { name: 'Envoyer ma demande' }).click()
      await expect(form.getByRole('status')).toHaveText('C’est envoyé à Zélia !')
      assert.equal(state.mutations[0].shareWithSchool, false)
      assert.ok(!('schoolRecipientId' in state.mutations[0]))
    } finally { await context.close() }
  }
  {
    const { context, page, state, errors } = await prepare({ width: 390, height: 844 }, { noTest: true })
    try {
      await page.goto(`${base}/app/formations#formation-second-campus`)
      await ready(page)
      await expect(page.getByRole('link', { name: 'Faire mon test' })).toBeVisible()
      await expect(page.locator('.fe-score')).toHaveCount(0)
      await expect(page.locator('#formation-second-campus')).toBeVisible()
      assert.ok(await page.locator('.fe-card[data-source=national]').count() > 0, 'Without a test, national formations are accessible alongside partners')
      await showAllLoaded(page)
      await expect(page.locator('.fe-card[data-source=partner]')).toHaveCount(partners.length)
      await page.getByRole('searchbox').fill('informatique')
      await expect(page.locator('.fe-card[data-source=national]')).toHaveCount(2)
      await page.getByRole('button', { name: 'Chercher d’autres formations nationales' }).click()
      await expect(page.locator('.fe-card[data-source=national]')).toHaveCount(3)
      assert.ok(state.requests.some((r) => r.page === '2'))
      await page.getByRole('searchbox').fill('retard')
      await expect.poll(() => state.delayedStarted).toBe(true)
      await page.getByRole('searchbox').fill('tourisme')
      await expect.poll(() => state.requests.filter((r) => r.q === 'tourisme').length).toBeGreaterThan(0)
      state.releaseDelayed()
      await ready(page)
      await expect(page.getByText('Résultat obsolète')).toHaveCount(0)
      await page.goto(`${base}/app/formations#formation-%ZZ`)
      await ready(page)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  for (const formationPreferences of [['doctorat'], ['master', 'doctorat']]) {
    const { context, page, state, errors } = await prepare({ width: 390, height: 844 }, { formationPreferences })
    try {
      await page.goto(`${base}/app/formations`)
      await ready(page)
      await expect(page.getByText('Aucun doctorat correspondant', { exact: false })).toBeVisible()
      await expect(page.locator('.fe-card[data-source=national]')).toHaveCount(0)
      const searches = state.requests.filter((request) => request.path === '/catalog/formations/search')
      assert.ok(searches.length > 0 && searches.length <= 3)
      assert.ok(searches.every((request) => request.department === '75' && request.matching === 'profile'))
      assert.ok(searches.every((request) => request.levels === (formationPreferences.length === 1 ? '8' : '5,8')))
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  {
    const { context, page, errors } = await prepare({ width: 390, height: 844 }, { formationPreferences: ['master'], masterCoverage: true })
    try {
      await page.goto(`${base}/app/formations`)
      await ready(page)
      const nationals = page.locator('.fe-card[data-source=national]')
      await expect(nationals).toHaveCount(2)
      await expect(nationals.filter({ hasText: 'Sciences Po' }).locator('.fe-meta')).toContainText('Grade master')
      const cmi = nationals.filter({ hasText: 'Cursus Master en Ingénierie - Informatique' })
      await expect(cmi).toBeVisible()
      await expect(cmi.locator('.fe-score')).toBeVisible()
      await expect(cmi.getByRole('link', { name: 'Explorer la formation' })).toHaveAttribute('href', /\/formations\/.*-3661$/)
      await expect(page.getByRole('region', { name: 'Parcours vers un master' })).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'Explorer le parcours' })).toHaveCount(0)
      await expect(page.getByLabel('Ville', { exact: true }).locator('option', { hasText: 'Paris' })).toHaveCount(1)
      await noOverflow(page)
      await page.screenshot({ path: join(output, 'masters-unified-results.png'), fullPage: true })
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  console.log(`Formations UI verified: unified grid including masters and CMI, all partners, levels, doctorate notice, exact location, scores, recalculation, links, consent, pagination, stale responses, partial failures and 320/390/1440px. Screenshots: ${output}`)
} finally {
  await browser.close()
}
