import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, devices, expect } from '@playwright/test'
import { getAnswerChoices } from '../src/lib/questionScale.js'
import { getOrientationMilestone } from '../src/lib/orientationMilestones.js'
import { questions } from './fixtures/orientation-bank-v7.mjs'
import { PERSONALITY_SECTION_TITLES } from '../src/lib/orientationPersonality.js'
import { getPersonaBySlug } from '../src/lib/personas.js'
import { nationalExplorerCards } from '../src/lib/formationExplorer.js'
import { nationalSearchNotice } from '../src/lib/nationalFormationMatching.js'

const base = process.env.ORIENTATION_TEST_URL || 'http://127.0.0.1:5187'
const advisorUrl = `${base}/orientation?etape=conseiller`
const output = join(tmpdir(), 'zelia-orientation-tests')
await mkdir(output, { recursive: true })
const firstStatement = questions[0].contenu
const longStatement = questions[1].contenu
const answerLabels = ['Carrément', 'Plutôt oui', 'Je ne sais pas', 'Plutôt pas', 'Pas du tout']
const savedAnswers = Object.fromEntries(questions.map((q) => [q.id, getAnswerChoices(q)[0].answer]))
const unknownAnswers = Object.fromEntries(questions.map((q) => [q.id, 'Je ne sais pas']))
const journeyAnalysis = { personalityAnalysis: 'Profil concret.', skillsAssessment: 'Précision.', jobRecommendations: [], studyRecommendations: [] }
const user = { id: 'orientation-fixture', first_name: 'Camille', department: '75' }
const avatarFixture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="22" fill="#fbe7ef"/>
  <circle cx="50" cy="39" r="26" fill="#a95f39"/>
  <path d="M23 100c2-20 13-30 27-30s25 10 27 30" fill="#c1ff72"/>
  <circle cx="50" cy="45" r="19" fill="#f1c8a4"/>
  <path d="M31 38c2-13 9-20 19-20s18 7 19 20c-10-2-17-7-21-12-3 6-9 10-17 12" fill="#a95f39"/>
  <circle cx="43" cy="45" r="2" fill="#29211b"/><circle cx="57" cy="45" r="2" fill="#29211b"/>
  <path d="M44 55q6 5 12 0" fill="none" stroke="#7d4938" stroke-width="2" stroke-linecap="round"/>
</svg>`
const jobs = ['Infirmier', 'Électricien', 'Cuisinier', 'Mécanicien', 'Journaliste', 'Comptable']
const longJobs = [
  { title: "UX/UI Designer (Designer d'Expérience Utilisateur et d'Interface Utilisateur)", skills: ['Créativité', 'Écoute', 'Ergonomie'] },
  { title: 'Chef de Projet Innovation', skills: [] },
  { title: 'Consultant en Stratégie Digitale', skills: ['Analyse', 'Stratégie'] },
  { title: 'Concepteur Rédacteur (Publicité / Contenu)', skills: ['Rédaction', 'Créativité'] },
  { title: 'Chargé de Marketing Digital', skills: ['Communication', 'Analyse'] },
  { title: 'Ingénieur R&D (Recherche et Développement)', skills: ['Recherche', 'Rigueur'] }
]
const formations = [
  ...Array.from({ length: 12 }, (_, index) => ({
    id: index + 1, nm: [`BTS Maintenance ${index + 1}`], nmc: `BTS-Maintenance-${index + 1}`,
    etab_nom: `Lycée Exemple ${index + 1}`, commune: 'Paris', departement: 'Paris', score: 0.9
  })),
  // Off-topic rows a broad catalog query can return: they must never be shown.
  { id: 101, nm: ['Bachelor in Management (BSc)'], etab_nom: 'ESCP', commune: 'Paris', departement: 'Paris', score: 24 },
  { id: 102, nm: ['Bachelor of Arts in Fashion Design'], etab_nom: 'IFM', commune: 'Paris', departement: 'Paris', score: 24 }
]
const offTopicTitles = ['Bachelor in Management', 'Fashion Design']
const partner = {
  id: 'partner-fixture', school_name: 'École Exemple', formation_name: 'BTS Électrotechnique',
  city: 'Paris', diploma_level: 'Bac+2', is_active: true, results_priority: 30, match_score: 60
}
const partners = [
  partner,
  { ...partner, id: 'partner-second', school_name: 'École Tourisme', formation_name: 'BTS Tourisme', results_priority: 20, match_score: 96 },
  { ...partner, id: 'partner-third', school_name: 'École Commerce', formation_name: 'BTS Commerce', results_priority: 10, match_score: 70, highlight_in_results: false },
  { ...partner, id: 'partner-fourth', school_name: 'École Gestion', formation_name: 'BTS Gestion', results_priority: 5, match_score: 100 },
  { ...partner, id: 'partner-hidden', show_in_results: false, results_priority: 100, match_score: 100 },
  { ...partner, id: 'partner-inactive', is_active: false, results_priority: 100, match_score: 100 },
  partner
]
const browser = await chromium.launch({ headless: true })

async function openJourneyPage(page, path) {
  const navigation = { waitUntil: 'domcontentloaded', timeout: 60000 }
  if (path) await page.goto(`${base}${path}`, navigation)
  else await page.reload(navigation)
  // The app shell can finish navigation before React loads the requested route.
  await page.locator('.orientation-flow, .register-page, .results-page').first().waitFor({ timeout: 60000 })
}

async function pauseGestureClock(page) {
  await page.clock.install({ time: new Date('2026-01-01T10:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T10:01:00Z'))
}

async function prepareJourney(viewport, { authenticated = false, answered = false, reducedMotion = 'no-preference', questionnaire = questions, progressAnswers = savedAnswers, mobile = false, stayInPreferences = false } = {}) {
  const context = await browser.newContext({ ...(mobile ? devices['Pixel 7'] : {}), viewport, reducedMotion })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  const state = { errors: [], registrations: [], profiles: [], sharing: [], submissions: [], failProfile: false, failSharing: false, invalidSharing: false, analysisRequests: [], analyses: 0, resultReads: 0 }
  let releaseAnalysis
  const analysisReady = new Promise((resolve) => { releaseAnalysis = resolve })
  page.on('pageerror', (error) => state.errors.push(error.message))
  await context.addInitScript(({ authenticated, answered, savedAnswers, stayInPreferences }) => {
    window.tailwind = { config: {} }
    if (authenticated) {
      localStorage.setItem('token', 'orientation-fixture-token')
      if (!stayInPreferences) localStorage.setItem('orientation_resume_after_auth', 'analysis')
    }
    if (authenticated || answered) {
      localStorage.setItem('answers_progress', JSON.stringify({
        version: 'orientation-flow-v7-20',
        answers: savedAnswers
      }))
    }
  }, { authenticated, answered, savedAnswers: progressAnswers, stayInPreferences })
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.includes('/auth/v1/')) {
      if (url.pathname.endsWith('/token')) {
        return route.fulfill({ json: {
          access_token: 'fixture-access-token', refresh_token: 'fixture-refresh-token',
          expires_in: 3600, token_type: 'bearer', user: { ...user, email: 'camille@example.com', aud: 'authenticated' }
        } })
      }
      return route.fulfill({ json: { user } })
    }
    if (url.pathname.includes('/api/')) {
      const path = url.pathname.replace(/^.*\/api/, '')
      let data = {}
      if (path === '/questionnaire/questions') {
        assert.equal(url.searchParams.get('type'), 'inscription_v7')
        data = questionnaire
      }
      else if (path === '/auth/register') {
        state.registrations.push(request.postDataJSON())
        data = { user }
      } else if (path === '/users/me') data = { user }
      else if (path === '/users/profile') {
        if (request.method() === 'PUT') {
          state.profiles.push(request.postDataJSON())
          if (state.failProfile) return route.fulfill({ status: 503, json: { error: 'Profil indisponible' } })
        }
        data = { profile: user }
      } else if (path === '/users/school-sharing') {
        state.sharing.push(request.postDataJSON())
        if (state.failSharing) return route.fulfill({ status: 503, json: { error: 'Partage indisponible' } })
        data = state.invalidSharing ? {} : { saved: true }
      } else if (path === '/questionnaire/submit') {
        state.submissions.push(request.postDataJSON())
        state.attempt = { id: request.postDataJSON().attemptId, status: 'submitted' }
        data = { success: true }
      } else if (path === '/analysis/generate-analysis') {
        state.analyses += 1
        state.analysisRequests.push(request.postDataJSON())
        state.attempt.status = 'generating'
        if (state.lostAck) {
          analysisReady.then(() => { state.attempt.status = 'saved' })
          return route.abort('connectionreset')
        }
        await analysisReady
        if (state.analysisFailure && (!state.failFirstAnalysisOnly || state.analyses === 1)) {
          const { status, ...error } = state.analysisFailure
          state.attempt = { id: state.attempt.id, status: 'failed', code: error.code }
          return route.fulfill({ status, json: error })
        }
        state.attempt.status = 'saved'
        data = { attempt: state.attempt, analysis: journeyAnalysis }
      } else if (path === '/analysis/my-results') {
        state.resultReads += 1
        const id = url.searchParams.get('attemptId')
        if (id && id !== state.attempt?.id) data = { attempt: { status: 'missing' }, results: null }
        else data = { attempt: state.attempt, results: state.attempt?.status === 'saved' ? { inscriptionResults: journeyAnalysis } : state.previousResult || null }
      }
      else if (path === '/ecoles/matched') data = { matched: [] }
      else if (path === '/catalog/formations/search') data = { items: [] }
      else if (path === '/orientation/callback') data = { booking: null, slots: [] }
      else if (path === '/users/profile/extra-info') data = { message: 'Saved' }
      else if (path === '/users/orientation-recommendations') data = { message: 'Saved' }
      else {
        state.errors.push(`Unexpected journey request: ${request.method()} ${path}`)
        return route.fulfill({ status: 404, json: { error: 'Unexpected fixture request' } })
      }
      return route.fulfill({ json: data })
    }
    if (url.origin === new URL(base).origin) return route.continue()
    return route.abort()
  })
  return { context, page, state, releaseAnalysis }
}

async function fillRegistration(page, { phone = '' } = {}) {
  await page.getByLabel('Prénom', { exact: true }).fill('Camille')
  await page.getByLabel('Nom', { exact: true }).fill('Martin')
  const department = page.getByLabel('Département', { exact: true })
  if (await department.count()) await department.selectOption('75')
  await page.getByLabel('Téléphone (facultatif)', { exact: true }).fill(phone)
  await page.getByLabel('Email', { exact: true }).fill('camille@example.com')
  await page.getByLabel('Mot de passe', { exact: true }).fill('fixture-password')
}

async function getStageLayout(page) {
  const stageCard = page.locator('.orientation-stage > .orientation-card')
  await expect(stageCard).toHaveCSS('transform', /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  const [header, card] = await Promise.all([
    page.locator('.orientation-topbar').boundingBox(),
    stageCard.boundingBox()
  ])
  assert.ok(header && card, 'The orientation header and card must be visible.')
  return { headerHeight: header.height, gap: card.y - header.y - header.height, x: card.x, width: card.width }
}

async function assertStageLayout(page, reference) {
  const layout = await getStageLayout(page)
  for (const key of Object.keys(reference)) {
    assert.ok(Math.abs(layout[key] - reference[key]) <= 1, `Orientation ${key} must stay stable: expected ${reference[key]}, received ${layout[key]}.`)
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Orientation step overflow.')
}

async function verifyScopedFollowup() {
  const { context, page, releaseAnalysis } = await prepareJourney({ width: 390, height: 844 }, { authenticated: true, stayInPreferences: true })
  const requests = []
  const ids = ['b5efc9cc-ae7f-4e7d-9d9b-8eec00000001', 'b5efc9cc-ae7f-4e7d-9d9b-8eec00000002']
  const primary = { ...partner, id: 'nice-partner', city: 'Nice', department: '06', portal_company_id: 12 }
  const secondary = { ...primary, id: 'cannes-partner', city: 'Cannes', formation_name: 'BTS Réseaux' }
  const selected = []
  const likes = []
  const displayed = []
  const preferences = []
  const bookings = []
  let failAvailability = false
  let booked
  let slotsPublished = false
  await context.route('**/api/users/profile/extra-info', async (route) => {
    const entries = route.request().postDataJSON()?.entries || []
    preferences.push(...entries)
    await route.fulfill({ json: { message: 'Saved' } })
  })
  await context.route('**/api/users/orientation-selection', async (route) => {
    const body = route.request().postDataJSON()
    if (route.request().method() === 'PUT') {
      assert.equal(body.partnerPhone, undefined)
      likes.push(body.candidates)
      return route.fulfill({ json: { message: 'Saved' } })
    }
    assert.equal(body.partnerPhone, undefined)
    selected.push(body.candidates)
    await route.fulfill({ json: { message: 'Saved' } })
  })
  await context.route('**/api/users/orientation-recommendations', (route) => {
    displayed.push(route.request().postDataJSON().candidates)
    return route.fulfill({ json: { message: 'Saved' } })
  })
  await context.route('**/api/ecoles/matched', (route) => route.fulfill({ json: { matched: [primary, secondary, primary] } }))
  await context.route('**/api/analysis/generate-analysis', (route) => route.fulfill({
    json: { attempt: { id: route.request().postDataJSON().attemptId, status: 'saved' }, analysis: { ...journeyAnalysis, studyRecommendations: [{ degree: 'BTS Maintenance' }] } }
  }))
  await context.route('**/api/catalog/formations/search**', (route) => {
    requests.push(Object.fromEntries(new URL(route.request().url()).searchParams))
    return route.fulfill({ json: { items: [
      { ...formations[0], commune: 'Cannes', departement: 'Alpes-Maritimes', match_score: 92 }, { ...formations[1], match_score: 78 }
    ], has_more: false } })
  })
  await context.route(/\/api\/orientation\/callback(?:\/[^/?]+\/calendar\.ics)?$/, (route) => {
    if (route.request().url().endsWith('.ics')) return route.fulfill({ contentType: 'text/calendar', body: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n' })
    const slots = [
      { id: ids[0], starts_at: '2099-06-10T08:30:00Z' },
      { id: ids[1], starts_at: '2099-06-11T08:30:00Z' }
    ]
    if (route.request().method() === 'GET') {
      return failAvailability
        ? route.fulfill({ status: 503, json: { message: 'Les rendez-vous sont momentanément indisponibles.' } })
        : route.fulfill({ json: { booking: booked || null, slots: !slotsPublished ? [] : bookings.length ? slots.slice(1) : slots, canReusePhone: false } })
    }
    bookings.push(route.request().postDataJSON())
    if (bookings.length === 1) return route.fulfill({ status: 409, json: { message: 'Ce créneau vient d’être pris.' } })
    booked = slots[1]
    return route.fulfill({ status: 201, json: { booking: booked } })
  })
  try {
    releaseAnalysis()
    await openJourneyPage(page, '/orientation')
    const search = page.getByLabel('Départements d’études', { exact: true })
    const card = page.locator('.choice-card')
    await card.waitFor()
    while (!await search.count()) {
      const title = (await card.locator('h1').textContent()).trim()
      const next = page.getByRole('button', { name: 'Continuer', exact: true })
      const hasContinue = await next.count()
      await card.getByRole('button').first().click()
      if (title === 'Où aimerais-tu étudier ?') {
        await expect(search).toBeVisible()
        continue
      }
      if (hasContinue) await next.click()
      await expect(page.getByRole('heading', { name: title, exact: true })).toHaveCount(0)
    }
    await search.fill('paris')
    const parisOption = page.getByRole('option', { name: /75.*Paris/i })
    await parisOption.click()
    await expect(parisOption).toHaveAttribute('aria-selected', 'true')
    await search.fill('nice')
    const niceOption = page.getByRole('option', { name: /06.*Alpes-Maritimes/i })
    await niceOption.click()
    await expect(niceOption).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('button', { name: 'Effacer la recherche', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Retirer 06 — Alpes-Maritimes', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retirer 75 — Paris', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Retirer 75 — Paris', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Retirer 75 — Paris', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Retirer 06 — Alpes-Maritimes', exact: true })).toBeVisible()
    await search.fill('75')
    await page.getByRole('option', { name: /75.*Paris/i }).click()
    await page.getByRole('button', { name: 'Effacer la recherche', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Retirer 06 — Alpes-Maritimes', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retirer 75 — Paris', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Continuer', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Quels univers t’attirent le plus ?' })).toBeVisible()
    await page.getByRole('button', { name: 'Revenir en arrière' }).click()
    await expect(page.getByRole('button', { name: 'Retirer 06 — Alpes-Maritimes', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Retirer 75 — Paris', exact: true })).toBeVisible()
    await expect(page.getByRole('option', { name: /06.*Alpes-Maritimes/i })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('option', { name: /75.*Paris/i })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('button', { name: 'Continuer', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Quels univers t’attirent le plus ?' })).toBeVisible()
    await page.getByRole('button', { name: 'Continuer', exact: true }).click()
    const partnerCards = page.locator('.formation-lead-card[data-source="partner"]')
    await expect(partnerCards).toHaveCount(1)
    assert.deepEqual(JSON.parse(preferences.find((entry) => entry.question_id === 'orientation_study_department').answer_text), ['06', '75'])
    assert.equal(preferences.find((entry) => entry.question_id === 'orientation_career_domains').answer_text, '[]', 'A new test without an attracting sector must clear earlier sector preferences')
    assert.deepEqual(requests, [{ matching: 'orientation', page: '1', page_size: '30' }], 'The server uses the saved departments, not URL preferences')
    await expect(page.locator('.formation-lead-card[data-source="national"]')).toHaveCount(2)
    await expect.poll(() => displayed.at(-1)?.length).toBe(3)
    assert.equal(displayed[0].find(({ rawId }) => rawId === primary.id).primaryPartnerOffer, true)
    assert.ok(displayed[0].every(({ rawId }) => rawId !== secondary.id))
    await partnerCards.locator('summary').click()
    await expect.poll(() => displayed.at(-1)?.length).toBe(4)
    assert.equal(displayed.at(-1).find(({ rawId }) => rawId === secondary.id).primaryPartnerOffer, false)
    assert.equal(likes.length, 0, 'Opening a grouped offer does not create an eligible partner lead or a vote')
    const nice = partnerCards.getByRole('button', { name: /Pouce haut : BTS Électrotechnique.*Nice/ })
    const cannes = partnerCards.getByRole('button', { name: /Pouce haut : BTS Réseaux.*Cannes/ })
    await expect(nice).toHaveAttribute('aria-pressed', 'false')
    await cannes.focus()
    await page.keyboard.press('Space')
    await expect(cannes).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => likes.length).toBe(1)
    assert.deepEqual(likes[0].filter((item) => item.requestMoreInformation).map((item) => item.rawId), [secondary.id])
    await partnerCards.getByRole('button', { name: /Pouce bas : BTS Électrotechnique.*Nice/ }).click()
    await expect(nice).toHaveCount(0)
    await expect(cannes).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => likes.length).toBe(2)
    assert.equal(likes[1].find(({ rawId }) => rawId === primary.id).recommendationDismissed, true)
    await expect.poll(() => displayed.at(-1)?.some(({ rawId }) => rawId === primary.id)).toBe(false)
    assert.equal(displayed.at(-1).find(({ rawId }) => rawId === secondary.id).primaryPartnerOffer, false)
    assert.equal(selected.length, 0)
    await page.getByRole('button', { name: 'Continuer', exact: true }).click()
    await expect.poll(() => selected.length).toBe(1)
    assert.equal(selected[0].find((entry) => entry.rawId === primary.id).requestMoreInformation, false)
    assert.equal(selected[0].find((entry) => entry.rawId === secondary.id).requestMoreInformation, true)

    const callback = page.getByRole('region', { name: 'Je t’accompagne pour en parler avec un conseiller ?' })
    await expect(page).toHaveURL(advisorUrl)
    await expect(callback.getByRole('heading', { level: 1 })).toBeFocused()
    await expect(page.locator('.orientation-results-content')).toBeHidden()
    await expect(page.locator('.orientation-results-actions')).toBeHidden()
    await expect(callback.getByRole('status')).toContainText('Aucun créneau')
    await expect(callback.getByRole('link', { name: 'Écrire à Zélia' })).toBeVisible()
    await expect(callback.getByRole('button', { name: 'Actualiser les créneaux' })).toBeEnabled()
    await expect(callback.getByRole('button', { name: 'Continuer sans rendez-vous' })).toBeEnabled()
    failAvailability = true
    await callback.getByRole('button', { name: 'Actualiser les créneaux' }).click()
    await expect(callback.getByRole('alert')).toContainText('Impossible de charger les créneaux')
    await expect(callback.getByText('Aucun créneau', { exact: false })).toHaveCount(0)
    failAvailability = false
    assert.equal(bookings.length, 0)
    slotsPublished = true
    await callback.getByRole('button', { name: 'Actualiser les créneaux' }).click()
    await callback.getByLabel('Jour', { exact: true }).selectOption({ index: 1 })
    await callback.getByLabel('Heure de Paris', { exact: true }).selectOption(ids[0])
    const callbackPhone = callback.getByLabel('Ton numéro pour l’appel avec Zélia')
    await expect(callbackPhone).toBeVisible()
    await callbackPhone.fill(' 06 12 34 56 78 ')
    await callback.getByRole('button', { name: 'Confirmer le rendez-vous' }).click()
    await expect(callback.getByRole('alert')).toContainText('vient d’être pris')
    await callback.getByLabel('Jour', { exact: true }).selectOption({ index: 1 })
    await callback.getByLabel('Heure de Paris', { exact: true }).selectOption(ids[1])
    await callback.getByRole('button', { name: 'Confirmer le rendez-vous' }).click()
    await expect(callback.getByRole('status')).toContainText('10:30')
    await expect(callback.getByRole('button', { name: "Découvrir l'app" })).toBeEnabled()
    assert.deepEqual(bookings, [
      { slotId: ids[0], phone: '06 12 34 56 78' },
      { slotId: ids[1], phone: '06 12 34 56 78' }
    ])
    const [file] = await Promise.all([page.waitForEvent('download'), callback.getByRole('button', { name: 'Ajouter à mon agenda' }).click()])
    assert.equal(file.suggestedFilename(), 'rendez-vous-zelia.ics')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  } finally { await context.close() }
}

if (process.argv.includes('--followup-only')) {
  try { await verifyScopedFollowup(); console.log('Department, grouped partner choices, optional booking and agenda verified.') }
  finally { await browser.close() }
  process.exit(0)
}

async function verifyAnalysisWait() {
  await verifyIncompleteAnalysisRecovery()
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const compact = reducedMotion === 'reduce'
    const { context, page, state, releaseAnalysis } = await prepareJourney({
      width: compact ? 320 : 390, height: compact ? 568 : 844
    }, { authenticated: true, reducedMotion })
    try {
      state.analysisFailure = {
        status: compact ? 502 : 503,
        code: compact ? 'ORIENTATION_ANALYSIS_UNAVAILABLE' : 'ORIENTATION_ANALYSIS_TIMEOUT',
        error: 'Technical details must not appear in the student interface.'
      }
      await page.addInitScript(() => {
        window.loadingTipsSeen = []
        new MutationObserver(() => {
          const text = document.querySelector('.loading-message')?.textContent
          if (text && window.loadingTipsSeen.at(-1) !== text) window.loadingTipsSeen.push(text)
        }).observe(document, { childList: true, subtree: true })
      })
      await page.goto(`${base}/orientation`, { waitUntil: 'domcontentloaded' })
      await expect.poll(() => state.analyses, { timeout: 30000 }).toBe(1)
      const loading = page.locator('.orientation-loading')
      const bar = loading.getByRole('progressbar')
      const mascot = loading.locator('.loading-mascot')
      const decorations = loading.locator('.loading-mascot, .loading-sticker, .loading-spark')
      const message = loading.locator('.loading-message')
      await expect(page.getByRole('heading', { name: 'Je prépare ton bilan' })).toBeVisible()
      await expect(bar).toBeVisible()
      await expect(bar).not.toHaveAttribute('aria-valuenow', /./)
      await expect(loading.getByRole('status')).toHaveText('Préparation de ton portrait et de tes pistes…')
      await expect(mascot).toHaveAttribute('src', '/assets/images/avatar-zelia.png')
      await expect.poll(() => mascot.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)
      await expect(loading.locator('.loading-spark').first()).toBeVisible()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await expect(loading.getByRole('button')).toHaveCount(0)
      if (reducedMotion === 'reduce') {
        await expect(bar.locator('span')).toHaveCSS('animation-name', 'none')
        assert.ok(await decorations.evaluateAll((parts) => parts.every((part) => part.getAnimations().length === 0)),
          'The mascot, stickers and sparks must all stay still in reduced motion.')
      } else {
        const sceneEndTimes = await decorations.evaluateAll((parts) => parts.map((part) =>
          part.getAnimations()[0]?.effect.getComputedTiming().endTime))
        assert.ok(sceneEndTimes.every((time) => time > 0 && time < 5000), 'The decorative scene must settle within five seconds.')
        const mascotLift = await mascot.evaluate((image) => Math.min(...image.getAnimations()[0].effect.getKeyframes()
          .map(({ transform }) => transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42)))
        assert.ok(mascotLift <= -8, 'The mascot should make a visible hop rather than just bobbing.')
        await expect(bar.locator('span')).toHaveCSS('animation-name', 'loadingSweep')
        await expect(message).toHaveText('Tu pourras garder les formations qui t’intéressent, sans t’engager.')
        assert.deepEqual(await page.evaluate(() => window.loadingTipsSeen), [
          'Pas besoin d’avoir tout décidé. Ton bilan te donne des pistes à essayer.',
          'Un même métier peut s’explorer par plusieurs chemins.',
          'Tu pourras garder les formations qui t’intéressent, sans t’engager.'
        ])
        await page.screenshot({ path: join(output, 'loading-mobile.png'), animations: 'disabled' })
      }
      releaseAnalysis()
      const error = page.getByRole('alert')
      const heading = error.getByRole('heading')
      await expect(heading).toHaveText(compact
        ? 'La préparation du bilan est momentanément indisponible.'
        : 'Ton bilan met plus de temps que prévu.')
      await expect(error).toContainText('Tes réponses sont déjà enregistrées.')
      await expect(heading).toBeFocused()
      await expect(loading).toHaveCount(0)
      await page.evaluate(() => document.fonts.ready)
      const retry = page.getByRole('button', { name: 'Réessayer', exact: true })
      const [titleBox, copyBox, retryBox] = await Promise.all([
        heading.boundingBox(), error.locator('.analysis-retry-note').boundingBox(), retry.boundingBox()
      ])
      assert.ok([titleBox, copyBox].every(({ x, width }) => Math.abs(x - retryBox.x) < 1 && Math.abs(width - retryBox.width) < 1),
        'The error title and explanation must use the same full width as the retry button.')
      await expect(retry).toBeInViewport({ ratio: 1 })
      await page.screenshot({ path: join(output, `analysis-error-${compact ? 320 : 390}.png`) })
      if (compact) {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await expect(page.getByRole('alert')).toContainText('Tes réponses sont déjà enregistrées.', { timeout: 30000 })
        assert.equal(state.analyses, 1, 'Reopening a failed passage must wait for an explicit retry.')
      }
      state.analysisFailure = null
      await retry.click()
      await expect.poll(() => state.analyses).toBe(2)
      assert.deepEqual(state.analysisRequests[0], state.analysisRequests[1], 'Retry reuses the saved orientation profile')
      assert.equal(state.submissions.length, 1, 'Retry must not resubmit the saved answers')
      assert.equal(state.profiles.length, 1, 'Retry must not rewrite the saved avatar')
      await expect(page.getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled()
      await expect(loading).toHaveCount(0)
      assert.equal(state.resultReads, compact ? 3 : 2, 'Read this passage after an ambiguous error, on reopening and before explicitly retrying.')
      assert.equal(state.sharing.length, 0, 'Existing users must not be asked for a new agreement.')
      assert.equal(state.registrations.length, 0)
      assert.deepEqual(state.errors, [])
      console.log(`loading-${reducedMotion}: mascot, indeterminate progress, reduced motion and safe retry verified.`)
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }
}

async function verifyIncompleteAnalysisRecovery() {
  for (const persistent of [false, true]) {
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 390, height: 844 }, { answered: true })
    try {
      state.analysisFailure = { status: 503, code: 'ORIENTATION_ANALYSIS_INCOMPLETE' }
      state.failFirstAnalysisOnly = !persistent
      await page.addInitScript(() => {
        window.analysisErrorShown = false
        new MutationObserver(() => {
          if (document.querySelector('.orientation-error-message')) window.analysisErrorShown = true
        }).observe(document, { childList: true, subtree: true })
      })
      await openJourneyPage(page, '/register?after=orientation-analysis')
      await fillRegistration(page)
      await page.getByRole('button', { name: 'Créer avec email', exact: true }).click()
      await expect.poll(() => state.analyses, { timeout: 30000 }).toBe(1)
      const profileWrites = state.profiles.length
      releaseAnalysis()

      const continueButton = page.getByRole('button', { name: 'Continuer', exact: true })
      if (persistent) {
        const error = page.getByRole('alert')
        await expect(error).toContainText('Ton bilan n’a pas pu être terminé.')
        await expect(error).toContainText('Tes réponses sont déjà enregistrées.')
      } else {
        await expect(continueButton).toBeEnabled()
        assert.equal(await page.evaluate(() => window.analysisErrorShown), false, 'A recovered analysis must never show an error.')
      }
      assert.equal(state.analyses, 2, 'An incomplete analysis gets exactly one automatic retry.')
      assert.deepEqual(state.analysisRequests[1], state.analysisRequests[0], 'The retry uses the same passage and profile.')
      if (persistent) {
        await openJourneyPage(page)
        const retryButton = page.getByRole('button', { name: 'Réessayer', exact: true })
        await expect(retryButton).toBeEnabled()
        assert.equal(state.analyses, 2, 'Reloading a failed passage must not start another generation.')
        state.analysisFailure = null
        await retryButton.click()
        await expect(continueButton).toBeEnabled()
        assert.equal(state.analyses, 3)
      }
      assert.equal(state.registrations.length, 1)
      assert.equal(state.submissions.length, 1)
      assert.equal(state.profiles.length, profileWrites)
      assert.deepEqual(state.errors, [])
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }
  console.log('Incomplete analysis after registration: automatic recovery without an alert, bounded retry and safe reload verified.')
}

async function verifyAttemptLifecycle() {
  const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 390, height: 844 }, { authenticated: true })
  try {
    state.lostAck = true
    await context.addInitScript(() => {
      window.badTransitions = []
      new MutationObserver((mutations) => {
        for (const mutation of mutations) for (const node of mutation.addedNodes) {
          if (node.nodeType === 1 && !node.matches('style, script, link') && (node.matches('.orientation-error-message') || node.querySelector('.orientation-error-message') ||
            node.textContent.includes('Ancien bilan témoin'))) window.badTransitions.push(node.textContent)
        }
      }).observe(document, { childList: true, subtree: true })
    })
    const navigation = { waitUntil: 'domcontentloaded', timeout: 60000 }
    const results = await context.newPage()
    await results.goto(`${base}/app/results`, navigation)
    await expect(results.getByText('Aucun résultat disponible')).toBeVisible({ timeout: 45000 })
    assert.equal(state.analyses, 0, 'An empty Results page must never start a generation')
    const readsBefore = state.resultReads
    state.previousResult = { inscriptionResults: { ...journeyAnalysis, personalityAnalysis: 'Ancien bilan témoin' } }
    await page.goto(`${base}/orientation`, navigation)
    await expect.poll(() => state.resultReads, { timeout: 30000 }).toBeGreaterThan(readsBefore)
    const reopened = await context.newPage()
    await Promise.all([reopened.goto(`${base}/orientation`, navigation), results.reload(navigation)])
    await expect(reopened.getByRole('heading', { name: 'Je prépare ton bilan' })).toBeVisible({ timeout: 30000 })
    await expect(results.getByText('Recherche de ton bilan enregistré…')).toBeVisible({ timeout: 30000 })
    releaseAnalysis()
    for (const tab of [page, reopened]) await expect(tab.getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled()
    await expect(results.getByRole('region', { name: 'Ton analyse de personnalité' }).getByText('Profil concret.', { exact: true })).toBeVisible()
    for (const tab of [page, reopened, results]) assert.deepEqual(await tab.evaluate(() => window.badTransitions), [])
    await page.evaluate(() => {
      const attempt = JSON.parse(localStorage.getItem('orientation_attempt'))
      localStorage.setItem('orientation_attempt', JSON.stringify({ ...attempt, hasSelection: true }))
    })
    let restored = false
    await context.route('**/api/users/profile/extra-info', (route) => route.request().method() === 'GET'
      ? route.fulfill({ json: { entries: [{ question_id: 'orientation_final_selection', answer_text: restored ? '[]' : 'invalid' }] } })
      : route.fallback())
    await page.reload(navigation)
    await expect(page.getByRole('alert')).toContainText('Ton bilan est enregistré, mais tes choix de formations n’ont pas pu être relus.', { timeout: 30000 })
    restored = true
    await page.getByRole('button', { name: 'Réessayer', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled()
    assert.equal(state.analyses, 1)
    assert.equal(state.submissions.length, 1)
    assert.deepEqual(state.errors, [])
    console.log('Late stored result: lost acknowledgement, concurrent reopening and read-only Results without false alerts.')
  } finally { releaseAnalysis(); await context.close() }
}

if (process.argv.includes('--lifecycle-only')) {
  try { await verifyAttemptLifecycle() }
  finally { await browser.close() }
  process.exit(0)
}

if (process.argv.includes('--loading-only')) {
  try { await verifyAnalysisWait() }
  finally { await browser.close() }
  process.exit(0)
}

async function verifyMilestones() {
  // Unit-check distinct personalized profiles across milestones 5, 10 and 15.
  {
    const scienceSolo = {
      ...unknownAnswers, 800: 'Pas du tout', 801: 'Pas du tout', 802: 'Carrément', 803: 'Pas du tout',
      805: 'Pas du tout', 807: 'Plutôt oui', 809: 'Plutôt oui', 812: 'Plutôt pas'
    }
    const m5 = getOrientationMilestone(questions, scienceSolo, 5)
    const m10 = getOrientationMilestone(questions, scienceSolo, 10)
    const m15 = getOrientationMilestone(questions, scienceSolo, 15)
    assert.match(m5.text, /comprendre la théorie.*travailler dans l’informatique/i)
    assert.match(m10.text, /nature.*chiffres|chiffres.*nature/i)
    assert.match(m15.text, /comprendre la théorie.*travailler dans l’informatique/i)
    const digital = { ...scienceSolo, 803: 'Plutôt pas', 809: 'Je ne sais pas' }
    const digitalText = getOrientationMilestone(questions, digital, 15).text
    assert.match(digitalText, /travailler dans l’informatique/i)
    assert.doesNotMatch(digitalText, /nature|fabriquer|construire/i)
    assert.equal(getOrientationMilestone(questions, { ...unknownAnswers, 805: undefined }, 10), null)
    assert.equal(getOrientationMilestone(questions, scienceSolo, 4), null)
    assert.equal(getOrientationMilestone(questions, scienceSolo, 20), null)
  }

  for (const reducedMotion of ['no-preference', 'reduce']) {
    const neutral = reducedMotion === 'reduce'
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 320, height: 568 }, { reducedMotion, mobile: true })
    try {
      await page.goto(`${base}/orientation`, { waitUntil: 'load', timeout: 60000 })
      await page.getByRole('button', { name: "C'est parti !", exact: true }).tap({ timeout: 60000 })
      const step = page.locator('.flow-step-label')
      const status = page.locator('.question-stage [role=status]')
      await expect(status).toHaveAttribute('aria-live', 'polite')
      await expect(status).toHaveAttribute('aria-atomic', 'true')
      await page.evaluate(() => document.fonts.ready)
      const network = []
      const record = (request) => network.push(request.url())
      async function offline(enabled) {
        await context.setOffline(enabled)
        if (enabled) page.on('request', record)
        else page.off('request', record)
      }
      await offline(true)
      await page.clock.install()
      for (let n = 1; n <= 20; n++) {
        await expect(step).toHaveText(`Question ${n} / 20`)
        await expect(page.locator('.scale-choice')).toHaveText(answerLabels)
        await page.clock.runFor(160) // Ordinary repeat-tap guard; independent of the milestone animation.
        await page.keyboard.press(neutral ? '3' : n === 2 ? '4' : '1')
        if (n === 20) break
        await expect(step).toHaveText(`Question ${n + 1} / 20`)
        const nextHeading = page.getByRole('heading', { level: 1, name: questions[n].contenu, exact: true })
        await expect(nextHeading).toBeFocused()
        if (![5, 10, 15].includes(n)) {
          await expect(status).toBeEmpty()
          continue
        }
        await expect(status).toContainText(`${n} / 20`)
        await expect(status).toContainText(neutral
          ? { 5: 'cinq premières réponses', 10: 'Il reste dix questions', 15: 'explorer différents univers' }[n]
          : {
            5: 'travailler en équipe et fabriquer',
            10: 'travailler au contact de la nature et manipuler des chiffres',
            15: 'travailler dans un bureau et organiser des événements'
          }[n])
        const avatar = status.locator('img.milestone-zelia-avatar')
        await expect(avatar).toBeVisible()
        await expect(avatar).toHaveAttribute('alt', '')
        await expect.poll(() => avatar.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)
        const rig = status.locator('.milestone-zelia-rig')
        await expect(rig).toHaveCSS('transform-style', 'preserve-3d')
        assert.ok(await status.locator('svg').evaluateAll((svgs) => svgs.length > 0 && svgs.every((svg) => svg.getAttribute('aria-hidden') === 'true')))
        await expect(status).toBeInViewport({ ratio: 1 })
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Milestone overflow at 320px.')
        const card = status.locator('.question-milestone')
        if (neutral) {
          await expect(card).toHaveCSS('animation-name', 'none')
          await expect(rig).toHaveCSS('animation-name', 'none')
        } else {
          await expect(card).not.toHaveCSS('animation-name', 'none')
          await expect(rig).toHaveCSS('animation-name', /milestoneZelia3dEnter/)
          if (n === 5) await page.screenshot({ path: join(output, 'milestone-5-320.png') })
          await card.evaluate((el) => el.getAnimations({ subtree: true }).forEach((animation) => { animation.pause(); animation.currentTime = 0 }))
        }
        if (n === 10 && !neutral) {
          await page.getByRole('button', { name: 'Revenir en arrière' }).tap()
          await expect(step).toHaveText('Question 10 / 20')
          await expect(status).toBeEmpty()
          await page.keyboard.press(neutral ? '3' : '2')
          await expect(step).toHaveText('Question 11 / 20')
          await expect(status).toBeEmpty()
          await offline(false)
          await page.reload({ waitUntil: 'load', timeout: 60000 })
          await expect(step).toHaveText('Question 11 / 20', { timeout: 60000 })
          await expect(status).toBeEmpty()
          await offline(true)
        }
      }
      await expect(page.locator('.question-milestone')).toHaveCount(0)
      await expect(page.locator('.choice-card')).toBeVisible()
      assert.deepEqual(network, [], 'Questions and encouragements must not issue any requests between answers.')
      assert.deepEqual(state.errors, [])
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }
  console.log('v7 milestones: selected comparison sides, explicit interests and no opinion at 5/10/15, offline, mobile, focus, reduced motion, back and reload verified.')
}

if (process.argv.includes('--milestones-only')) {
  try { await verifyMilestones() }
  finally { await browser.close() }
  process.exit(0)
}

async function verifyQuestionnaire() {
  await verifyMilestones()
  await verifyScopedFollowup()
  for (const afterAuth of [false, true]) {
    const progressAnswers = afterAuth ? unknownAnswers : { ...unknownAnswers, 800: 'Carrément', 801: 'Pas du tout', 809: 'Plutôt pas' }
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 320, height: 568 }, {
      authenticated: true, progressAnswers, stayInPreferences: !afterAuth
    })
    try {
      await openJourneyPage(page, '/orientation')
      const next = page.getByRole('button', { name: 'Continuer', exact: true })
      if (!afterAuth) {
        for (let step = 1; step <= 5; step++) {
          await expect(page.locator('.flow-step-label')).toHaveText(`Préférences ${step} / 6`)
          if ([1, 3].includes(step)) await page.locator('.choice-chip').first().click()
          else await next.click()
        }
      }
      await expect(page.locator('.flow-step-label')).toHaveText('Préférences 6 / 6')
      await expect(page.locator('.choice-selection-hint')).toContainText('au moins un univers')
      await expect(next).toBeDisabled()
      const domain = page.getByRole('button', { name: 'Comprendre et innover' })
      await domain.click()
      await expect(next).toBeEnabled()
      await domain.click()
      await expect(next).toBeDisabled()
      assert.equal(state.analyses, 0)
      await domain.click()
      await next.click()
      await expect.poll(() => state.analyses).toBe(1)
      assert.deepEqual(state.analysisRequests[0].orientationProfile.searchProfile.careerDomains, ['Comprendre et innover'])
      assert.deepEqual(state.submissions[0].answers.map(({ answer }) => answer), Object.values(progressAnswers))
      assert.deepEqual(state.errors, [])
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }
  for (const draft of [['doctorat', 'voie_pro', 'master'], ['doctorat', 'voie_pro']]) {
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 390, height: 844 }, { answered: true })
    try {
      await context.addInitScript(({ draft }) => {
        localStorage.setItem('orientation_micro_profile', JSON.stringify({ formation_preferences: draft }))
      }, { draft })
      await openJourneyPage(page, '/orientation')
      await expect(page.getByRole('heading', { name: "Tu es aujourd'hui en..." })).toBeVisible()
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('orientation_micro_profile')).formation_preferences), draft)
      for (let step = 0; step < 3; step += 1) {
        const previousTitle = await page.locator('.choice-card h1').textContent()
        const next = page.getByRole('button', { name: 'Continuer', exact: true })
        const hasContinue = await next.count()
        await page.locator('.choice-card button').first().click()
        if (hasContinue) await next.click()
        await expect(page.getByRole('heading', { name: previousTitle, exact: true })).toHaveCount(0)
      }
      await expect(page.getByRole('heading', { name: 'Quelles formations veux-tu voir en priorité ?' })).toBeVisible()
      await expect(page.locator('.flow-step-label')).toHaveText('Préférences 4 / 6')
      await expect(page.locator('.choice-chip')).toHaveCount(8)
      await expect(page.locator('.choice-chip-label')).toHaveText([
        'BTS', 'BUT', 'Licence', 'Bachelor', 'Master', 'École spécialisée', 'Alternance', 'Prépa'
      ])
      await expect(page.locator('.choice-chip-description')).toHaveText([
        'BTS, BTSA et BTS maritimes', 'Formations en IUT, en 3 ans',
        'Licences générales et professionnelles', 'Bachelors d’écoles à bac +3',
        'Masters et diplômes de grade master', 'Ingénieur, commerce, santé, social, arts…',
        'Apprentissage selon le diplôme choisi', 'CPGE scientifiques, économiques ou littéraires'
      ])
      for (const button of await page.locator('.choice-chip').all()) {
        const descriptionId = await button.getAttribute('aria-describedby')
        await expect(page.locator(`[id="${descriptionId}"]`)).toBeVisible()
      }
      const count = page.locator('.choice-selection-hint strong')
      await expect(count).toHaveText(`${draft.includes('master') ? 1 : 0}/3`)
      if (draft.includes('master')) {
        await page.getByRole('button', { name: 'BTS', exact: true }).click()
        await page.getByRole('button', { name: 'BUT', exact: true }).click()
        await expect(count).toHaveText('3/3')
        await page.getByRole('button', { name: 'Licence', exact: true }).click()
        await expect(page.getByRole('button', { name: 'Licence', exact: true })).toHaveAttribute('aria-pressed', 'false')
        await page.getByRole('button', { name: 'Master', exact: true }).click()
        await page.getByRole('button', { name: 'Licence', exact: true }).click()
        await page.locator('.choice-card').screenshot({ path: join(output, 'available-formation-preferences-mobile.png') })
      }
      await page.getByRole('button', { name: 'Continuer', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Où aimerais-tu étudier ?' })).toBeVisible()
      await expect(page.getByRole('button', { name: "N'importe où", exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Changer de ville', exact: true })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Les deux', exact: true })).toHaveCount(0)
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('orientation_micro_profile')).formation_preferences),
        draft.includes('master') ? ['bts', 'but', 'licence'] : [])
      assert.equal(state.analyses, 0)
      assert.equal(state.registrations.length, 0)
      assert.deepEqual(state.errors, [])
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }

  {
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 393, height: 851 }, { mobile: true })
    try {
      await openJourneyPage(page, '/orientation')
      await page.getByRole('button', { name: "C'est parti !", exact: true }).tap()
      await pauseGestureClock(page)
      const stepLabel = page.locator('.flow-step-label')
      for (let index = 0; index < questions.length; index += 1) {
        await expect(stepLabel).toHaveText(`Question ${index + 1} / 20`)
        const firstChoice = await page.locator('.scale-choice').first().boundingBox()
        const lastChoice = await page.locator('.scale-choice').last().boundingBox()
        await page.touchscreen.tap(firstChoice.x + firstChoice.width / 2, firstChoice.y + firstChoice.height / 2)
        if (index < questions.length - 1) await expect(stepLabel).toHaveText(`Question ${index + 2} / 20`)
        else await expect(page.getByRole('heading', { name: "Tu es aujourd'hui en..." })).toBeVisible()
        await page.touchscreen.tap(lastChoice.x + lastChoice.width / 2, lastChoice.y + lastChoice.height / 2)
        await page.keyboard.press('4')
        await page.clock.runFor(250)
        if (index < questions.length - 1) {
          await expect(stepLabel).toHaveText(`Question ${index + 2} / 20`)
        } else {
          await expect(page.getByRole('heading', { name: "Tu es aujourd'hui en..." })).toBeVisible()
        }
        const progress = await page.evaluate(() => JSON.parse(localStorage.getItem('answers_progress')).answers)
        assert.equal(Object.keys(progress).length, index + 1, 'Rapid taps must save exactly one answer per question.')
        assert.equal(progress[questions[index].id], getAnswerChoices(questions[index])[0].answer, 'The first accepted answer must not be overwritten during the transition.')
      }
      assert.equal(await page.evaluate(() => window.dataLayer.filter((item) => item?.event === 'orientation_question_answered').length), 20)
      await page.clock.resume()
      while (await page.locator('.choice-card').count()) {
        const previousTitle = await page.locator('.choice-card h1').textContent()
        if (previousTitle === 'Quelles formations veux-tu voir en priorité ?') {
          await expect(page.locator('.choice-chip')).toHaveCount(8)
          await expect(page.locator('.choice-chip-label')).toHaveText([
            'BTS', 'BUT', 'Licence', 'Bachelor', 'Master', 'École spécialisée', 'Alternance', 'Prépa'
          ])
          await expect(page.getByRole('button', { name: 'Doctorat', exact: true })).toHaveCount(0)
          await expect(page.getByRole('button', { name: 'CAP ou bac pro', exact: true })).toHaveCount(0)
        }
        const continueButton = page.getByRole('button', { name: 'Continuer', exact: true })
        const hasContinue = await continueButton.count()
        await page.locator('.choice-card button').first().tap()
        if (previousTitle === 'Où aimerais-tu étudier ?') {
          await page.getByLabel('Départements d’études', { exact: true }).fill('75')
          await page.getByRole('option', { name: /75.*Paris/i }).tap()
        }
        if (hasContinue) await continueButton.tap()
        await expect(page.getByRole('heading', { name: previousTitle, exact: true })).toHaveCount(0)
      }
      await expect(page).toHaveURL(`${base}/register?after=orientation-analysis`)
      await fillRegistration(page)
      await page.getByRole('checkbox').first().check()
      await page.getByRole('button', { name: 'Voir mon profil complet', exact: true }).click()
      await expect(page).toHaveURL(`${base}/orientation`)
      await expect.poll(() => state.analyses).toBe(1)
      const expectedAnswers = questions.map((question) => ({
        question_id: question.id, answer: getAnswerChoices(question)[0].answer
      }))
      assert.equal(state.registrations[0].questionnaireResponses, undefined)
      assert.equal(state.registrations[0].userData.study_location, 'near_home')
      assert.deepEqual(state.registrations[0].userData.study_departments, ['75'])
      assert.deepEqual(state.submissions[0].answers, expectedAnswers)
      releaseAnalysis()
      await expect(page.getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled()
      assert.deepEqual(state.errors, [])
      console.log('android-rapid-taps: all 20 questions answered exactly once, registration resumes to results.')
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }

  {
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 393, height: 851 }, { mobile: true })
    try {
      await openJourneyPage(page, '/orientation')
      await page.getByRole('button', { name: "C'est parti !", exact: true }).tap()
      await pauseGestureClock(page)
      const stepLabel = page.locator('.flow-step-label')
      const touch = await context.newCDPSession(page)
      const card = await page.locator('.question-card').boundingBox()
      const start = { x: card.x + card.width / 3, y: card.y + card.height / 2 }
      const end = { ...start, x: start.x + 130 }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
      await page.clock.runFor(40)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
      await page.clock.runFor(250)
      await expect(stepLabel).toHaveText('Question 1 / 20')
      assert.equal(await page.evaluate(() => localStorage.getItem('answers_progress')), null, 'A cancelled touch must not submit an answer.')

      for (let swipe = 0; swipe < 2; swipe += 1) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
        await page.clock.runFor(40)
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await page.clock.runFor(250)
      await expect(stepLabel).toHaveText('Question 2 / 20')
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('answers_progress')).answers), { 800: 'Pas du tout' })

      await page.keyboard.down('1')
      await page.keyboard.down('1')
      await page.clock.runFor(250)
      await expect(stepLabel).toHaveText('Question 3 / 20')
      await page.keyboard.down('1')
      await page.clock.runFor(250)
      await page.keyboard.up('1')
      await expect(stepLabel).toHaveText('Question 3 / 20')

      const choice = await page.locator('.scale-choice').first().boundingBox()
      await page.touchscreen.tap(choice.x + choice.width / 2, choice.y + choice.height / 2)
      await expect(stepLabel).toHaveText('Question 4 / 20')
      const prompt = page.locator('.question-content-enter')
      const entranceX = () => prompt.evaluate((element) => {
        const transform = element.getAnimations()[0]?.effect.getKeyframes()[0].transform
        return transform ? new DOMMatrixReadOnly(transform).m41 : 0
      })
      assert.ok(await entranceX() > 0, 'The next prompt should enter from the right.')
      await expect(prompt.getByRole('heading')).toBeFocused()
      const labelDelays = await page.locator('.scale-choice-label').evaluateAll((labels) =>
        labels.map((label) => label.getAnimations()[0]?.effect.getTiming().delay))
      assert.ok(labelDelays.length > 1 && labelDelays.at(-1) > labelDelays[0], 'Answer labels should animate in a short stagger.')
      await page.getByRole('button', { name: 'Revenir en arrière' }).tap()
      await expect(stepLabel).toHaveText('Question 3 / 20')
      assert.ok(await entranceX() < 0, 'The previous prompt should enter from the left.')
      await page.clock.runFor(250)
      await expect(stepLabel).toHaveText('Question 3 / 20')
      await expect(page.locator('.scale-choice').first()).toBeEnabled()
      await expect(page.locator('.scale-choice').first()).toHaveAttribute('aria-pressed', 'true')
      const changedChoice = await page.locator('.scale-choice').nth(2).boundingBox()
      await page.touchscreen.tap(changedChoice.x + changedChoice.width / 2, changedChoice.y + changedChoice.height / 2)
      await page.clock.runFor(250)
      await expect(stepLabel).toHaveText('Question 4 / 20')
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('answers_progress')).answers), {
        800: 'Pas du tout', 801: 'Carrément', 802: 'Je ne sais pas'
      })
      assert.deepEqual(state.errors, [])
      console.log('android-input-transitions: cancelled gestures, rapid swipes, held keys, back during animation and answer changes verified.')
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }

  for (const complete of [true, false]) {
    const progressAnswers = { ...unknownAnswers, 803: 'Plutôt oui' }
    if (!complete) progressAnswers[802] = 'Ancien choix incompatible'
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 390, height: 844 }, {
      answered: true, progressAnswers
    })
    try {
      await openJourneyPage(page, '/register?after=orientation-analysis')
      await fillRegistration(page)
      await page.getByRole('checkbox').first().check()
      await page.getByRole('button', { name: 'Créer avec email', exact: true }).click()
      await expect(page).toHaveURL(`${base}/orientation`)
      if (complete) {
        await expect.poll(() => state.analyses).toBe(1)
        assert.deepEqual(state.submissions[0].answers, questions.map((question) => ({
          question_id: question.id, answer: progressAnswers[question.id]
        })))
        releaseAnalysis()
        await expect(page.getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled()
        assert.equal(await page.evaluate(() => localStorage.getItem('orientation_resume_after_auth')), null)
      } else {
        await expect(page.locator('.flow-step-label')).toHaveText('Question 3 / 20')
        assert.equal(state.analyses, 0, 'An incompatible answer must still require correction.')
        assert.deepEqual(state.submissions, [])
      }
      assert.deepEqual(state.errors, [])
      console.log(`registration-v7-${complete ? 'complete' : 'incompatible'}: saved answers validated against displayed choices.`)
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }

  for (const version of ['orientation-flow-v2-20', 'orientation-flow-v3-20', 'orientation-flow-v4-20', 'orientation-flow-v4-binary-20', 'orientation-flow-v5-20', 'orientation-flow-v6-20']) {
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 390, height: 844 })
    try {
      await context.addInitScript(({ version }) => {
        localStorage.setItem('orientation_resume_after_auth', 'analysis')
        localStorage.setItem('answers_progress', JSON.stringify({
          version,
          answers: { 600: 'Carrément', 700: 'Carrément', 800: 'Carrément' }
        }))
      }, { version })
      await openJourneyPage(page, '/orientation')
      await page.getByRole('button', { name: "C'est parti !", exact: true }).click()
      assert.equal(await page.evaluate(() => localStorage.getItem('orientation_resume_after_auth')), null)
      await expect(page.getByRole('heading', { name: firstStatement, exact: true })).toBeVisible()
      assert.equal(state.analyses, 0, 'Stale answers must not trigger analysis.')
      assert.deepEqual(state.errors, [])
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }

  {
    const completedAnswers = Object.fromEntries(questions.map((question) => [question.id, 'Carrément']))
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: 390, height: 844 })
    try {
      await context.addInitScript(({ completedAnswers }) => {
        localStorage.setItem('answers_progress', JSON.stringify({
          version: 'orientation-flow-v7-20',
          answers: completedAnswers
        }))
        localStorage.setItem('answers_cache', JSON.stringify({
          answers: Object.entries(completedAnswers).map(([question_id, answer]) => ({ question_id: Number(question_id), answer }))
        }))
        localStorage.setItem('orientation_attempt', JSON.stringify({
          id: '11111111-1111-4111-8111-111111111111',
          version: 'orientation-flow-v7-20',
          status: 'draft'
        }))
        localStorage.setItem('orientation_resume_after_auth', 'analysis')
      }, { completedAnswers })
      await openJourneyPage(page, '/orientation?nouveau=1')
      await expect(page.getByRole('button', { name: "C'est parti !", exact: true })).toBeVisible()
      await expect(page).toHaveURL(`${base}/orientation`)
      await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(
        localStorage.getItem('answers_progress') || '{"answers":{}}'
      ).answers || {}).length)).toBe(0)
      assert.equal(await page.evaluate(() => localStorage.getItem('orientation_resume_after_auth')), null)
      assert.equal(await page.evaluate(() => localStorage.getItem('orientation_attempt')), null)
      await page.getByRole('button', { name: "C'est parti !", exact: true }).click()
      await expect(page.getByText('Question 1 / 20', { exact: true })).toBeVisible()
      await expect(page).not.toHaveURL(/\/register/)
      assert.equal(state.analyses, 0)
      assert.equal(state.registrations.length, 0)
      assert.deepEqual(state.errors, [])
      console.log('fresh-orientation-link: stale complete draft is cleared and the questionnaire starts at question 1.')
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }

  for (const viewport of [{ width: 1440, height: 900 }, { width: 713, height: 357 }, { width: 693, height: 695 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const reducedMotion = viewport.width === 320 ? 'reduce' : 'no-preference'
    const { context, page, state, releaseAnalysis } = await prepareJourney(viewport, { reducedMotion })
    try {
      await page.clock.install()
      await openJourneyPage(page, '/orientation')
      await page.getByRole('button', { name: "C'est parti !", exact: true }).click()
      const progress = page.getByRole('progressbar', { name: 'Progression du questionnaire' })
      await expect(progress).toBeVisible()
      await expect(progress).toHaveAttribute('aria-valuenow', '0')
      await expect(progress.locator('.flow-progress-segment')).toHaveCount(4)
      await expect(page.locator('.question-icon-badge')).toHaveCount(0)
      await expect(page.getByRole('heading', { name: firstStatement, exact: true })).toBeVisible()
      const questionLayout = await getStageLayout(page)
      await page.keyboard.press('ArrowRight')
      await expect(progress).toHaveAttribute('aria-valuenow', '5')
      if (reducedMotion === 'reduce') {
        await expect(page.locator('.question-content-enter')).toHaveCSS('animation-name', 'none')
        await expect(page.locator('.scale-choice-label').first()).toHaveCSS('animation-name', 'none')
      }
      await assertStageLayout(page, questionLayout)
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('answers_progress')).answers[800]), 'Pas du tout')
      assert.equal(await page.evaluate(() => window.dataLayer.filter((item) => item?.event === 'orientation_question_answered').at(-1).orientation_answer_position), 5)
      await page.getByRole('button', { name: 'Revenir en arrière' }).click()
      await expect(progress).toHaveAttribute('aria-valuenow', '0')
      await expect(page.locator('.question-prompt')).toHaveCount(0)
      await expect(page.locator('.dilemma-options, .dilemma-scale')).toHaveCount(0)
      await expect(page.locator('.scale-choice')).toHaveText(answerLabels)
      await expect(page.getByRole('button', { name: 'Pas du tout', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('.scale-hint')).toContainText('« Je ne sais pas » ne change pas ton profil')
      await expect(page.locator('.scale-hint')).toBeVisible()
      await expect(page.locator('.scale-choice').first()).toHaveAccessibleName('Carrément')
      await page.keyboard.press('ArrowLeft')
      await expect(progress).toHaveAttribute('aria-valuenow', '5')
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('answers_progress')).answers[800]), 'Carrément')
      assert.equal(await page.evaluate(() => window.dataLayer.filter((item) => item?.event === 'orientation_question_answered').at(-1).orientation_answer_position), 1)
      await page.getByRole('button', { name: 'Revenir en arrière' }).click()
      await expect(progress).toHaveAttribute('aria-valuenow', '0')
      await expect(page.locator('.scale-choice').first()).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('.axis-pole')).toHaveCount(0)
      const buttons = await page.locator('.scale-choice').evaluateAll((elements) => elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect()
        return { x, y, width, height }
      }))
      if (viewport.width <= 640) {
        assert.ok(buttons.every((button) => button.width >= viewport.width - 40 && button.height >= 44), 'Mobile answers must be wide touch targets.')
        assert.ok(buttons.slice(1).every((button, index) => button.y >= buttons[index].y + buttons[index].height), 'Mobile answers must be stacked vertically.')
      } else {
        assert.ok(buttons.every((button) => Math.abs(button.y - buttons[0].y) < 1), 'Desktop answers must stay on one row.')
        assert.ok(buttons.slice(1).every((button, index) => button.x >= buttons[index].x + buttons[index].width), 'Desktop answers must go from left to right.')
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Answer scale overflow.')
      await expect(page.locator('.scale-choice').last()).toBeInViewport({ ratio: 1 })
      await page.screenshot({ path: join(output, `questions-independent-${viewport.width}.png`) })
      await page.getByRole('button', { name: 'Je ne sais pas' }).click()
      await expect(progress).toHaveAttribute('aria-valuenow', '5')
      await openJourneyPage(page)
      await expect(progress).toHaveAttribute('aria-valuenow', '5')
      await expect(page.getByRole('heading', { name: longStatement, exact: true })).toBeVisible()
      await expect(page.locator('.scale-choice').last()).toBeInViewport({ ratio: 1 })
      await page.screenshot({ path: join(output, `questions-independent-long-${viewport.width}.png`) })
      await page.getByRole('button', { name: 'Revenir en arrière' }).click()
      await expect(page.getByRole('button', { name: 'Je ne sais pas' })).toHaveAttribute('aria-pressed', 'true')
      await page.locator('.scale-choice').nth(1).click()
      await page.clock.runFor(160)
      if (viewport.width === 390) {
        const card = page.locator('.question-card')
        const box = await card.boundingBox()
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        await page.mouse.move(box.x + box.width / 2 + 130, box.y + box.height / 2, { steps: 8 })
        await page.mouse.up()
        await expect(progress).toHaveAttribute('aria-valuenow', '10')
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('answers_progress')).answers[801]), 'Pas du tout')
        await expect(card).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
        await page.clock.runFor(160)
        const nextBox = await card.boundingBox()
        await page.mouse.move(nextBox.x + nextBox.width / 2, nextBox.y + nextBox.height / 2)
        await page.mouse.down()
        await page.mouse.move(nextBox.x + nextBox.width / 2 - 130, nextBox.y + nextBox.height / 2, { steps: 8 })
        await page.mouse.up()
        await expect(progress).toHaveAttribute('aria-valuenow', '15')
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('answers_progress')).answers[802]), 'Carrément')
      }
      while (await page.locator('.question-card').count()) {
        await page.clock.runFor(160)
        const previousQuestion = await page.locator('.flow-step-label').textContent()
        const questionNumber = Number(previousQuestion.match(/^Question (\d+)/)?.[1])
        if (questionNumber >= 4 && questionNumber <= 8) {
          await expect(page.locator('.scale-choice')).toHaveCount(5)
          const position = questionNumber - 3
          await page.keyboard.press(String(position))
          assert.equal(await page.evaluate((id) => JSON.parse(localStorage.getItem('answers_progress')).answers[id], questions[questionNumber - 1].id), answerLabels[position - 1])
          assert.equal(await page.evaluate(() => window.dataLayer.filter((item) => item?.event === 'orientation_question_answered').at(-1).orientation_answer_position), position)
        } else if (previousQuestion.startsWith('Question 20 ')) {
          await expect(page.locator('.question-prompt')).toHaveCount(0)
          await expect(page.locator('.scale-choice')).toHaveText(answerLabels)
          await page.locator('.scale-choice').last().click()
        } else {
          await page.locator('.scale-choice').first().click()
        }
        await expect(page.locator('.flow-step-label')).not.toHaveText(previousQuestion)
        if (questionNumber === 5 && [320, 390].includes(viewport.width)) {
          const sheen = await progress.locator('.flow-progress-fill').first().evaluate((fill) => getComputedStyle(fill, '::after').animationName)
          assert.equal(sheen === 'none', reducedMotion === 'reduce', 'A completed segment should shine only when motion is allowed.')
        }
      }
      await expect(progress).toHaveAttribute('aria-valuenow', '100')
      await expect(page.getByRole('heading', { name: "Tu es aujourd'hui en..." })).toBeVisible()
      await assertStageLayout(page, questionLayout)
      await page.getByRole('button', { name: 'Revenir en arrière' }).click()
      await expect(page.getByRole('button', { name: 'Revenir en arrière' }).locator('svg')).toBeVisible()
      await expect(progress).toHaveAttribute('aria-valuenow', '95')
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Questionnaire overflow.')
      await page.screenshot({ path: join(output, `questions-${viewport.width}.png`) })
      await page.locator('.scale-choice').last().click()
      await expect(progress).toHaveAttribute('aria-valuenow', '100')
      await page.clock.runFor(160)
      for (let infoStep = 1; infoStep <= 6; infoStep++) {
        await expect(page.locator('.flow-step-label')).toHaveText(`Préférences ${infoStep} / 6`)
        if (infoStep === 5) {
          await page.locator('.choice-card .choice-chip').first().click()
          const search = page.getByLabel('Départements d’études', { exact: true })
          await expect(search).toBeVisible()
          await search.fill('75')
          await page.getByRole('option', { name: /75.*Paris/i }).click()
          await page.getByRole('button', { name: 'Effacer la recherche', exact: true }).click()
          await expect(page.getByRole('button', { name: 'Retirer 75 — Paris', exact: true })).toBeVisible()
          await page.mouse.move(0, 0)
          await page.waitForTimeout(350)
        }
        if (infoStep === 6) await expect(page.getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled()
        await assertStageLayout(page, questionLayout)
        const previousTitle = await page.locator('.choice-card h1').textContent()
        const choices = page.locator('.choice-card .choice-chip')
        await expect(choices.locator('svg[aria-hidden="true"]')).toHaveCount(await choices.count())
        let needsScroll = false
        if (viewport.width <= 640) {
          const controls = page.locator('.info-stage :is(button:not(.orientation-department-option), .orientation-department-picker)')
          const targets = await controls.evaluateAll((elements) => elements.map((control) => {
            const { top, bottom, left, right } = control.getBoundingClientRect()
            const name = control.classList.contains('orientation-department-picker')
              ? 'Départements d’études'
              : (control.getAttribute('aria-label') || control.innerText)
            return {
              name, top, bottom, left, right, height: control.offsetHeight,
              choice: control.classList.contains('choice-chip'),
              picker: control.classList.contains('orientation-department-picker')
            }
          }))
          for (const { name, top, bottom, left, right, height, choice } of targets) {
            assert.ok(height >= (choice ? 48 : 44), `${name}: touch target is only ${height}px high`)
            assert.ok(top >= 0 && left >= 0 && right <= viewport.width, `${previousTitle}: "${name}" overflows horizontally`)
            if (viewport.height >= 640) {
              assert.ok(bottom <= viewport.height, `${previousTitle}: "${name}" requires scrolling at ${viewport.width} × ${viewport.height}`)
            }
          }
          const spacing = await page.locator('.choice-grid').evaluate((grid) => {
            const { rowGap, columnGap } = getComputedStyle(grid)
            return Math.min(parseFloat(rowGap), parseFloat(columnGap))
          })
          assert.ok(spacing >= 10, 'Preference cards must have at least 10px of breathing room between them.')
          if (infoStep === 5) {
            const options = targets.filter(({ choice }) => choice)
            const picker = targets.find((target) => target.picker)
            assert.ok(picker && options.every(({ left, right, top }, index) =>
              Math.abs(left - picker.left) < 1 && Math.abs(right - picker.right) < 1 &&
              (index === 0 || top - options[index - 1].bottom >= 10)),
            `Mobility choices must stack in full-width rows above the department picker on mobile: ${JSON.stringify({ options, picker })}`)
            const visibleOptionRows = await page.locator('.orientation-department-option').evaluateAll((rows) =>
              rows.slice(0, 6).map((row) => ({ height: row.offsetHeight, left: row.getBoundingClientRect().left, right: row.getBoundingClientRect().right }))
            )
            for (const row of visibleOptionRows) {
              assert.ok(row.height >= 44, `Department option row height ${row.height}px < 44px`)
              assert.ok(row.left >= 0 && row.right <= viewport.width, 'Department option row overflows horizontally')
            }
          }
          needsScroll = targets.some(({ bottom }) => bottom > viewport.height)
          if (needsScroll) {
            await controls.last().scrollIntoViewIfNeeded()
            await expect(controls.last()).toBeInViewport({ ratio: 0.99 })
          }
        }
        await page.screenshot({ path: join(output, `info-${infoStep}-${viewport.width}.png`), fullPage: needsScroll })
        const continueButton = page.getByRole('button', { name: 'Continuer', exact: true })
        const hasContinue = await continueButton.count()
        await page.locator('.choice-card button').first().click()
        if (hasContinue) await continueButton.click()
        await expect(page.getByRole('heading', { name: previousTitle, exact: true })).toHaveCount(0)
        if (needsScroll && infoStep < 6) await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
      }
      await expect(page).toHaveURL(`${base}/register?after=orientation-analysis`)
      if (viewport.width === 390) {
        await expect(page.getByRole('heading', { name: 'Découvre ton profil complet' })).toBeVisible()
        await expect(page.getByLabel('Département', { exact: true })).toHaveCount(0)
        await expect(page.getByLabel('Genre', { exact: true })).toHaveCount(0)
        await expect(page.getByText('Je souhaite recevoir les nouveautés Zélia par email (facultatif).')).toHaveCount(0)
        await fillRegistration(page)
        await page.getByRole('checkbox').first().check()
        await expect(page.getByRole('checkbox')).toHaveCount(1)
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Registration overflow.')
        await page.screenshot({ path: join(output, 'registration-mobile.png') })
        await page.getByRole('button', { name: 'Voir mon profil complet', exact: true }).click()
        await expect(page).toHaveURL(`${base}/orientation`)
        await expect.poll(() => state.analyses).toBe(1)
        assert.equal(state.registrations[0].questionnaireResponses, undefined)
        assert.equal(state.submissions[0].answers.length, 20)
        const storedAnswers = JSON.stringify(state.submissions[0].answers)
        assert.ok(storedAnswers.includes('Plutôt oui'), `Nuanced agreement answer not stored: ${storedAnswers}`)
        assert.ok(!storedAnswers.includes('Clairement : ') && !storedAnswers.includes('Plutôt : '), 'Store agreement labels, not activity labels.')
        assert.ok(storedAnswers.includes('Carrément'), `Agreement answer not stored: ${storedAnswers}`)
        assert.ok(storedAnswers.includes('Pas du tout'), `Negative answer not stored: ${storedAnswers}`)
        assert.ok(storedAnswers.includes('Je ne sais pas'), `Unknown answer not stored: ${storedAnswers}`)
        assert.equal(Object.hasOwn(state.registrations[0], 'newsletterOptIn'), false)
        assert.equal(Object.hasOwn(state.registrations[0].userData, 'gender'), false)
        assert.equal(Object.hasOwn(state.registrations[0].userData, 'newsletter_opt_in'), false)
        assert.deepEqual(state.sharing, [{ granted: true, version: 'orientation-recommendations-v1' }])
        releaseAnalysis()
        await expect(page.getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled()
      }
      assert.deepEqual(state.errors, [])
      console.log(`questions-${viewport.width}: stable header and follow-up spacing, progress, keyboard, swipe, back and resume verified.`)
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }

  for (const failure of [null, 'profile', 'sharing', 'invalid-sharing']) {
    const { context, page, state, releaseAnalysis } = await prepareJourney({ width: failure ? 390 : 1440, height: 844 }, { answered: true })
    try {
      await openJourneyPage(page, '/register?after=orientation-analysis')
      const checkboxes = page.getByRole('checkbox')
      await expect(page.locator('input[type=tel]')).toHaveCount(1)
      await expect(page.getByLabel('Département', { exact: true })).toBeVisible()
      await expect(page.getByLabel('Genre', { exact: true })).toHaveCount(0)
      await expect(page.getByText('Je souhaite recevoir les nouveautés Zélia par email (facultatif).')).toHaveCount(0)
      await expect(checkboxes).toHaveCount(1)
      const recommendationSharing = page.getByRole('checkbox', { name: /Je confirme avoir au moins 15 ans/ })
      await expect(recommendationSharing).not.toBeChecked()
      await expect(page.getByText('En validant mon inscription', { exact: false })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Tout valider' })).toHaveCount(0)
      const registrationPhone = failure === null ? ' 06 12 34 56 78 ' : ''
      await fillRegistration(page, { phone: registrationPhone })
      await page.screenshot({ path: join(output, `registration-${failure || 'success'}.png`) })
      assert.equal(await recommendationSharing.evaluate((input) => input.required), false)
      const sharesRecommendations = failure === 'sharing'
      if (sharesRecommendations || failure === 'invalid-sharing') await recommendationSharing.check()
      state.failProfile = failure === 'profile'
      state.failSharing = failure === 'sharing'
      state.invalidSharing = failure === 'invalid-sharing'
      await page.getByRole('button', { name: 'Créer avec email', exact: true }).click()
      if (failure) {
        await expect(page.getByRole('alert')).toContainText('Ton compte est créé')
        await expect(page).toHaveURL(/\/register\?after=orientation-analysis/)
        assert.equal(state.analyses, 0, 'No results before required persistence.')
        if (failure === 'profile') assert.equal(state.sharing.length, 0)
        state.failProfile = false
        state.failSharing = false
        state.invalidSharing = false
        if (failure === 'sharing') {
          await openJourneyPage(page)
          await expect(page.getByLabel('Email', { exact: true })).toHaveValue('camille@example.com')
          await fillRegistration(page, { phone: registrationPhone })
          await expect(recommendationSharing).not.toBeChecked()
          await recommendationSharing.check()
        }
        if (failure === 'invalid-sharing') await recommendationSharing.uncheck()
        await page.getByRole('button', { name: 'Réessayer et continuer' }).click()
      }
      await expect(page).toHaveURL(`${base}/orientation`)
      await expect.poll(() => state.analyses).toBe(1)
      assert.equal(state.registrations.length, 1, 'Retry must not create a second account.')
      const registration = state.registrations[0]
      assert.equal(registration.acceptTerms, true)
      assert.equal(registration.acceptDataTransfer, false)
      assert.deepEqual(registration.userData.study_departments, [])
      assert.equal(Object.hasOwn(registration, 'newsletterOptIn'), false)
      assert.equal(registration.userData.phone_number, registrationPhone ? '06 12 34 56 78' : undefined)
      assert.equal(Object.hasOwn(registration.userData, 'gender'), false)
      assert.equal(Object.hasOwn(registration.userData, 'newsletter_opt_in'), false)
      const profile = state.profiles.findLast((item) => item.institution_data?.accept_terms)
      assert.equal(profile.phone_number, registrationPhone ? '06 12 34 56 78' : undefined)
      assert.equal(Object.hasOwn(profile, 'gender'), false)
      assert.equal(profile.institution_data.accept_data_transfer, false)
      assert.equal(profile.contact_preference, false)
      assert.equal(Object.hasOwn(profile.institution_data, 'newsletter_opt_in'), false)
      assert.ok(Number.isFinite(Date.parse(profile.institution_data.terms_accepted_at)))
      if (failure) {
        assert.deepEqual(state.sharing.at(-1), { granted: sharesRecommendations, version: 'orientation-recommendations-v1' })
      } else {
        assert.deepEqual(state.sharing, [], 'An unchecked box does not need a sharing request to create the account.')
      }
      assert.ok(state.sharing.every(({ version }) => version === 'orientation-recommendations-v1'), 'Registration must not grant the legacy agreement.')
      assert.equal(await page.evaluate(() => localStorage.getItem('pending_registration_email')), null)
      assert.deepEqual(state.errors, [])
      console.log(`registration-${failure || 'success'}: single checkbox, scoped agreement and recovery verified.`)
    } finally {
      releaseAnalysis()
      await context.close()
    }
  }

  await verifyAnalysisWait()
  await verifyAttemptLifecycle()
}

if (process.argv.includes('--questionnaire-only')) {
  try { await verifyQuestionnaire() }
  finally { await browser.close() }
  process.exit(0)
}

try {
  const resultNames = process.argv.filter((arg) => arg.startsWith('--result=')).map((arg) => arg.slice('--result='.length))
  if (!resultNames.length) await verifyQuestionnaire()
  const evidence = {
    signalId: 'r802',
    signalIds: ['r802', 'domaine1'],
    signalLabel: 'Travailler dans l’informatique ou le numérique'
  }
  const reviewedJob = { ...evidence, title: 'Développeur web', training: 'Licence informatique', skills: ['Programmation', 'Tests', 'Algorithmique'] }
  const reviewedJobs = [
    reviewedJob,
    { ...evidence, title: 'Testeur logiciel', training: 'BUT informatique', skills: ['Tests', 'Diagnostic', 'Rigueur'] },
    { ...evidence, title: 'Analyste de données', training: 'Licence statistiques', skills: ['Analyse', 'Données', 'Modélisation'] }
  ]
  const scenarios = [
    { name: 'reviewed', viewport: { width: 320, height: 568 }, populated: true, noPartners: true, formationPreferences: ['licence'], jobRecommendations: reviewedJobs },
    { name: 'desktop', viewport: { width: 1440, height: 900 }, populated: true },
    { name: 'wide', viewport: { width: 1920, height: 1080 }, populated: true },
    { name: 'mobile', viewport: { width: 390, height: 844 }, populated: true, selectionFailure: true },
    { name: 'small-mobile', viewport: { width: 320, height: 568 }, populated: true, reducedMotion: 'reduce' },
    { name: 'slow-partners', viewport: { width: 390, height: 844 }, populated: true, slowPartners: true },
    { name: 'national-best', viewport: { width: 1440, height: 900 }, populated: true, partnerMatchScore: 78 },
    { name: 'equal-best', viewport: { width: 390, height: 844 }, populated: true, partnerMatchScore: 92 },
    { name: 'many-partners', viewport: { width: 390, height: 844 }, populated: true, manyPartners: true },
    { name: 'partner-retry', viewport: { width: 390, height: 844 }, populated: true, partnerFailure: true },
    { name: 'catalog-failure', viewport: { width: 390, height: 844 }, populated: false, catalogFailure: true },
    { name: 'recommendations-retry', viewport: { width: 390, height: 844 }, populated: true, snapshotFailure: true },
    { name: 'no-partner-match', viewport: { width: 390, height: 844 }, populated: true, noPartners: true, advisorSlots: true },
    { name: 'unselected-partners', viewport: { width: 390, height: 844 }, populated: true, selectPartners: false },
    { name: 'fresh-formations', viewport: { width: 390, height: 844 }, populated: true, refresh: true },
    { name: 'partners-only', viewport: { width: 390, height: 844 }, populated: false, partnersOnly: true },
    { name: 'partners-only-unselected', viewport: { width: 390, height: 844 }, populated: false, partnersOnly: true, selectPartners: false },
    { name: 'empty', viewport: { width: 390, height: 844 }, populated: false },
    { name: 'doctorat-empty', viewport: { width: 390, height: 844 }, populated: false, formationPreferences: ['doctorat'] },
    { name: 'masters-unified-results', viewport: { width: 390, height: 844 }, populated: true, noPartners: true, formationPreferences: ['master'], masterCoverage: true },
    { name: 'jobs-long-desktop', viewport: { width: 680, height: 900 }, populated: false, jobRecommendations: longJobs },
    { name: 'jobs-long-tablet', viewport: { width: 570, height: 800 }, populated: false, jobRecommendations: longJobs },
    { name: 'jobs-long-mobile', viewport: { width: 320, height: 568 }, populated: false, jobRecommendations: longJobs },
    { name: 'jobs-single', viewport: { width: 570, height: 800 }, populated: false, jobRecommendations: longJobs.slice(0, 1) },
    { name: 'jobs-odd', viewport: { width: 680, height: 900 }, populated: false, jobRecommendations: longJobs.slice(0, 3) },
    { name: 'jobs-unbroken', viewport: { width: 320, height: 568 }, populated: false, jobRecommendations: [{ title: 'A'.repeat(85), skills: ['Compétence'.repeat(6)] }] },
    {
      name: 'jobs-legacy', viewport: { width: 390, height: 844 }, populated: false,
      jobRecommendations: ['Photographe', { intitule: 'Architecte', competences: ['Dessin', 'Créativité'] }, { title: 'Archiviste' }, { title: 'Technicienne', strengths: 'Organisation' }],
      expectedJobCards: [
        { title: 'Photographe', skills: [] },
        { title: 'Architecte', skills: ['Dessin', 'Créativité'] },
        { title: 'Archiviste', skills: [] },
        { title: 'Technicienne', skills: ['Organisation'] }
      ]
    },
    { name: 'jobs-empty', viewport: { width: 390, height: 844 }, populated: false, jobRecommendations: [] },
    { name: 'jobs-empty-with-formations', viewport: { width: 390, height: 844 }, populated: false, partnersOnly: true, jobRecommendations: [] }
  ].filter((scenario) => !resultNames.length || resultNames.includes(scenario.name))
  assert.ok(resultNames.every((name) => scenarios.some((scenario) => scenario.name === name)), `Unknown orientation result scenario: ${resultNames.join(', ')}`)
  for (const scenario of scenarios) {
    const reviewed = scenario.name === 'reviewed'
    const jobFixtures = scenario.jobRecommendations || jobs.map((title) => ({ title, skills: ['Rigueur'] }))
    const expectedJobCards = scenario.expectedJobCards || jobFixtures
    const hasPartners = !scenario.noPartners && (scenario.populated || scenario.partnersOnly)
    const extraPartners = scenario.manyPartners ? Array.from({ length: 20 }, (_, index) => ({
      ...partner, id: `partner-extra-${String(index).padStart(2, '0')}`,
      formation_name: `BTS Partenaire ${index + 1}`, results_priority: 0, match_score: 40
    })) : []
    const partnerCount = hasPartners ? 3 : 0
    const nationalCount = reviewed ? 1 : scenario.populated ? (scenario.masterCoverage ? 2 : 8) : 0
    // Back-office priority only breaks ties between matching offers.
    const expectedPartnerIds = scenario.partnerMatchScore === undefined
      ? ['partner-fourth', 'partner-second', 'partner-third']
      : ['partner-fixture', 'partner-second', 'partner-third']
    const selectPartners = hasPartners && scenario.selectPartners !== false
    const context = await browser.newContext({ viewport: scenario.viewport, reducedMotion: scenario.reducedMotion })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    const savedSelections = []
    const savedLikes = []
    let latestSelection
    let likeRequests = 0
    let failNextLike = scenario.name === 'mobile'
    let releaseFirstLike
    const firstLikePending = new Promise((resolve) => { releaseFirstLike = resolve })
    const savedRecommendations = []
    let latestFeedback
    const advisorBookings = []
    const advisorSlot = { id: 'b5efc9cc-ae7f-4e7d-9d9b-8eec00000001', starts_at: '2099-06-10T08:30:00Z' }
    let analysisRequests = 0
    let savedAttempt
    let resultsReads = 0
    let selectionRequests = 0
    let advisorReads = 0
    let recommendationRequests = 0
    let partnerRequests = 0
    const catalogPages = []
    let refreshCatalog = ''
    let releaseCatalog
    const catalogReady = new Promise((resolve) => { releaseCatalog = resolve })
    let releasePartners
    const partnersReady = new Promise((resolve) => { releasePartners = resolve })
    page.on('pageerror', (error) => errors.push(error.message))
    await context.addInitScript(({ savedAnswers, formationPreferences, reviewed }) => {
      localStorage.setItem('token', 'orientation-fixture-token')
      if (!sessionStorage.getItem('orientation_result_session')) {
        localStorage.setItem('orientation_resume_after_auth', 'analysis')
      }
      localStorage.setItem('answers_progress', JSON.stringify({
        version: 'orientation-flow-v7-20',
        answers: savedAnswers
      }))
      localStorage.setItem('orientation_micro_profile', JSON.stringify({
        formation_preferences: formationPreferences, strong_subjects: ['sciences'], study_location: 'near_home',
        ...(reviewed && { career_domains: ['science_numerique'] })
      }))
      // Prevent the optional CDN Tailwind script from being needed by this test.
      window.tailwind = { config: {} }
    }, { savedAnswers: reviewed ? { ...unknownAnswers, 802: 'Carrément' } : savedAnswers, formationPreferences: scenario.formationPreferences || ['bts'], reviewed })
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.hostname === 'api.dicebear.com') return route.fulfill({ contentType: 'image/svg+xml', body: avatarFixture })
      if (url.pathname.includes('/api/')) return route.fallback()
      if (url.origin === new URL(base).origin) return route.continue()
      return route.abort()
    })
    const analysis = {
      personalityAnalysis: 'Tu apprécies les activités concrètes.',
      skillsAssessment: 'Précision et écoute.',
      jobRecommendations: jobFixtures,
      studyRecommendations: scenario.masterCoverage
        ? [{ degree: 'Master sciences politiques' }, { degree: 'Master informatique' }]
        : scenario.populated ? [{ degree: 'BTS Maintenance', type: 'Formation pratique.' }] : []
    }
    if (reviewed) {
      analysis.personalitySummary = ['Une envie à explorer : programmer une application.', 'Tu explores plusieurs manières de travailler.', 'Compare deux ateliers.']
      analysis.portrait = { personaSlug: 'polyvalent', strengths: [], explorations: reviewedJobs.map((job) => job.training) }
      analysis.studyRecommendations = reviewedJobs.map((job) => ({
        ...evidence,
        jobTitle: job.title,
        degree: job.training,
        type: 'Tu pourras exercer ta logique en travaillant sur des projets numériques.'
      }))
    } else if (scenario.name === 'desktop' || scenario.refresh) {
      analysis.personalitySummary = ['Tu aimes partir d’un cas concret.', 'Tu avances en essayant.', 'Compare deux projets qui utilisent la même technique.']
      analysis.portrait = {
        personaSlug: 'createur', avatarUrl: 'https://api.dicebear.com/9.x/lorelei/svg?seed=fixture',
        strengths: ['Pragmatisme'], explorations: ['BTS Maintenance']
      }
      analysis.personalityAnalysis = PERSONALITY_SECTION_TITLES.map((title) =>
        `## ${title}\nEn cours ou en stage, regarde ce qui te donne envie de poser une question.`).join('\n\n')
    }
    await context.route('**/api/**', async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname.replace(/^.*\/api/, '')
      let data = {}
      if (path === '/questionnaire/questions') data = questions
      else if (path === '/questionnaire/submit') data = { success: true }
      else if (path === '/analysis/generate-analysis') {
        analysisRequests += 1
        savedAttempt = { id: request.postDataJSON().attemptId, status: 'saved' }
        data = { attempt: savedAttempt, analysis }
      }
      else if (path === '/users/me') data = { user }
      else if (path === '/users/profile') data = { profile: user }
      else if (path === '/orientation/callback') {
        if (request.method() === 'POST') {
          assert.ok(scenario.advisorSlots)
          advisorBookings.push(request.postDataJSON())
          return route.fulfill({ status: 201, json: { booking: advisorSlot } })
        }
        advisorReads += 1
        data = {
          booking: advisorBookings.length ? advisorSlot : null,
          slots: scenario.advisorSlots ? [advisorSlot] : [],
          canReusePhone: false
        }
      }
      else if (path === '/users/orientation-selection' && request.method() === 'PUT') {
        const { candidates, partnerPhone } = request.postDataJSON()
        likeRequests += 1
        assert.equal(partnerPhone, undefined)
        assert.ok(candidates.every((item) => item.attemptId === savedAttempt.id && item.confirmationPending && !item.sharingVersion))
        if (failNextLike) {
          failNextLike = false
          return route.fulfill({ status: 503, json: { error: 'Choix non enregistré.' } })
        }
        if (reviewed && likeRequests === 1) await firstLikePending
        latestSelection = candidates
        savedLikes.push(candidates.filter((item) => item.requestMoreInformation))
        if (scenario.name === 'unselected-partners' && likeRequests === 1) return route.abort()
        data = { message: 'Saved' }
      }
      else if (path === '/users/orientation-selection') {
        assert.equal(request.method(), 'POST')
        selectionRequests += 1
        if (scenario.selectionFailure && selectionRequests === 1) {
          return route.fulfill({ status: 503, json: {} })
        }
        const { candidates, partnerPhone } = request.postDataJSON()
        assert.equal(partnerPhone, undefined)
        latestSelection = candidates
        savedSelections.push(candidates)
        data = { message: 'Saved' }
      }
      else if (path === '/users/orientation-recommendations') {
        const { attemptId, candidates } = request.postDataJSON()
        assert.equal(attemptId, savedAttempt.id)
        recommendationRequests += 1
        if (scenario.snapshotFailure && recommendationRequests === 1) return route.fulfill({ status:503,json:{ error:'Snapshot save unavailable' } })
        savedRecommendations.push(candidates)
        data = { message: 'Saved' }
      }
      else if (path === '/users/profile/extra-info') {
        if (request.method() === 'GET') {
          const saved = latestSelection?.map((item) => {
            if (!scenario.refresh || !item.partner) return item
            const { raw, detail, partner, ...compact } = item
            return {
              ...compact, title: detail.title, subtitle: detail.subtitle, schoolName: raw.school_name,
              city: raw.city, highlight_in_results: raw.highlight_in_results
            }
          })
          return route.fulfill({ json: { entries: [
            ...(latestFeedback ? [{ question_id: 'orientation_results_feedback', answer_text: JSON.stringify(latestFeedback) }] : []),
            ...(saved ? [{ question_id: 'orientation_final_selection', answer_text: JSON.stringify(saved) }] : [])
          ] } })
        }
        const entries = request.postDataJSON()?.entries || []
        const feedback = entries.find((entry) => entry.question_id === 'orientation_results_feedback')
        if (feedback) latestFeedback = JSON.parse(feedback.answer_text)
        data = { message: 'Saved' }
      } else if (path === '/analysis/my-results') {
        resultsReads += 1
        data = { attempt: savedAttempt, results: { inscriptionResults: analysis } }
      }
      else if (path === '/ecoles/matched') {
        partnerRequests += 1
        await partnersReady
        if (scenario.partnerFailure && partnerRequests === 1) {
          return route.fulfill({ status: 503, json: { error: 'Partner matching unavailable' } })
        }
        data = { matched: hasPartners ? [...partners, ...extraPartners].map((entry) => ({ ...entry, match_score: scenario.partnerMatchScore ?? entry.match_score })) : [] }
      }
      else if (path === '/catalog/formations/search') {
        await catalogReady
        const params = new URL(request.url()).searchParams
        assert.equal(params.get('matching'), 'orientation')
        assert.equal(params.has('q'), false)
        catalogPages.push(Number(params.get('page')))
        if (scenario.catalogFailure) return route.fulfill({ status: 503, json: { error: 'La recherche de formations est temporairement indisponible.' } })
        if (scenario.refresh) {
          if (refreshCatalog === 'error') return route.fulfill({ status: 503, json: { error: 'Next catalog page unavailable' } })
          data = refreshCatalog === 'exhausted' ? { items: [formations[0], formations[8]], has_more: false } : refreshCatalog ? {
            items: [
              { ...formations[0], id: 1010, annee: '2099' },
              { ...formations[7], id: 1017, annee: '2099' },
              ...formations.slice(8, 10),
              formations[12]
            ], has_more: false
          } : { items: formations.slice(0, 8), has_more: true }
        } else if (reviewed) {
          const local = { etab_nom: 'Université exemple', commune: 'Paris', departement: 'Paris' }
          data = { items: [
            { ...local, id: 1, nmc: 'L1-Info', fl: ['L1 - Informatique'], nm: ['Licence - Informatique - Accès Santé (LAS)'] },
            { ...local, id: 2, nmc: 'L1-Droit', fl: ['L1 - Droit'], nm: ['Licence - Droit - Mineure informatique'] }
          ] }
        } else data = scenario.masterCoverage ? {
          items: [
            { id: 5604, nmc: 'ScPo', nm: ['Sciences Po - Instituts d’études politiques - Grade Master'], fl: ['Grade Master'], etab_nom: 'Établissement exemple', commune: 'Paris', departement: 'Paris' },
            { id: 3661, nmc: 'CMI-Info', nm: ['Cursus Master en Ingénierie - Informatique'], etab_nom: 'Université exemple', commune: 'Paris', departement: 'Paris' }
          ]
        } : { items: scenario.populated ? formations : [] }
        const profile = { formation_preferences: scenario.formationPreferences || ['bts'], study_location: 'near_home', department: '75' }
        data.notice = nationalSearchNotice(profile, data.items)
        data.items = nationalExplorerCards(data.items, { analysis, profile })
          .filter(({ score }) => score != null)
          .sort((a, b) => b.score - a.score)
          .map(({ raw, score, reason }) => ({ ...raw, match_score: score, match_reason: reason }))
        if (scenario.refresh) {
          data.items = data.items.map((row) => row.id <= 3
            ? { ...row, etab_nom: 'Lycée Exemple 1' }
            : { ...row, match_score: 78 })
        }
      } else {
        errors.push(`Unexpected API request: ${request.method()} ${path}`)
        return route.fulfill({ status: 404, json: { error: 'Unexpected fixture request' } })
      }
      return route.fulfill({ status: 200, json: data })
    })

    try {
      await openJourneyPage(page, '/orientation')
      const board = page.getByRole('navigation', { name: 'Dans ton bilan' })
      const portrait = page.locator('#bilan-portrait')
      const personality = page.locator('#bilan-analyse')
      const jobsSection = page.locator('#bilan-metiers')
      const formationsSection = page.locator('#bilan-formations')
      const body = page.locator('.orientation-results-content')
      const barLocator = page.locator('.orientation-results-actions')
      const advisor = page.getByRole('region', { name: 'Je t’accompagne pour en parler avec un conseiller ?' })
      const skipAdvisor = advisor.getByRole('button', { name: 'Continuer sans rendez-vous', exact: true })
      const returnFromAdvisor = async () => {
        await page.getByRole('button', { name: 'Retour au bilan', exact: true }).click()
        await expect(page).not.toHaveURL(advisorUrl)
        await expect(portrait).toBeVisible()
        await expect(advisor).toHaveCount(0)
        await expect(continueCta).toBeEnabled()
      }
      const scrollHint = page.locator('.results-scroll-hint')
      const continueCta = barLocator.getByRole('button', { name: 'Continuer', exact: true })
      const appCta = page.getByRole('button', { name: "Découvrir l'app", exact: true })
      await expect(board).toBeVisible()
      await expect(portrait).toBeVisible()
      await expect(portrait.getByRole('button', { name: /Partager mon profil|Partager le test/ })).toHaveCount(0)
      await expect(page.getByText('Retrouve ton profil et les pistes que tu peux explorer.', { exact: true })).toHaveCount(0)
      await expect(advisor).toHaveCount(0)
      await expect(jobsSection).toBeVisible()
      await expect(formationsSection.getByRole('progressbar')).toBeVisible()
      await expect(continueCta).toBeInViewport({ ratio: 1 })
      await expect(continueCta).toBeDisabled()
      await expect(appCta).toHaveCount(0)
      const feedback = page.getByRole('region', { name: 'Est-ce que ça te correspond, ça t’a plu ?' })
      await expect(feedback.getByRole('button', { name: 'Oui', exact: true })).toBeEnabled()
      await expect(feedback.getByRole('button', { name: 'Non', exact: true })).toBeEnabled()
      const testShare = page.getByRole('region', { name: 'Partage le test d’orientation', exact: true })
      await expect(testShare).toBeVisible()
      await expect(testShare.getByRole('button', { name: 'Partager le test', exact: true })).toBeVisible()
      if (scenario.refresh) {
        await feedback.getByRole('button', { name: 'Non', exact: true }).click()
        await expect(feedback.getByLabel('Pourquoi ?', { exact: true })).toBeVisible()
        await expect(feedback.getByRole('button', { name: 'Non', exact: true })).toHaveAttribute('aria-pressed', 'true')
        await expect(feedback.getByRole('button', { name: 'Envoyer', exact: true })).toBeDisabled()
        await feedback.getByLabel('Pourquoi ?', { exact: true }).fill('Les formations ne correspondent pas à mes réponses.')
        await feedback.getByRole('button', { name: 'Envoyer', exact: true }).click()
        await expect(feedback.getByRole('status')).toHaveText('Merci, ton retour est enregistré.')
        await expect(feedback.getByRole('button', { name: 'Non', exact: true })).toHaveAttribute('aria-pressed', 'true')
        assert.deepEqual(latestFeedback, {
          answer: 'no',
          reason: 'Les formations ne correspondent pas à mes réponses.',
          attemptId: savedAttempt.id
        })
      }
      if (scenario.viewport.width >= 1024) {
        await expect(scrollHint).toBeHidden()
        const bounds = await body.evaluate((content) => ({
          width: content.getBoundingClientRect().width,
          left: content.getBoundingClientRect().left,
          clientWidth: document.documentElement.clientWidth,
          topbarLeft: document.querySelector('.orientation-topbar').getBoundingClientRect().left,
          footerWidth: document.querySelector('.orientation-results-actions-inner').getBoundingClientRect().width
        }))
        assert.ok(Math.abs(bounds.width - bounds.clientWidth * .9) <= 1, 'The desktop results must use 90% of the screen.')
        assert.ok(Math.abs(bounds.left - bounds.clientWidth * .05) <= 1, 'The desktop results must be centered.')
        assert.ok(Math.abs(bounds.width - bounds.footerWidth) <= 1, 'Footer action alignment.')
        assert.ok(Math.abs(bounds.left - bounds.topbarLeft) <= 1, 'Topbar alignment.')
      } else if (scenario.name === 'mobile' || scenario.name === 'small-mobile') {
        await expect(scrollHint).toBeInViewport()
        await expect(scrollHint.locator('svg')).toHaveCSS('animation-name', scenario.reducedMotion ? 'none' : 'resultsScrollNudge')
        if (scenario.name === 'mobile') await page.screenshot({ path: join(output, 'bilan-scroll-mobile.png'), animations: 'disabled' })
        await page.evaluate(() => window.scrollTo({ top: 100, behavior: 'instant' }))
        await expect(scrollHint).toHaveCount(0)
      }
      if (scenario.name === 'desktop' || scenario.slowPartners) {
        await board.getByRole('link', { name: 'Profil' }).click()
        await expect(page).toHaveURL(`${base}/orientation#bilan-portrait`)
        await expect(personality.getByRole('heading', { name: 'Ton analyse de personnalité' })).toBeVisible()
        await expect(personality.locator('summary')).toHaveCount(0)
        const sections = await page.locator('.orientation-results-content > :is(#bilan-portrait, #bilan-formations, #bilan-analyse, #bilan-metiers)').evaluateAll((items) => items.map(({ id }) => id))
        assert.deepEqual(sections, ['bilan-portrait', 'bilan-formations', 'bilan-analyse', 'bilan-metiers'])
        if (analysis.personalitySummary) {
          await expect(portrait.locator('.persona-profile-lines li')).toHaveText(analysis.personalitySummary.slice(1))
          const expectedPersona = getPersonaBySlug(analysis.portrait.personaSlug)
          const poster = portrait.locator('.persona-card-poster')
          await expect(poster.getByRole('heading', { name: expectedPersona.name, exact: true })).toBeVisible()
          await expect(poster.getByText(analysis.personalitySummary[0], { exact: true })).toBeVisible()
          await expect(poster.locator('.persona-traits li')).toHaveText(analysis.portrait.strengths)
          await expect(poster.getByRole('heading', { name: 'À explorer', exact: true })).toHaveCount(0)
          assert.equal(await poster.evaluate((card) => card.style.getPropertyValue('--persona-poster-bg')), expectedPersona.avatar.bg)
          await expect(personality.locator('.orientation-personality-section h3')).toHaveText(PERSONALITY_SECTION_TITLES)
          const cardStyles = await page.locator('.orientation-results-content .bilan-card').evaluateAll((cards) => cards.map((card) => {
            const { borderRadius, borderTopWidth, boxShadow, paddingInlineStart } = getComputedStyle(card)
            return [borderRadius, borderTopWidth, boxShadow, paddingInlineStart]
          }))
          assert.equal(new Set(cardStyles.map(JSON.stringify)).size, 1, 'The main results cards must use the same framing.')
          await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
          await page.screenshot({ path: join(output, 'bilan-overview-desktop.png') })
        }
        await expect.poll(() => portrait.locator('img').evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true)
      }
      assert.equal(resultsReads, 0, 'The generation response should render the board directly.')
      const partnerCards = page.locator('.formation-lead-card[data-source="partner"]')
      // Sponsored results must never be revealed before the national catalog results.
      await expect.poll(() => partnerRequests).toBeGreaterThan(0)
      // The fixtures cannot respond until released; do not time out during earlier UI checks.
      const firstResponsePath = scenario.slowPartners ? '/api/catalog/formations/search' : '/api/ecoles/matched'
      const firstResponse = page.waitForResponse((response) => response.url().includes(firstResponsePath))
      if (scenario.slowPartners) {
        releaseCatalog()
      } else {
        releasePartners()
      }
      await (await firstResponse).finished()
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      await expect(page.locator('.formation-lead-card')).toHaveCount(0)
      await expect(page.getByRole('alert')).toHaveCount(0)
      await expect(continueCta).toBeDisabled()
      assert.equal(savedRecommendations.length, 0, 'No partial recommendations snapshot while either source is pending.')
      const remainingResponsePath = scenario.slowPartners ? '/api/ecoles/matched' : '/api/catalog/formations/search'
      const remainingResponse = page.waitForResponse((response) => response.url().includes(remainingResponsePath))
      releaseCatalog()
      releasePartners()
      await (await remainingResponse).finished()

      if (scenario.masterCoverage) {
        const cmi = page.locator('.formation-lead-card[data-source="national"]', { hasText: 'Cursus Master en Ingénierie - Informatique' })
        await expect(cmi).toBeVisible()
        await expect(cmi.locator('.formation-lead-score')).toBeVisible()
        await expect(cmi.getByRole('button', { name: /Pouce haut/ })).toHaveAttribute('aria-pressed', 'false')
        await expect(page.getByRole('region', { name: 'Parcours vers un master' })).toHaveCount(0)
        await expect(page.getByRole('link', { name: 'Explorer le parcours' })).toHaveCount(0)
      }

      if (scenario.partnerFailure) {
        await expect(page.getByRole('alert')).toContainText('Impossible de charger les formations partenaires')
        await expect(page.locator('.formation-lead-card[data-source="national"]')).toHaveCount(8)
        await expect(partnerCards).toHaveCount(0)
        await page.getByRole('button', { name: 'Réessayer les formations partenaires' }).click()
        await expect(page.getByRole('alert')).toHaveCount(0)
      }
      if (scenario.catalogFailure) {
        await expect(formationsSection.getByRole('alert')).toContainText('La recherche de formations est temporairement indisponible')
        await expect(formationsSection.getByText('Aucune formation ne correspond', { exact: false })).toHaveCount(0)
      }
      await expect(partnerCards).toHaveCount(partnerCount)
      if (scenario.formationPreferences?.includes('doctorat')) {
        await expect(page.getByText('Aucun doctorat correspondant', { exact: false })).toBeVisible()
        await expect(page.locator('.persona-portrait-grid')).toHaveCount(0)
      }
      await expect(barLocator.getByRole('button')).toHaveCount(1)
      if (scenario.snapshotFailure) {
        await expect(page.getByRole('alert')).toContainText('Impossible d’enregistrer les recommandations')
        await page.getByRole('button',{ name:'Réessayer l’enregistrement des recommandations',exact:true }).click()
        await expect(page.getByRole('alert')).toHaveCount(0)
      }

      const refreshCta = page.getByRole('button', { name: 'Proposer d’autres formations' })
      await expect(refreshCta).toHaveCount(1)
      await expect(continueCta).toBeEnabled()
      await expect(page.locator('.orientation-loading')).toHaveCount(0)
      await expect(page.locator('.formation-lead-card[data-source="national"]')).toHaveCount(nationalCount)
      for (const title of offTopicTitles) await expect(page.locator('.formation-lead-card', { hasText: title })).toHaveCount(0)
      await expect(partnerCards).toHaveCount(partnerCount)
      assert.deepEqual(catalogPages, [1], 'The first reveal is one ranked page, not a wave of topic queries')
      const cardSources = await page.locator('.formation-lead-card').evaluateAll((cards) => cards.map((card) => card.dataset.source))
      const nationalFirst = scenario.populated && (!hasPartners || ['national-best', 'equal-best'].includes(scenario.name))
      if (hasPartners) {
        assert.equal(cardSources.indexOf('partner'), nationalFirst ? 1 : 0)
        if (scenario.populated) assert.deepEqual(cardSources.slice(0, 6), Array(3).fill(
          nationalFirst ? ['national', 'partner'] : ['partner', 'national']
        ).flat())
        await expect(partnerCards.locator('.formation-lead-partner-label')).toHaveText(Array(partnerCount).fill('Notre recommandation'))
        await expect(partnerCards.first()).toHaveClass(/formation-lead-card-partner/)
        await expect(partnerCards.first()).toHaveCSS('box-shadow', /inset.*6px|6px.*inset/)
        await expect(partnerCards.filter({ hasText: 'BTS Commerce' })).not.toHaveClass(/formation-lead-card-partner/)
        if (scenario.name === 'national-best') {
          await expect(formationsSection.locator('.formation-lead-score').nth(0)).toHaveText('92%')
          await expect(formationsSection.locator('.formation-lead-score').nth(1)).toHaveText('78%')
        }
      }
      const likeButtons = formationsSection.locator('.formation-like')
      await expect(likeButtons).toHaveCount(nationalCount + partnerCount)
      await expect(formationsSection.getByRole('heading', { name: 'Nos recommandations de formations' })).toBeVisible()
      if (scenario.viewport.width >= 1440) {
        const row = await formationsSection.locator('.formation-lead-card').evaluateAll((cards) => cards.slice(0, 4).map((card) => card.getBoundingClientRect().top))
        assert.equal(new Set(row).size, 1, 'A wide screen must show four usable formation cards per row.')
      }
      if (scenario.name === 'mobile') {
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
        await page.screenshot({ path: join(output, 'bilan-overview-mobile.png') })
        await personality.screenshot({ path: join(output, 'bilan-analysis-mobile.png') })
      }
      if (scenario.name === 'mobile' || scenario.name === 'small-mobile') {
        const tutorial = formationsSection.locator('.formation-like-hint')
        await tutorial.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await expect(tutorial).toHaveClass(/is-playing/)
        await expect(tutorial.getByRole('button')).toHaveCount(0)
        const hand = tutorial.locator('.formation-demo-hand')
        const validation = tutorial.locator('.formation-demo-pill--validated')
        if (scenario.reducedMotion) {
          await expect(hand).toHaveCSS('animation-name', 'none')
          await expect(validation).toBeHidden()
        } else {
          await expect(hand).toHaveCSS('animation-name', 'formationDemoTap')
          // Screenshots above can scroll the one-shot tutorial into view before this assertion.
          const seekValidation = (fraction) => validation.evaluate((element, time) => {
            const animation = element.getAnimations()[0]
            animation.pause()
            animation.currentTime = animation.effect.getComputedTiming().duration * time
          }, fraction)
          await seekValidation(0)
          await expect(validation).toBeHidden()
          await seekValidation(0.5)
          await expect(validation).toBeVisible()
          await seekValidation(1)
          await expect(validation).toBeHidden()
        }
      }
      await expect(formationsSection.locator('.formation-like[aria-pressed="true"]')).toHaveCount(0)
      const recommendationCount = nationalCount + partnerCount
      await expect.poll(() => savedRecommendations.at(-1)?.length || 0).toBe(recommendationCount)
      assert.deepEqual((savedRecommendations.at(-1) || []).map((item) => item.partner ? 'partner' : 'national'), cardSources)
      assert.ok((savedRecommendations.at(-1) || []).every((item) => !Object.hasOwn(item,'requestMoreInformation')),'A displayed recommendation does not represent a choice or a request for information.')
      assert.equal(savedSelections.length,0,'Displayed recommendations must be recorded before continuation, separately from choices.')
      assert.equal(likeRequests, 0, 'Displayed recommendations are recorded without a vote.')
      const bestBadge = page.getByText('Là où tu peux exceller', { exact: true })
      await expect(bestBadge).toHaveCount(scenario.populated || hasPartners ? 1 : 0)
      if (scenario.populated || hasPartners) {
        const bestCard = page.locator('.formation-lead-card').filter({ has: bestBadge })
        const bestScore = Number((await bestCard.locator('.formation-lead-score').textContent()).replace('%', ''))
        const allScores = await page.locator('.formation-lead-score').allTextContents()
        assert.equal(bestScore, Math.max(...allScores.map((score) => Number(score.replace('%', '')))))
        await expect(bestCard).toHaveAttribute('data-source', nationalFirst ? 'national' : 'partner')
        await expect(formationsSection.locator('.formation-lead-card').first()).toContainText('Là où tu peux exceller')
      }
      const currentNational = formationsSection.locator('.formation-current-offers .formation-lead-card[data-source="national"]')
      const nationalLikes = currentNational.locator('.formation-like')
      if (reviewed) {
        await expect(portrait.locator('.persona-profile-name')).toHaveText('Profil polyvalent')
        await expect(portrait.locator('.persona-traits, .persona-domain-list')).toHaveCount(0)
        await expect(currentNational).toContainText('Licence - Informatique')
        await expect(currentNational).toContainText(`En lien avec : ${evidence.signalLabel}`)
        await expect(jobsSection).toContainText(`En lien avec : ${evidence.signalLabel}`)
        await expect(jobsSection).toContainText(`Piste d’études : ${reviewedJob.training}`)
        await expect(jobsSection).not.toContainText('%')
        await nationalLikes.last().click()
        await expect.poll(() => likeRequests).toBe(1)
        await nationalLikes.last().click()
        await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'false')
        await expect(barLocator.getByRole('button')).toBeDisabled()
        assert.equal(likeRequests, 1, 'The unlike must wait for the first write to finish.')
        releaseFirstLike()
        await expect(continueCta).toBeEnabled()
        assert.deepEqual(savedLikes.map((items) => items.length), [1, 0])
      }
      if (scenario.populated) {
        await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'false')
        await nationalLikes.last().click()
        if (scenario.name === 'mobile') {
          await expect(barLocator.getByRole('alert')).toContainText('Choix non enregistré.')
          await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'false')
          await barLocator.getByRole('button', { name: 'Réessayer', exact: true }).click()
          await expect(barLocator.getByRole('alert')).toHaveCount(0)
        }
        await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'true')
        if (scenario.name === 'small-mobile') {
          await expect(nationalLikes.last().locator('svg')).toHaveCSS('animation-name', 'none')
        }
      }
      if (selectPartners) {
        for (const button of await partnerCards.locator('.formation-like').all()) await button.click()
      }
      const draftCount = Number(scenario.populated) + (selectPartners ? partnerCount : 0)
      await expect(continueCta).toBeEnabled()
      assert.equal(selectionRequests, 0, 'Likes must not confirm the phone step or the final selection.')
      assert.equal(savedLikes.at(-1)?.length || 0, draftCount, 'All hearts are saved before continuing.')
      if (selectPartners) assert.deepEqual(savedLikes.at(-1).filter((item) => item.sourceTable === 'ecoles_partenaires').map((item) => item.rawId), expectedPartnerIds)
      if (scenario.name === 'unselected-partners') {
        await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'true')
        assert.equal(likeRequests, 1, 'A lost acknowledgement should be recovered without a second write.')
      }
      if (scenario.name === 'partners-only') {
        await page.evaluate(() => {
          const attempt = JSON.parse(localStorage.getItem('orientation_attempt'))
          localStorage.setItem('orientation_attempt', JSON.stringify({ ...attempt, hasSelection: false }))
          localStorage.removeItem('orientation_final_selection')
          sessionStorage.removeItem('orientation_result_session')
        })
        await openJourneyPage(page)
        await expect(formationsSection.locator('.formation-like[aria-pressed="true"]')).toHaveCount(draftCount)
        await expect(continueCta).toBeEnabled()
        assert.equal(analysisRequests, 1)
        assert.equal(likeRequests, draftCount, 'Restoring a like must not notify the school again.')
      }
      await expect(barLocator.locator('.orientation-results-actions-inner')).toHaveText('Continuer')
      await expect(barLocator.getByRole('button')).toHaveCount(1)
      await expect(barLocator.getByRole('link')).toHaveCount(0)
      assert.equal(advisorReads, 0, 'No appointment data before the saved selection.')
      await expect(formationsSection.getByText(/Les écoles choisies reçoivent tes coordonnées/)).toHaveCount(0)
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await expect(continueCta).toBeInViewport({ ratio: 1 })
      const barAtTop = await barLocator.boundingBox()
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
      await expect(continueCta).toBeInViewport({ ratio: 1 })
      const lastContent = await jobsSection.boundingBox()
      const bar = await barLocator.boundingBox()
      assert.ok(Math.abs(barAtTop.y - bar.y) <= 1, 'The next-step bar moved during scrolling.')
      assert.ok(lastContent.y + lastContent.height <= bar.y, 'The selection bar obscures the last result.')
      if (scenario.viewport.width === 320) assert.ok(bar.height <= 160, `The mobile selection bar is too tall: ${bar.height}px.`)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Horizontal overflow.')
      await page.screenshot({ path: join(output, `${scenario.name}.png`) })
      if (scenario.populated || hasPartners) {
        await page.locator('.formation-lead-card').filter({ has: bestBadge }).screenshot({ path: join(output, `${scenario.name}-best-match.png`) })
      }
      await formationsSection.evaluate((section) => {
        window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY - 90, behavior: 'instant' })
      })
      const submit = continueCta
      if (scenario.selectionFailure) {
        await submit.evaluate((button) => { button.click(); button.click() })
        await expect(barLocator.getByRole('alert')).toContainText('Tes choix n’ont pas pu être enregistrés')
        assert.equal(selectionRequests, 1, 'Double-clicking must not duplicate the save.')
        assert.equal(savedSelections.length, 0)
        assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('orientation_final_selection'))), latestSelection)
        await expect(appCta).toHaveCount(0)
        await expect(advisor).toHaveCount(0)
        await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'true')
        await barLocator.getByRole('button', { name: 'Réessayer', exact: true }).focus()
        await page.keyboard.press('Enter')
      } else {
        await submit.click()
      }
      await expect(page).toHaveURL(advisorUrl)
      await expect(skipAdvisor).toBeVisible()
      await expect(advisor.getByRole('heading', { level: 1 })).toBeFocused()
      await expect(advisor.getByRole('heading', { level: 1 })).toBeInViewport()
      await expect(portrait).toBeHidden()
      await expect(jobsSection).toBeHidden()
      await expect(barLocator).toBeHidden()
      await expect(advisor.locator('input[type=tel]')).toHaveCount(0)
      await expect.poll(() => advisorReads).toBe(1)
      if (scenario.advisorSlots) {
        await advisor.getByLabel('Jour', { exact: true }).selectOption({ index: 1 })
        await advisor.getByLabel('Heure de Paris', { exact: true }).selectOption(advisorSlot.id)
        const advisorPhone = advisor.getByLabel('Ton numéro pour l’appel avec Zélia')
        await expect(advisorPhone).toBeVisible()
        await expect(advisor.getByText('Il ne sera pas transmis aux écoles.', { exact: false })).toBeVisible()
        await advisorPhone.fill('abc')
        await advisor.getByRole('button', { name: 'Confirmer le rendez-vous' }).click()
        await expect(advisor.getByRole('alert')).toContainText('numéro de téléphone valide')
        assert.deepEqual(advisorBookings, [])
        await advisorPhone.fill(' 07 11 22 33 44 ')
        await advisor.getByRole('button', { name: 'Confirmer le rendez-vous' }).click()
        await expect(advisor.getByRole('status')).toContainText('Un conseiller Zélia t’appellera')
        assert.deepEqual(advisorBookings, [{ slotId: advisorSlot.id, phone: '07 11 22 33 44' }])
        assert.equal(selectionRequests, 1)
        await expect(appCta).toBeEnabled()
        await page.screenshot({ path: join(output, 'advisor-booked-mobile.png') })
      } else if (scenario.name === 'mobile' || scenario.name === 'desktop' || scenario.name === 'small-mobile') {
        await expect(advisor.getByRole('status')).toContainText('Aucun créneau')
        await page.screenshot({ path: join(output, `${scenario.name}-advisor-step.png`) })
      }
      if (scenario.name === 'desktop') {
        await openJourneyPage(page)
        await expect(page).toHaveURL(advisorUrl)
        await expect(skipAdvisor).toBeEnabled()
        await expect(portrait).toBeHidden()
        assert.equal(analysisRequests, 1, 'Reopening the same result must not generate a new analysis.')
        assert.equal(resultsReads, 1)
        assert.equal(selectionRequests, 1)
        await page.goBack()
        await expect(page).not.toHaveURL(advisorUrl)
        await expect(portrait).toBeVisible()
        await expect(advisor).toHaveCount(0)
      } else {
        await returnFromAdvisor()
      }
      await expect(portrait).toBeVisible()
      await expect(jobsSection).toBeVisible()
      await expect(likeButtons).toHaveCount(nationalCount + partnerCount)
      const jobItems = page.locator('.metier-reveal-item')
      await expect(jobItems).toHaveCount(jobFixtures.length)
      assert.deepEqual(await jobItems.locator('strong').allTextContents(), expectedJobCards.map((job) => job.title))
      await expect(jobItems.getByRole('button')).toHaveCount(0)
      await expect(jobItems.getByRole('link')).toHaveCount(0)
      if (jobFixtures.length) {
        await expect(page.getByRole('region', { name: 'Tes pistes' }).getByRole('list')).toBeVisible()
        await expect(page.locator('.metier-reveal-count')).toHaveText(`${jobFixtures.length} métier${jobFixtures.length > 1 ? 's' : ''}`)
        for (const [index, job] of expectedJobCards.entries()) {
          const skills = jobItems.nth(index).locator('.metier-reveal-skills')
          if (job.skills.length) await expect(skills).toHaveText(`Compétences : ${job.skills.slice(0, 2).join(' · ')}`)
          else await expect(skills).toHaveCount(0)
        }
        const layout = await jobItems.evaluateAll((items) => items.map((item) => {
          const box = item.getBoundingClientRect()
          const title = item.querySelector('strong')
          const titleBox = title.getBoundingClientRect()
          const skills = item.querySelector('.metier-reveal-skills')
          return {
            x: box.x, y: box.y, width: box.width, height: box.height,
            titleLeft: titleBox.left - box.left, titleRight: titleBox.right,
            titleFits: title.scrollWidth <= title.clientWidth + 1,
            skillsFit: !skills || skills.scrollWidth <= skills.clientWidth + 1
          }
        }))
        for (const card of layout) {
          assert.ok(card.titleFits && card.skillsFit, 'Job titles and skills must wrap without clipping.')
          assert.ok(card.titleLeft > 0 && card.titleRight <= card.x + card.width + 1, 'Job content must stay inside its card.')
          assert.ok(Math.abs(card.titleLeft - layout[0].titleLeft) <= 1, 'Job titles must align.')
        }
        const gridWidth = await page.locator('.metier-reveal-list').evaluate((list) => list.clientWidth)
        const gridGap = scenario.viewport.width <= 520 ? 8 : 12
        const columns = scenario.viewport.width >= 1024 ? 3 : scenario.viewport.width > 640 ? 2 : 1
        if (columns > 1 && layout.length > 1) {
          for (let index = 0; index + 1 < layout.length - (layout.length % columns === 1 ? 1 : 0); index++) {
            if (index % columns === columns - 1) continue
            assert.ok(Math.abs(layout[index].y - layout[index + 1].y) <= 1 && Math.abs(layout[index].height - layout[index + 1].height) <= 1, 'Job cards must align in each row.')
          }
          if (layout.length % columns === 1) assert.ok(Math.abs(layout.at(-1).width - gridWidth) <= gridGap, 'An unpaired job must fill the last row.')
        } else {
          assert.ok(layout.every((card) => Math.abs(card.x - layout[0].x) <= 1 && Math.abs(card.width - layout[0].width) <= 1), 'Mobile job cards must form one aligned column.')
        }
      } else {
        await expect(page.getByText('Pas de métier précis proposé pour le moment.', { exact: false })).toBeVisible()
        await expect(page.locator('.metier-reveal-count')).toHaveCount(0)
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Job reveal horizontal overflow.')
      if (['desktop', 'mobile', 'small-mobile', 'jobs-long-desktop', 'jobs-long-tablet', 'jobs-long-mobile', 'jobs-empty'].includes(scenario.name)) {
        await page.locator('.metier-reveal-card').screenshot({ path: join(output, `${scenario.name}-jobs.png`) })
      }
      const formationCount = nationalCount + partnerCount
      await expect.poll(() => savedSelections.length).toBe(1)
      assert.equal(selectionRequests, scenario.selectionFailure ? 2 : 1)
      if (scenario.populated) {
        const nationalSaved = savedSelections[0].filter((entry) => entry.sourceTable === 'formation_france')
        assert.equal(nationalSaved.length, nationalCount)
        if (scenario.masterCoverage) {
          assert.ok(nationalSaved.some((entry) => String(entry.rawId) === '3661'), 'CMI selection must be saved with the other national formations')
        }
        assert.ok(nationalSaved.slice(0, -1).every((entry) => !entry.requestMoreInformation))
        assert.equal(nationalSaved.at(-1).requestMoreInformation, true)
      }
      if (formationCount) {
        const savedFormations = savedSelections[0].filter((entry) => entry.type === 'formation')
        assert.equal(savedFormations.length, formationCount)
        const partnerSaved = savedFormations.filter((entry) => entry.sourceTable === 'ecoles_partenaires')
        assert.equal(partnerSaved.length, partnerCount)
        assert.deepEqual(partnerSaved.map((entry) => entry.rawId), hasPartners ? expectedPartnerIds : [])
        assert.ok(partnerSaved.every((entry) => entry.requestMoreInformation === selectPartners && entry.partner && entry.detail.title === entry.raw.formation_name))
      }
      const finalSelection = savedSelections[0]
      assert.equal(finalSelection.length, formationCount + expectedJobCards.length)
      assert.equal(finalSelection.filter((entry) => entry.requestMoreInformation).length, draftCount)
      assert.ok(finalSelection.every((entry) => entry.requestMoreInformation ? entry.sharingVersion === 'orientation-dossier-v1' : entry.sharingVersion == null))
      const savedJobs = finalSelection.filter((entry) => entry.type === 'metier')
      assert.ok(savedJobs.every((entry) => entry.matchScore == null), 'Jobs have no catalogue score.')
      assert.deepEqual(savedJobs.map((entry) => entry.title), expectedJobCards.map((job) => job.title))
      assert.deepEqual(savedJobs.map((entry) => entry.raw.skills), expectedJobCards.map((job) => job.skills))
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('orientation_final_selection'))), finalSelection)
      if (scenario.name === 'desktop') {
        await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'true')
        await continueCta.click()
        await expect(skipAdvisor).toBeEnabled()
        assert.equal(selectionRequests, 1)
        await returnFromAdvisor()
        failNextLike = true
        await nationalLikes.last().click()
        await expect(barLocator.getByRole('alert')).toContainText('Choix non enregistré.')
        await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'true')
        assert.equal(latestSelection.filter((item) => item.requestMoreInformation).length, draftCount)
        await barLocator.getByRole('button', { name: 'Réessayer', exact: true }).click()
        await expect(nationalLikes.last()).toHaveAttribute('aria-pressed', 'false')
        await expect(advisor).toHaveCount(0)
        await expect(continueCta).toBeEnabled()
        assert.equal(selectionRequests, 1, 'Changing a saved heart does not confirm partner contact again.')
        assert.equal(savedLikes.at(-1).length, draftCount - 1, 'Unliking takes effect without continuing.')
        assert.ok(savedLikes.at(-1).every((item) => item.sourceTable === 'ecoles_partenaires'))
        await continueCta.click()
        await expect(skipAdvisor).toBeEnabled()
        assert.equal(selectionRequests, 2)
        assert.equal(savedSelections[1].filter((entry) => entry.requestMoreInformation).length, draftCount - 1)
      }
      if (scenario.refresh) {
        const originalNational = await currentNational.locator('.formation-lead-head strong').allTextContents()
        await expect(currentNational.locator('.formation-lead-score')).toHaveText(['92%', '92%', '92%', '78%', '78%', '78%', '78%', '78%'])
        refreshCatalog = 'error'
        await refreshCta.click()
        await expect(formationsSection.getByRole('alert')).toContainText('Impossible de chercher de nouvelles formations')
        assert.deepEqual(await currentNational.locator('.formation-lead-head strong').allTextContents(), originalNational)
        refreshCatalog = 'more'
        await refreshCta.click()
        await expect(formationsSection.getByText('Voici de nouvelles pistes.')).toBeVisible()
        assert.deepEqual(catalogPages, [1, 2, 2], 'The failed continuation retries the same ranked page')
        const newNational = currentNational.locator('.formation-lead-head strong')
        await expect(newNational).toHaveText(['BTS Maintenance 9', 'BTS Maintenance 10'])
        await expect.poll(() => savedRecommendations.at(-1).filter(({ rawId }) => ['9', '10'].includes(String(rawId))).length).toBe(2)
        await expect(currentNational.locator('.formation-lead-score')).toHaveText(['78%', '78%'])
        await expect(formationsSection.locator('.formation-current-offers .formation-lead-card[data-source="partner"]')).toHaveCount(1)
        const retained = formationsSection.getByRole('region', { name: 'Tes choix précédents' })
        await expect(formationsSection.getByRole('heading', { name: 'Autres formations à explorer' })).toBeFocused()
        await expect(retained.locator('.formation-lead-card')).toHaveCount(draftCount)
        await expect(retained.locator('.formation-lead-card[data-source="partner"]')).toHaveCount(partnerCount)
        await expect(retained.locator('[aria-pressed="true"]')).toHaveCount(draftCount)
        await expect(retained.getByText(originalNational.at(-1), { exact: true })).toBeVisible()
        const savedLike = retained.getByRole('button', { name: `Pouce haut : ${originalNational.at(-1)}` })
        await savedLike.click()
        await expect(savedLike).toHaveAttribute('aria-pressed', 'false')
        await savedLike.click()
        await expect(savedLike).toHaveAttribute('aria-pressed', 'true')
        assert.equal(analysisRequests, 1, 'Renewing catalogue offers must not regenerate the personality analysis.')
        assert.equal(selectionRequests, 1, 'Renewing suggestions must not submit school requests.')
        await nationalLikes.first().click()
        await expect(continueCta).toBeEnabled()
        refreshCatalog = 'exhausted'
        for (let attempt = 0; attempt < 12 && await refreshCta.isEnabled(); attempt++) {
          await refreshCta.click()
          await expect(formationsSection.getByText('Recherche de nouvelles pistes…')).toHaveCount(0)
        }
        await expect(formationsSection.getByText('Aucune autre formation trouvée avec tes critères.')).toBeVisible()
        await expect(newNational).toHaveText(['BTS Maintenance 9', 'BTS Maintenance 10'])
        await continueCta.click()
        await expect(skipAdvisor).toBeEnabled()
        assert.ok(savedSelections[1].some((entry) => String(entry.rawId) === '9' && entry.requestMoreInformation))
        assert.equal(savedSelections[1].filter((entry) => entry.requestMoreInformation).length, draftCount + 1)
        refreshCatalog = ''
        await openJourneyPage(page)
        await expect(skipAdvisor).toBeEnabled()
        await returnFromAdvisor()
        await expect(retained.getByRole('button', { name: /Pouce haut : BTS Maintenance 9/ })).toBeVisible()
        const dismissPrevious = currentNational.last().getByRole('button', { name: /Pouce bas/ })
        const dismissedLabel = await dismissPrevious.getAttribute('aria-label')
        await dismissPrevious.click()
        await expect(continueCta).toBeEnabled()
        await openJourneyPage(page, '/orientation')
        await expect(currentNational).toHaveCount(nationalCount - 1)
        await expect(formationsSection.getByRole('button', { name: dismissedLabel, exact: true })).toHaveCount(0)
        await openJourneyPage(page, '/app/results')
        const savedFeedback = page.getByRole('region', { name: 'Est-ce que ça te correspond, ça t’a plu ?' })
        await expect(savedFeedback.getByRole('button', { name: 'Non', exact: true })).toHaveAttribute('aria-pressed', 'true')
        await expect(savedFeedback.getByRole('status')).toHaveText('Merci, ton retour est enregistré.')
        await expect(page.locator('.persona-profile-lines li')).toHaveText(analysis.personalitySummary.slice(1))
        await expect(page.getByRole('heading', { name: 'À explorer', exact: true })).toHaveCount(0)
        await expect(page.getByRole('region', { name: 'Tes formations validées' }).getByText('BTS Maintenance 9', { exact: true })).toBeVisible()
        await expect(page.getByText('BTS Maintenance 10', { exact: true })).toHaveCount(0)
        const partnerChoices = page.locator('.results-selection-card.is-formation').filter({ hasText: 'Formation partenaire' })
        await expect(partnerChoices.locator('h3')).toHaveText(['BTS Gestion', 'BTS Tourisme', 'BTS Commerce'])
        await expect(partnerChoices.first()).toHaveClass(/is-partner/)
        await expect(partnerChoices.last()).not.toHaveClass(/is-partner/)
        await expect(page.locator('.orientation-personality-section h3')).toHaveText(PERSONALITY_SECTION_TITLES)
      }
      if (reviewed) {
        assert.ok(finalSelection.every((entry) => entry.matchReason === evidence.signalLabel))
        await openJourneyPage(page, '/app/results')
        await expect(page.locator('.results-selection-card.is-formation')).toContainText(evidence.signalLabel)
        const reviewedJobCards = page.locator('.results-selection-card.is-metier')
        await expect(reviewedJobCards).toHaveCount(3)
        for (const job of reviewedJobs) {
          await expect(reviewedJobCards.filter({ hasText: job.title })).toContainText(evidence.signalLabel)
          await expect(reviewedJobCards.filter({ hasText: job.title })).toContainText(job.training)
        }
        assert.equal(analysisRequests, 1)
      }
      if (scenario.name === 'jobs-legacy') {
        await context.route('**/api/analysis/my-results?*', (route) => route.fulfill({ json: {
          results: { inscriptionResults: { ...analysis, personalityType: 'Le Créateur', studyRecommendations: ['BTS Photographie'] } }
        } }))
        await openJourneyPage(page, '/app/results')
        await expect(page.locator('.orientation-personality-section p')).toHaveText([analysis.personalityAnalysis])
        await expect(page.locator('.persona-profile-name')).toHaveText('Le Créateur')
        await expect(page.locator('.persona-domain-list, .persona-traits')).toHaveCount(0)
        const study = page.locator('.results-basic-card').filter({ has: page.getByRole('heading', { name: 'BTS Photographie' }) })
        await expect(study).toBeVisible()
        await expect(study.locator('p')).toHaveCount(0)
        assert.equal(analysisRequests, 1, 'Reading an old result must not regenerate it.')
      }
      if (scenario.name === 'jobs-empty') {
        assert.deepEqual(finalSelection, [])
        await page.evaluate(() => {
          localStorage.setItem('orientation_final_selection', JSON.stringify([{ id: 'old', type: 'formation', title: 'Ancienne sélection locale' }]))
        })
        await openJourneyPage(page, '/app/results')
        await expect(page.getByRole('region', { name: 'Ton analyse de personnalité' }).getByText(analysis.personalityAnalysis, { exact: true })).toBeVisible()
        await expect(page.getByText('Ancienne sélection locale')).toHaveCount(0)
      }
      assert.deepEqual(errors, [])
      console.log(`${scenario.name}: open results, relevant formations, explicit requests and persistent choices verified.`)
    } catch (error) {
      await page.screenshot({ path: join(output, `${scenario.name}-failure.png`) })
      throw error
    } finally {
      releaseFirstLike()
      releaseCatalog()
      releasePartners()
      await context.close()
    }
  }
  console.log(`Screenshots: ${output}`)
} finally {
  await browser.close()
}
