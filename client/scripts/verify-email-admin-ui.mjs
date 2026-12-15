import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { assertSharedUX } from './fixtures/assert-shared-ux.mjs'

const base = process.env.BACKOFFICE_TEST_URL || 'http://127.0.0.1:5187'
const admin = { id: '11111111-1111-4111-8111-111111111111', email: 'admin@zelia.test' }
const session = {
  access_token: 'fixture-email-studio-token',
  refresh_token: 'fixture-email-studio-refresh',
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  expires_in: 3600,
  token_type: 'bearer',
  user: admin
}
const templateIds = {
  welcome: '10000000-0000-4000-8000-000000000001',
  selection: '10000000-0000-4000-8000-000000000002',
  school: '10000000-0000-4000-8000-000000000003',
  simple: '10000000-0000-4000-8000-000000000004'
}
const templates = [
  { id: templateIds.welcome, name: 'Bienvenue Zélia', description: 'Email après inscription.', renderer: 'welcome', subject: 'Bienvenue sur Zélia 👋', preheader: 'Ton espace est prêt.', introText: 'Merci de nous avoir rejoint.', ctaLabel: 'Découvrir mon espace', content: { badge: 'Mon espace Zélia', headline: 'Bienvenue sur Zélia.', cardText: 'Ton espace est prêt.', closingText: '', unsubscribeText: 'Ne plus recevoir ces emails ?', footerNote: 'Email Zélia.' } },
  { id: templateIds.selection, name: 'Récapitulatif formations', description: 'Formations retenues.', renderer: 'selection_recap', subject: 'Tes formations retenues', preheader: 'Retrouve tes choix.', introText: 'Voici tes formations.', ctaLabel: 'Revoir mes formations', content: { badge: 'Tes choix', headline: 'Tes formations sont bien retenues.', selectionsHeading: 'Tes formations', partnersHeading: 'Deux partenaires', singlePartnerHeading: 'Un partenaire', linkLabel: 'Voir', closingText: '', unsubscribeText: 'Se désinscrire ?', footerNote: 'Email Zélia.' } },
  { id: templateIds.school, name: 'Invitation école', description: 'Signal d’intérêt privé.', renderer: 'school_lead_invite', subject: 'Un élève s’intéresse à votre établissement', preheader: 'Nouveau signal.', introText: 'Un élève a retenu une formation.', ctaLabel: 'Créer mon espace', content: { badge: 'Nouveau signal', headline: 'Un élève s’intéresse à {{schoolName}}', privacyText: 'Les coordonnées restent privées.', unsubscribeText: 'Ne plus recevoir ces notifications ?', footerNote: 'Email Zélia.' } },
  { id: templateIds.simple, name: 'Message simple', description: 'Email libre pour un envoi ponctuel.', renderer: 'simple', subject: 'Message de Zélia', preheader: 'Une information Zélia.', introText: 'Bonjour,', ctaLabel: 'Découvrir Zélia', content: { badge: 'Message Zélia', headline: 'Un message pour toi', body: 'Écris ici le contenu principal.', closingText: 'À bientôt.', unsubscribeText: 'Se désinscrire ?', footerNote: 'Email Zélia.' } }
]
const automations = [
  { id: 'welcome', name: 'Bienvenue après inscription', description: 'Email après création du compte.', enabled: false, delayMinutes: 30, sendWindowStart: '08:00', sendWindowEnd: '20:00', timezone: 'Europe/Paris', triggerType: 'user_registered', templateId: templateIds.welcome, templateName: templates[0].name, renderer: 'welcome', workflow: { version: 1, steps: [] }, isSystem: true, scheduled: 0, sent: 0, failed: 0, skipped: 0 },
  { id: 'selection_recap', name: 'Rappel des formations', description: 'Email après confirmation.', enabled: false, delayMinutes: 60, sendWindowStart: '08:00', sendWindowEnd: '20:00', timezone: 'Europe/Paris', triggerType: 'selection_confirmed', templateId: templateIds.selection, templateName: templates[1].name, renderer: 'selection_recap', workflow: { version: 1, steps: [] }, isSystem: true, scheduled: 0, sent: 0, failed: 0, skipped: 0 },
  { id: 'school_lead_invite', name: 'Notification école', description: 'Email à l’établissement national.', enabled: false, delayMinutes: 15, sendWindowStart: '09:00', sendWindowEnd: '18:00', timezone: 'Europe/Paris', triggerType: 'school_selection', templateId: templateIds.school, templateName: templates[2].name, renderer: 'school_lead_invite', workflow: { version: 1, steps: [] }, isSystem: true, scheduled: 0, sent: 0, failed: 0, skipped: 0 },
  { id: 'custom-manual', name: 'Mon envoi manuel', description: 'Flux créé dans le studio.', enabled: false, delayMinutes: 0, sendWindowStart: '08:00', sendWindowEnd: '20:00', timezone: 'Europe/Paris', triggerType: 'manual', templateId: templateIds.simple, templateName: templates[3].name, renderer: 'simple', workflow: { version: 1, steps: [] }, isSystem: false, scheduled: 0, sent: 0, failed: 0, skipped: 0 }
]

const preview = (form = {}) => ({
  subject: form.subject || 'Aperçu email',
  text: form.content?.body || 'Aperçu',
  html: `<!doctype html><html><body style="margin:0;background:#fffbf7;font-family:Arial;color:#15151b"><main style="max-width:520px;margin:24px auto;padding:28px;background:#fff;border:2px solid #25252c;border-radius:20px;box-shadow:6px 6px 0 #15151b"><div style=\"display:inline-block;padding:6px 12px;background:#c1ff72;border:2px solid #15151b;border-radius:999px\">${form.content?.badge || 'MESSAGE ZÉLIA'}</div><h1>${form.content?.headline || 'Aperçu du mail'}</h1><p>${form.content?.body || form.intro_text || 'Contenu éditable.'}</p><button style=\"background:#c1ff72;border:2px solid #15151b;border-radius:999px;padding:12px 20px\">${form.cta_label || 'Découvrir Zélia'}</button></main></body></html>`
})

async function prepare(viewport) {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  const mutations = []
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await context.addInitScript(({ session }) => {
    if (window.top !== window) return
    sessionStorage.setItem('sb-zelia-admin-auth-token', JSON.stringify(session))
  }, { session })
  await context.route('**/auth/v1/**', (route) => route.fulfill({ json: route.request().url().includes('/token') ? session : {} }))
  await context.route('**/api/admin/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^.*\/api\/admin/, '')
    if (path === '/me') return route.fulfill({ json: { user: admin } })
    if (path === '/email/overview') return route.fulfill({ json: {
      automations,
      templates,
      metrics: { scheduled: 0, sent: 0, failed: 0, clicked: 0, unsubscribed: 0 },
      provider: { configured: true, missing: [], sender: { name: 'Zélia', email: 'orientation@zelia.test' } }
    } })
    if (path === '/email/templates') {
      if (request.method() === 'POST') {
        const body = request.postDataJSON()
        mutations.push({ path, method: 'POST', body })
        const item = { id: 'new-template', ...body }
        templates.push(item)
        return route.fulfill({ status: 201, json: { template: item } })
      }
      return route.fulfill({ json: { items: templates } })
    }
    if (path === '/email/templates/preview') return route.fulfill({ json: preview(request.postDataJSON()) })
    if (/^\/email\/templates\/[^/]+$/.test(path)) {
      const id = path.split('/').at(-1)
      const item = templates.find((template) => template.id === id)
      if (request.method() === 'PATCH') {
        const body = request.postDataJSON()
        mutations.push({ path, method: 'PATCH', body })
        Object.assign(item, body)
        return route.fulfill({ json: { template: item } })
      }
      return route.fulfill({ json: { template: item } })
    }
    if (/^\/email\/templates\/(?:preview|[^/]+\/preview)$/.test(path)) {
      return route.fulfill({ json: preview(request.postDataJSON()) })
    }
    if (path === '/email/automations' && request.method() === 'POST') {
      const body = request.postDataJSON()
      mutations.push({ path, method: 'POST', body })
      return route.fulfill({ status: 201, json: { automation: { id: 'new-automation', enabled: false, ...body } } })
    }
    if (/^\/email\/automations\/[^/]+$/.test(path)) {
      const id = path.split('/').at(-1)
      const item = automations.find((automation) => automation.id === id)
      if (request.method() === 'PATCH') {
        const body = request.postDataJSON()
        mutations.push({ path, method: 'PATCH', body })
        Object.assign(item, body)
        return route.fulfill({ json: { automation: item } })
      }
      return route.fulfill({ json: { automation: item } })
    }
    if (path.endsWith('/manual-preview')) {
      const { body } = request.postDataJSON()
      return route.fulfill({ json: { ...preview({ content: { body } }), version: '2026-12-01T08:00:00Z', templateId: templateIds.simple, enabled: false } })
    }
    if (path === '/email/scheduled') return route.fulfill({ json: { total: 1, items: [{
      id: 'run', name: 'Sujet figé', subject: 'Sujet figé', due_at: '2099-01-01T10:00:00Z',
      email_automations: { name: 'Flux', enabled: false, send_window_start: '08:00', send_window_end: '20:00' }
    }] } })
    if (path === '/email/scheduled/run/cancel') {
      mutations.push({ path })
      return route.fulfill({ status: 204 })
    }
    if (/^\/email\/automations\/[^/]+\/send$/.test(path)) {
      mutations.push({ path, method: 'POST', body: request.postDataJSON() })
      return route.fulfill({ status: 201, json: { runId: 'manual-run-id' } })
    }
    if (path === '/email/deliveries') return route.fulfill({ json: { items: [], total: 0 } })
    if (path === '/email/preferences') return route.fulfill({ json: { items: [], total: 0 } })
    return route.fulfill({ status: 404, json: { error: 'Unexpected fixture endpoint', path } })
  })
  return { browser, context, page, mutations, errors }
}

const assertNoOverflow = (page) => page.evaluate(() => {
  if (document.documentElement.scrollWidth > innerWidth + 1) {
    throw new Error('Horizontal overflow')
  }
})

const desktop = await prepare({ width: 1440, height: 1000 })
try {
  await desktop.page.goto(`${base}/admin/automatisations-email`)
  await expect(desktop.page.getByRole('heading', { name: 'Studio emails', exact: true })).toBeVisible({ timeout: 20000 })
  await assertSharedUX(desktop.page)
  await expect(desktop.page.getByText('Données réelles Supabase', { exact: false })).toHaveCount(0)
  await expect(desktop.page.locator('.bo-email-flow-card')).toHaveCount(4)
  await expect(desktop.page.locator('.bo-email-flow-card').first()).toContainText('En pause')

  await desktop.page.locator('.bo-email-flow-card').first().getByRole('button', { name: 'Ouvrir le studio' }).click()
  const studio = desktop.page.getByRole('dialog', { name: 'Studio du flux' })
  await expect(studio.getByRole('combobox', { name: 'Déclencheur' })).toHaveValue('user_registered')
  await studio.getByRole('button', { name: /Attente/ }).click()
  await expect(studio.getByRole('spinbutton')).toBeFocused()
  await expect(studio.getByLabel('Modèle d’email')).toHaveValue(templateIds.welcome)
  await studio.getByRole('button', { name: 'Modifier le contenu de ce mail' }).click()

  const mailEditor = desktop.page.getByRole('dialog', { name: 'Éditer le mail' })
  await expect(mailEditor).toBeVisible()
  await mailEditor.getByLabel('Titre principal', { exact: true }).fill('Bienvenue dans mon flux.')
  await expect(mailEditor.frameLocator('iframe').getByRole('heading', { name: 'Bienvenue dans mon flux.' })).toBeVisible()
  const templateSave = desktop.page.waitForResponse((response) => /\/email\/templates\/[^/]+$/.test(new URL(response.url()).pathname) && response.request().method() === 'PATCH')
  await mailEditor.getByRole('button', { name: 'Enregistrer le mail' }).click()
  await templateSave
  assert.ok(desktop.mutations.some((entry) => entry.path.includes('/templates/') && entry.method === 'PATCH'))
  await mailEditor.getByRole('button', { name: 'Fermer la fiche' }).click()

  await desktop.page.getByRole('tab', { name: 'Studio', exact: true }).click()
  await desktop.page.getByRole('button', { name: 'Nouvelle automation' }).click()
  const create = desktop.page.getByRole('dialog', { name: 'Créer une automation' })
  await create.getByLabel('Nom de l’automation').fill('Test portes ouvertes')
  await create.getByLabel('Déclencheur').selectOption('manual')
  const createResponse = desktop.page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/email/automations') && response.request().method() === 'POST')
  await create.getByRole('button', { name: 'Créer le flux' }).click()
  await createResponse
  assert.ok(desktop.mutations.some((entry) => entry.path === '/email/automations' && entry.method === 'POST'))

  await desktop.page.getByRole('tab', { name: 'Mails', exact: true }).click()
  await expect(desktop.page.locator('.bo-email-template-card')).toHaveCount(4)
  await desktop.page.getByRole('button', { name: 'Nouveau mail' }).click()
  const newMail = desktop.page.getByRole('dialog', { name: 'Créer un modèle d’email' })
  await expect(newMail).toBeVisible()
  await newMail.getByLabel('Corps du mail').fill('Avant de nommer le modèle')
  await expect(newMail.frameLocator('iframe').getByText('Avant de nommer le modèle')).toBeVisible()
  await newMail.getByLabel('Nom du modèle').fill('Mail créé depuis le studio')
  const firstTemplateSave = desktop.page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/email/templates') && response.request().method() === 'POST')
  await newMail.getByRole('button', { name: 'Enregistrer le mail' }).click()
  await firstTemplateSave
  const createdMail = desktop.page.getByRole('dialog', { name: 'Éditer le mail' })
  await createdMail.getByLabel('Sujet', { exact: true }).fill('Sujet modifié')
  const secondTemplateSave = desktop.page.waitForResponse((response) => /\/email\/templates\/new-template$/.test(new URL(response.url()).pathname) && response.request().method() === 'PATCH')
  await createdMail.getByRole('button', { name: 'Enregistrer le mail' }).click()
  await secondTemplateSave
  await createdMail.getByRole('button', { name: 'Fermer la fiche' }).click()

  await desktop.page.getByRole('tab', { name: 'Envois', exact: true }).click()
  await desktop.page.getByRole('button', { name: 'Ouvrir la fiche Sujet figé' }).click()
  await desktop.page.getByRole('button', { name: 'Annuler la programmation' }).click()
  await desktop.page.getByLabel('Motif', { exact: true }).fill('Annulation demandée')
  await desktop.page.getByRole('button', { name: 'Confirmer', exact: true }).click()
  await expect(desktop.page.getByRole('dialog')).toHaveCount(0)
  assert.ok(desktop.mutations.some(entry => entry.path.endsWith('/cancel')))
  await desktop.page.getByRole('button', { name: 'Créer un envoi' }).click()
  const send = desktop.page.getByRole('dialog', { name: /Envoi manuel/ })
  await send.getByLabel('Destinataire').fill('camille@example.com')
  await send.getByLabel('Message propre à cet envoi').fill('Message manuel personnalisé.')
  await expect(send.frameLocator('iframe').getByText('Message manuel personnalisé.')).toBeVisible()
  await send.getByRole('checkbox', { name: /Je confirme/ }).check()
  await send.getByRole('button', { name: 'Créer l’envoi' }).click()
  await expect(send.getByText(/Envoi ajouté à la file/)).toBeVisible()
  assert.equal(desktop.mutations.find(entry => entry.path.endsWith('/send')).body.templateId, templateIds.simple)

  await assertNoOverflow(desktop.page)
  assert.deepEqual(desktop.errors, [])
} finally {
  await desktop.context.close()
  await desktop.browser.close()
}

const mobile = await prepare({ width: 390, height: 844 })
try {
  await mobile.page.goto(`${base}/admin/automatisations-email`)
  await expect(mobile.page.locator('.bo-email-flow-card')).toHaveCount(4)
  await assertNoOverflow(mobile.page)
  await mobile.page.getByRole('tab', { name: 'Mails', exact: true }).click()
  await expect(mobile.page.locator('.bo-email-template-card')).toHaveCount(templates.length)
  await mobile.page.getByRole('button', { name: 'Modifier le mail' }).first().click()
  await expect(mobile.page.getByRole('dialog', { name: 'Éditer le mail' })).toBeVisible()
  await assertNoOverflow(mobile.page)
  assert.deepEqual(mobile.errors, [])
} finally {
  await mobile.context.close()
  await mobile.browser.close()
}

console.log('Email studio workflows, reusable templates, previews, custom content and manual sends verified desktop/mobile.')
