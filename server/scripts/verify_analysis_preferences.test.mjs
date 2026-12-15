import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import express from 'express'
import { createClient } from '@supabase/supabase-js'
import { buildOrientationSearchContext, FORMATION_RECOMMENDATION_GUIDELINES } from '../utils/orientationSearchContext.js'
import { buildOrientationQuestionnaireContext } from '../utils/orientationQuestionnaireContext.js'
import { enforceOrientationRecommendationQuality } from '../utils/orientationRecommendationGuard.js'
import { zeliaGeminiText } from '../utils/zeliaGemini.js'
import { AXES, PERSONAS } from '../../client/src/lib/personas.js'
import { CAREER_DOMAIN_LABELS } from '../../client/src/lib/orientationEvidence.js'
import { questions } from '../../client/scripts/fixtures/orientation-bank-v6.mjs'
import { questions as independentQuestions } from '../../client/scripts/fixtures/orientation-bank-v7.mjs'
import { PERSONALITY_SECTION_TITLES, readPersonalitySections } from '../../client/src/lib/orientationPersonality.js'

const personalitySummary = [
  'Tu prends goût aux activités où tu peux vérifier tes idées.',
  'Tu avances mieux quand tu peux essayer une méthode.',
  'Observe ce que les projets de groupe changent pour toi.'
]
const analysisFixture = {
  personalityType: 'Le Bâtisseur',
  personalitySummary,
  personalitySections: {
    nextSteps: ['Lors d’une porte ouverte, demande à un étudiant de te montrer son dernier projet, du premier essai au résultat. Qu’a-t-il fait quand quelque chose ne marchait pas ? Note ensuite les moments qui te donnent envie de prendre sa place. Tu auras un point de comparaison plus utile que le seul nom du diplôme pour choisir la prochaine formation à visiter.'],
    environment: ['Un atelier où tu peux essayer une solution, puis en discuter avec quelqu’un, mérite une visite. Regarde aussi les endroits où l’on travaille surtout sur un écran : une simulation ou un programme permet de vérifier une idée sans fabriquer d’objet. Ce n’est pas forcément le lieu qui départagera tes pistes, mais la place laissée aux essais dans une journée ordinaire.'],
    learning: ['(Q2) Partir d’un problème qui résiste peut donner un sens à la théorie. Imagine un montage qui ne s’allume pas : tu peux changer une pièce, regarder ce qui se passe, puis ouvrir le schéma pour comprendre la différence. En cours, essaie aussi l’ordre inverse. Tu verras si une explication avant de commencer te fait gagner du temps ou te laisse surtout envie de passer à la suite.'],
    motivation: ['Tu sembles aimer les moments où une idée se vérifie pour de vrai. Chercher pourquoi un objet ne fonctionne plus peut t’intéresser autant que le remettre en état. Rien n’oblige à choisir tout de suite entre ces deux plaisirs. En découvrant une formation, regarde si les étudiants ont l’occasion de proposer une solution, de la tester, puis de changer d’avis devant le résultat.']
  },
  skillsAssessment: '- Rigueur.\n- Goût de la pratique.',
  jobRecommendations: ['Chercheur', 'Biologiste', 'Physicien', 'Mathématicien', 'Ingénieur', 'Statisticien']
    .map((title) => ({ title, skills: ['Analyse', 'Rigueur', 'Organisation'] })),
  studyRecommendations: [
    { degree: 'Licence informatique', type: 'Poursuite en doctorat après master.' },
    { degree: 'Doctorat informatique', type: 'Recherche après un master.' },
    { degree: 'Master informatique', type: 'Diplôme national.' },
    { degree: 'BTS SIO', type: 'Découvrir les services informatiques.' },
    { degree: 'BUT informatique', type: 'Travailler sur des projets de développement.' },
    { degree: 'Licence mathématiques', type: 'Approfondir les méthodes de calcul.' }
  ].map((study) => ({ ...study, signalId: 'matiere2' }))
}

const saved = [
  { id: 1, question_id: 'orientation_formation_preferences', answer_text: '["bts"]', created_at: '2026-01-01' },
  { id: 2, question_id: 'orientation_formation_preferences', answer_text: '["master","doctorat"]', created_at: '2026-11-04' },
  { id: 3, question_id: 'orientation_study_location', answer_text: 'near_home' },
  { id: 4, question_id: 'orientation_department', answer_text: '06' },
  { id: 5, question_id: 'orientation_department_name', answer_text: 'Alpes-Maritimes' },
  { id: 6, question_id: 'orientation_strong_subjects', answer_text: '["maths","numerique"]' }
]

test('the same persona can support different study signals, and balanced answers do not become strengths', () => {
  const comparison = (id, category, value, alternative, activity, otherActivity, response) => ({
    question_id: id, response, questions: { category, options: [
      { level: 0, label: 'Pas du tout', value, alternative, activity: otherActivity },
      { level: 3, label: 'Carrément', value, alternative, activity }
    ] }
  })
  const approach = [
    comparison(700, 'hands_mind', 'mains', 'tete', 'Monter une maquette', 'Tracer un plan', 'Carrément'),
    comparison(710, 'hands_mind', 'tete', 'mains', 'Décrire les gestes', 'Montrer les gestes', 'Pas du tout')
  ]
  const interests = comparison(717, 'interest', 'R', 'A', 'Réparer les micros', 'Composer la musique', 'Carrément')
  const practical = buildOrientationQuestionnaireContext([...approach, interests])
  const musical = buildOrientationQuestionnaireContext([...approach, { ...interests, response: 'Pas du tout' }])
  assert.equal(practical.persona.slug, musical.persona.slug)
  assert.deepEqual(practical.strengths, ['Pragmatisme'])
  assert.deepEqual(practical.signals, { r717: 'Réparer les micros' })
  assert.deepEqual(musical.signals, { r717: 'Composer la musique' })
  assert.deepEqual(buildOrientationQuestionnaireContext([approach[0], { ...approach[1], response: 'Carrément' }]).strengths, [])
  // Every persona card trait (both individual strengths and homepage persona examples) must be a single quality word.
  for (const persona of PERSONAS) {
    for (const trait of persona.traits) {
      assert.match(trait, /^[\p{L}]+$/u, `Persona trait must be a single word: ${persona.slug} -> ${trait}`)
    }
    const allPoleResponses = AXES.flatMap(({ id, poles }, index) => [
      comparison(700 + index * 2, id, poles[0], poles[1], 'A', 'B', persona.signature[id] === poles[0] ? 'Carrément' : 'Pas du tout'),
      comparison(701 + index * 2, id, poles[1], poles[0], 'B', 'A', persona.signature[id] === poles[1] ? 'Carrément' : 'Pas du tout')
    ])
    const { strengths } = buildOrientationQuestionnaireContext(allPoleResponses)
    assert.ok(strengths.length > 0)
    for (const quality of strengths) {
      assert.match(quality, /^[\p{L}]+$/u, `Portrait strength must be a single quality word: ${quality}`)
    }
  }
})

test('all professional domains are explicit evidence, not a source of default jobs or of personality traits', () => {
  for (const [key, label] of Object.entries(CAREER_DOMAIN_LABELS)) {
    const { searchProfile } = buildOrientationSearchContext({ searchProfile: { careerDomains: [key] } }, saved)
    const context = buildOrientationQuestionnaireContext([], searchProfile)
    assert.deepEqual(context.signals, { domaine1: label })
    assert.equal(context.persona.slug, 'polyvalent')
    assert.deepEqual(context.strengths, [])
  }
  const cleared = buildOrientationSearchContext({
    careerDomains: 'Ancienne réponse', formationPreference: 'BTS', searchProfile: { careerDomains: [], formationPreferences: [] }
  }, saved)
  assert.equal(cleared.careerDomains, '')
  assert.equal(cleared.formationPreference, '')
})

test('analysis recovers the latest persisted preferences when the request lacks them', () => {
  const context = buildOrientationSearchContext({}, saved)
  assert.deepEqual(context.searchProfile.formationPreferences, ['Master', 'Doctorat'])
  assert.deepEqual(context.searchProfile.strongSubjects, ['Maths', 'Numérique'])
  assert.equal(context.searchProfile.departmentName, 'Alpes-Maritimes')
  assert.equal(context.locationLabel, 'Près de chez moi')
  assert.equal(context.formationPreference, 'Master, Doctorat')
})

test('current request values take precedence, including an explicitly cleared preference', () => {
  const context = buildOrientationSearchContext({
    searchProfile: { formationPreferences: [], strongSubjects: ['sciences'], studyLocation: 'both' }
  }, saved)
  assert.deepEqual(context.searchProfile.formationPreferences, [])
  assert.equal(context.searchProfile.studyLocation, 'both')
  assert.equal(context.locationLabel, "N'importe où")
  assert.deepEqual(context.searchProfile.strongSubjects, ['Sciences'])
  assert.equal(context.searchProfile.department, '06')
  assert.throws(() => buildOrientationSearchContext({}, [
    { question_id: 'orientation_formation_preferences', answer_text: 'not JSON' }
  ]), /Préférence enregistrée invalide/)
})

test('study prioritisation uses the diploma title, never promises in a description', () => {
  const studies = [
    { degree: 'Licence informatique', type: 'Poursuite en doctorat après master.' },
    { degree: 'DU Informatique', type: 'Doctorat PhD et recherche.' },
    { degree: 'Mastère spécialisé informatique', type: 'Master.' },
    { degree: 'Doctorat informatique', type: 'Thèse de recherche.' },
    { degree: 'Master informatique', type: 'Diplôme national.' }
  ]
  const ranked = enforceOrientationRecommendationQuality({ studyRecommendations: studies, formationPreferences: ['master', 'doctorat'] }).studyRecommendations
  assert.deepEqual(ranked.slice(0, 2).map((study) => study.degree), ['Master informatique', 'Doctorat informatique'])
  assert.ok(FORMATION_RECOMMENDATION_GUIDELINES.includes('DU/DIU'))
  assert.ok(FORMATION_RECOMMENDATION_GUIDELINES.includes('offres vérifiées'))
  const gradeMaster = { degree: 'Diplôme Sciences Po - Grade Master', type: '' }
  assert.equal(enforceOrientationRecommendationQuality({
    studyRecommendations: [studies[0], gradeMaster],
    formationPreferences: ['master']
  }).studyRecommendations[0].degree, gradeMaster.degree)
})

let fixtureIndex = 0
async function routeFixture(t, {
  preferencesError = false,
  attemptId = null,
  answers,
  generationTimeout = false,
  model = 'gemini-2.5-flash',
  reply = () => analysisFixture
} = {}) {
  const userId = 'orientation-analysis-fixture'
  const state = { prompts: [], writes: [], requests: [], signals: [], schemas: [], tokenBudgets: [] }
  const db = createClient('http://analysis.fixture', 'fixture-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, options) => {
      const url = new URL(input)
      const table = url.pathname.split('/').at(-1)
      state.requests.push({ table, params: url.searchParams })
      if (table === 'orientation_attempt_state') {
        const { p_user_id, p_attempt_id, p_claim } = JSON.parse(options.body)
        assert.equal(p_user_id, userId)
        if (p_attempt_id !== attemptId) return Response.json({ status: 'missing' })
        if (p_claim && !state.attemptStatus) {
          state.attemptStatus = 'generating'
          return Response.json({ id: attemptId, status: 'claimed', leaseId: '00000000-0000-4000-8000-000000000001' })
        }
        return Response.json({ id: attemptId, status: state.attemptStatus || 'submitted' })
      }
      if (options.method === 'POST') {
        assert.equal(JSON.parse(options.body).user_id, userId)
      } else {
        assert.equal(url.searchParams.get('user_id') || url.searchParams.get('id'), `eq.${userId}`, 'Reads are scoped to the authenticated user')
      }
      if (table === 'informations_complementaires') {
        return new Response(JSON.stringify(preferencesError ? { message: 'preferences unavailable', code: '57014' } : saved), {
          status: preferencesError ? 400 : 200, headers: { 'Content-Type': 'application/json' }
        })
      }
      let data
      if (table === 'profiles') data = { first_name: 'Fixture', last_name: '', gender: '', avatar_json: {} }
      else if (table === 'user_responses') data = answers || [{
        question_id: 600, response: 'Carrément', orientation_attempt_id: attemptId,
        questions: { content: 'Je préfère manipuler plutôt que lire.', category: 'hands_mind', options: [
          { label: 'Carrément', value: 'mains', alternative: 'tete', level: 3 }
        ], interpretations: { Carrément: 'Préférence relative pour la manipulation.' } }
      }]
      else if (table === 'user_results') {
        if (options.method === 'POST') {
          state.writes.push(JSON.parse(options.body))
          state.attemptStatus = 'saved'
          data = []
        } else if (url.searchParams.get('select') === 'share_image_url') data = { share_image_url: null }
        else if (url.searchParams.has('orientation_attempt_id')) {
          assert.equal(url.searchParams.get('questionnaire_type'), 'eq.inscription')
          data = state.writes.filter((row) => url.searchParams.get('orientation_attempt_id') === `eq.${row.orientation_attempt_id}`)
        }
        else data = state.writes
      } else assert.fail(`Unexpected analysis table ${table}`)
      return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
    } }
  })
  const nativeFetch = globalThis.fetch
  const previousKey = process.env.GEMINI_API_KEY
  const previousModel = process.env.ZELIA_GEMINI_MODEL
  process.env.GEMINI_API_KEY = 'fixture-no-paid-calls'
  process.env.ZELIA_GEMINI_MODEL = model
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previousKey
    if (previousModel === undefined) delete process.env.ZELIA_GEMINI_MODEL
    else process.env.ZELIA_GEMINI_MODEL = previousModel
  })
  t.mock.method(console, 'log', () => {})
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (!String(input).startsWith('https://generativelanguage.googleapis.com/')) return nativeFetch(input, options)
    assert.equal(new URL(input).pathname, `/v1beta/models/${model}:generateContent`)
    assert.equal(new URL(input).search, '')
    assert.equal(options.headers['x-goog-api-key'], 'fixture-no-paid-calls')
    assert.ok(options.signal instanceof AbortSignal)
    state.signals.push(options.signal)
    const payload = JSON.parse(options.body)
    assert.deepEqual(payload.generationConfig.thinkingConfig, model === 'gemini-4-hydrogen' ? { thinkingLevel: 'low' } : { thinkingBudget: 512 })
    assert.equal(payload.generationConfig.responseMimeType, 'application/json')
    state.schemas.push(payload.generationConfig.responseSchema)
    state.tokenBudgets.push(payload.generationConfig.maxOutputTokens)
    state.prompts.push(payload.contents[0].parts[0].text)
    if (generationTimeout) throw new DOMException('Fixture generation timeout', 'TimeoutError')
    const value = await reply(state.prompts.length)
    if (value instanceof Response) return value
    const { finishReason = 'STOP', ...content } = value
    const text = JSON.stringify(content)
    return new Response(JSON.stringify({ candidates: [{
      finishReason, content: { parts: [{ thought: true, text: 'Not an answer' }, { text: text.slice(0, 35) }, { text: text.slice(35) }] }
    }] }), {
      headers: { 'Content-Type': 'application/json' }
    })
  })
  const source = await readFile(new URL('../routes/analysis.js', import.meta.url), 'utf8')
  const offset = source.indexOf('// Ensure environment variables')
  const key = `analysisFixture${fixtureIndex++}`
  globalThis[key] = {
    express, dotenv: { config() {} }, supabase: db, supabaseAdmin: db,
    cloudinary: {}, isCloudinaryConfigured: () => false,
    authenticateToken: (req, res, next) => { req.user = { id: userId }; next() }
  }
  // Use native file URLs so the fixture executes the actual shared helpers.
  const moduleSource = [
    `const { express, dotenv, supabase, supabaseAdmin, cloudinary, isCloudinaryConfigured, authenticateToken } = globalThis.${key};`,
    `import { setTimeout as delay } from 'node:timers/promises';`,
    `import { enforceOrientationRecommendationQuality, JOB_SELECTION_GUIDELINES, JOB_TITLE_GUIDELINES } from '${new URL('../utils/orientationRecommendationGuard.js', import.meta.url).href}';`,
    `import { buildOrientationQuestionnaireContext, QUESTIONNAIRE_NUANCE_INSTRUCTION, resolveInterpretation } from '${new URL('../utils/orientationQuestionnaireContext.js', import.meta.url).href}';`,
    `import { buildOrientationSearchContext, FORMATION_RECOMMENDATION_GUIDELINES } from '${new URL('../utils/orientationSearchContext.js', import.meta.url).href}';`,
    `import { requestZeliaGemini, zeliaGeminiText } from '${new URL('../utils/zeliaGemini.js', import.meta.url).href}';`,
    `import { ORIENTATION_ANALYSIS_SECTION_GUIDE, orientationAnalysisSchema, orientationReviewPrompt, readOrientationAnalysis } from '${new URL('../utils/orientationAnalysisFormat.js', import.meta.url).href}';`,
    `import { readPersonalitySummary } from '${new URL('../../client/src/lib/orientationPersonality.js', import.meta.url).href}';`,
    `import { PERSONAS, buildLoreleiUrl, buildPersonaAvatarConfig, getPersonaBySlug } from '${new URL('../../client/src/lib/personas.js', import.meta.url).href}';`,
    source.slice(offset)
  ].join('\n')
  let router
  try { router = (await import(`data:text/javascript;base64,${Buffer.from(moduleSource).toString('base64')}`)).default }
  finally { delete globalThis[key] }
  const app = express()
  app.use(express.json())
  app.use('/analysis', router)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }))
  return {
    state,
    results: (id) => fetch(`http://127.0.0.1:${server.address().port}/analysis/my-results${id ? `?attemptId=${id}` : ''}`),
    request: (payload = {}) => fetch(`http://127.0.0.1:${server.address().port}/analysis/generate-analysis${payload.questionnaireType ? '-by-type' : ''}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    })
  }
}

const answers = questions.map((question) => ({
  question_id: question.id, questions: question,
  response: [700, 704, 706, 707, 708, 712, 719].includes(question.id) ? 'Pas du tout' : 'Carrément'
}))
const proposal = {
  title: 'Développeur web', skills: ['Programmation', 'Tests', 'Algorithmique'],
  degree: 'Licence informatique', signalIds: ['r707', 'domaine1', 'r713']
}
const proposalSet = (signalIds = proposal.signalIds) => [
  { ...proposal, signalIds },
  { ...proposal, title: 'Administrateur systèmes', degree: 'Licence systèmes numériques', signalIds },
  { ...proposal, title: 'Analyste de données', degree: 'Licence statistiques', signalIds },
  { ...proposal, title: 'Technicien support informatique', degree: 'BUT informatique', signalIds }
]
const draft = {
  personalitySummary: ['Tu aimes comprendre avant de te lancer.', 'Combien de temps peux-tu consacrer à un projet en autonomie ?'],
  personalitySections: analysisFixture.personalitySections,
  skillsAssessment: 'Ta rigueur et ton autonomie peuvent t’aider à vérifier ton travail étape par étape.',
  proposals: proposalSet()
}
const check = {
  id: 'p1', fitsAnswers: true, leadsToJob: true, signalIds: ['r707', 'domaine1'],
  reason: 'Ton envie de travailler dans le numérique peut se concrétiser en apprenant à programmer des sites.'
}
const checksFor = (proposals = proposalSet(), signalIds) => proposals.map((item, index) => ({
  ...check,
  id: `p${index + 1}`,
  signalIds: signalIds || item.signalIds.filter((id) => id !== 'r713').slice(0, 2)
}))
const approved = { portraitFits: true, checks: checksFor() }
const refused = {
  portraitFits: true,
  checks: checksFor().map((item) => ({ ...item, fitsAnswers: false, leadsToJob: false, signalIds: [], reason: '' }))
}
const orientationProfile = {
  personaSlug: 'createur', searchProfile: { careerDomains: ['science_numerique'], formationPreferences: ['licence'] }
}

function independentAnswers(values) {
  return independentQuestions.map((q) => ({
    question_id: q.id, questions: { ...q, content: q.contenu }, response: values[q.id] || 'Je ne sais pas'
  }))
}

test('v7 carries only explicit interests into both passes without requiring a domain', async (t) => {
  const signalIds = ['r802']
  const { state, request } = await routeFixture(t, {
    answers: independentAnswers({ 802: 'Carrément', 803: 'Pas du tout', 807: 'Carrément', 809: 'Plutôt oui' }),
    reply: (attempt) => attempt === 1 ? { ...draft, proposals: proposalSet(signalIds) }
      : { portraitFits: true, checks: checksFor(proposalSet(signalIds), signalIds) }
  })
  const response = await request()
  assert.equal(response.status, 200)
  assert.equal(state.prompts.length, 2)
  assert.equal(state.schemas[0].properties.proposals.minItems, 4)
  for (const prompt of state.prompts) {
    assert.match(prompt, /r802 : Travailler dans l’informatique ou le numérique/)
    assert.match(prompt, /r807 : Manipuler des chiffres, un budget ou de la finance/)
    assert.match(prompt, /r809 : Travailler au contact de la nature ou des animaux/)
    assert.doesNotMatch(prompt, /r803|Fabriquer, construire ou réparer/)
  }
  assert.equal(state.writes[0].job_recommendations[0].signalLabel, 'Travailler dans l’informatique ou le numérique')
  assert.deepEqual(state.writes[0].skills_data.portrait.strengths, [])
})

test('a review that confirms only one pair is regenerated instead of persisting a single job', async (t) => {
  const oneApproved = {
    portraitFits: true,
    checks: checksFor().map((item, index) => index === 0 ? item : {
      ...item, fitsAnswers: false, leadsToJob: false, signalIds: [], reason: ''
    })
  }
  const { state, request } = await routeFixture(t, {
    answers,
    reply: (attempt) => [draft, oneApproved, { proposals: proposalSet() }, approved][attempt - 1]
  })
  const response = await request({ orientationProfile })
  assert.equal(response.status, 200)
  assert.equal(state.prompts.length, 4)
  assert.ok(state.writes[0].job_recommendations.length >= 3)
})

test('a correction completes the first review with distinct verified pairs only', async (t) => {
  const project = { ...proposal, signalIds: ['projet', 'r707'] }
  const proposals = [project, ...proposalSet().slice(1)]
  const replacements = [
    ...proposalSet().slice(2),
    { ...proposal, title: 'Développeur mobile', degree: 'Master informatique' },
    { ...proposal, title: 'Webmestre', degree: 'BUT métiers du multimédia et de l’internet' }
  ]
  const partialReview = { portraitFits: true, checks: [...checksFor(proposals).slice(0, 2), ...refused.checks.slice(2)] }
  const { state, request } = await routeFixture(t, { answers, reply: (attempt) => [
    { ...draft, proposals }, partialReview, { proposals: replacements },
    { portraitFits: true, checks: refused.checks.map((item, index) => index === 2 ? approved.checks[index] : item) }
  ][attempt - 1] })
  const response = await request({ orientationProfile: { ...orientationProfile, careerAspiration: project.title } })
  assert.equal(response.status, 200)
  assert.equal(state.prompts.length, 4)
  assert.equal(state.writes.length, 1)
  const expected = [...proposals.slice(0, 2), replacements[2]]
  assert.equal(state.writes[0].job_recommendations[0].signalId, 'projet')
  assert.deepEqual(state.writes[0].job_recommendations.map(({ title }) => title), expected.map(({ title }) => title))
  assert.deepEqual(state.writes[0].study_recommendations.map(({ degree }) => degree), expected.map(({ degree }) => degree))
  assert.doesNotMatch(state.prompts[3], /Administrateur systèmes|"signalIds"/)
})

test('three usable pairs out of four proceed to independent review', async (t) => {
  const proposals = [...proposalSet().slice(0, 3), { ...proposal, degree: 'Licence' }]
  const { state, request } = await routeFixture(t, { answers, reply: (attempt) => attempt === 1
    ? { ...draft, proposals } : { portraitFits: true, checks: approved.checks.slice(0, 3) }
  })
  assert.equal((await request({ orientationProfile })).status, 200)
  assert.equal(state.prompts.length, 2)
  assert.equal(state.writes[0].job_recommendations.length, 3)
})

test('v7 requires a domain instead of falling back to inferred jobs when no activity appeals', async (t) => {
  const signalIds = ['domaine1']
  const { state, request } = await routeFixture(t, {
    answers: independentAnswers({ 800: 'Carrément', 801: 'Plutôt pas', 804: 'Plutôt oui', 805: 'Pas du tout' }),
    reply: (attempt) => attempt === 1 ? { ...draft, proposals: proposalSet(signalIds) }
      : { portraitFits: true, checks: checksFor(proposalSet(signalIds), signalIds) }
  })
  const missing = await request()
  assert.equal(missing.status, 422)
  assert.equal((await missing.json()).code, 'ORIENTATION_CAREER_DOMAIN_REQUIRED')
  assert.equal(state.prompts.length, 0)
  assert.equal(state.writes.length, 0)
  assert.equal((await request({ orientationProfile })).status, 200)
  assert.deepEqual(state.schemas[0].properties.proposals.items.properties.signalIds.items.enum, signalIds)
  assert.equal(state.writes[0].study_recommendations[0].signalLabel, 'Comprendre et innover')
})

test('v6 reviews the proposed pairs independently and persists only the common evidence and approved links', async (t) => {
  const proposed = [
    { ...proposal, title: 'Commercial', degree: 'Licence commerce' },
    proposal,
    { ...proposal, title: 'Analyste de données', degree: 'Licence statistiques' },
    { ...proposal, title: 'Analyste juridique', degree: 'Licence droit', signalIds: ['r713'] }
  ]
  const { state, request, results } = await routeFixture(t, { answers, reply: (attempt) => attempt === 1
    ? { ...draft, proposals: proposed }
    : { portraitFits: true, checks: [
      { ...check, id: 'p1' }, { ...check, id: 'p2' }, { ...check, id: 'p3' },
      { ...check, id: 'p4', fitsAnswers: false, signalIds: [], reason: '' }
    ] }
  })
  const response = await request({ orientationProfile })
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  assert.equal(state.prompts.length, 2)
  assert.equal(new Set(state.signals).size, 1)
  assert.deepEqual(state.schemas[1].required, ['portraitFits', 'checks'])
  assert.match(state.prompts[1], /Développeur web/)
  assert.match(state.prompts[1], /r707 : Travailler dans le numérique/)
  assert.doesNotMatch(state.prompts[1], /"signalIds"|"signalLabel"|Le Stratège|Le Créateur/)
  const { analysis } = await response.json()
  assert.equal(analysis.portrait.personaSlug, 'stratege')
  assert.deepEqual(analysis.portrait.explorations, proposed.slice(0, 3).map(({ degree }) => degree))
  assert.equal(analysis.personalitySummary.length, 3)
  assert.match(analysis.personalitySummary[0], /travailler dans le numérique/)
  const evidence = { signalId: 'r707', signalLabel: 'Travailler dans le numérique', signalIds: ['r707', 'domaine1'] }
  assert.deepEqual(analysis.jobRecommendations, proposed.slice(0, 3).map((item) => ({
    title: item.title, training: item.degree, skills: item.skills, ...evidence
  })))
  assert.deepEqual(analysis.studyRecommendations, proposed.slice(0, 3).map((item) => ({
    degree: item.degree, jobTitle: item.title, type: check.reason, ...evidence
  })))
  assert.equal(state.writes.length, 1)
  const stored = (await (await results()).json()).results.inscriptionResults
  assert.deepEqual(stored.jobRecommendations, analysis.jobRecommendations)
  assert.deepEqual(stored.studyRecommendations, analysis.studyRecommendations)
})

test('a rejected diploma is replaced without rewriting the portrait and must pass a fresh review', async (t) => {
  const wrongProposals = proposalSet().map((item) => ({ ...item, degree: 'Licence droit' }))
  const { state, request } = await routeFixture(t, { answers, reply: (attempt) => [
    { ...draft, proposals: wrongProposals }, refused, { proposals: proposalSet() }, approved
  ][attempt - 1] })
  const response = await request({ orientationProfile })
  assert.equal(response.status, 200)
  assert.deepEqual(state.schemas[2].required, ['proposals'])
  assert.match(state.prompts[2], /Licence droit/)
  assert.doesNotMatch(state.prompts[3], /Licence droit|"signalIds"/)
  assert.equal(state.writes.length, 1)
  assert.equal(state.writes[0].job_recommendations[0].training, proposal.degree)
  assert.equal(new Set(state.signals).size, 1)
})

test('a contradicted portrait is corrected and rechecked even for the inscription by-type endpoint', async (t) => {
  const { state, request } = await routeFixture(t, { answers, reply: (attempt) => [
    { ...draft, skillsAssessment: 'Tu improvises toujours.' }, { ...approved, portraitFits: false }, draft, approved
  ][attempt - 1] })
  assert.equal((await request({ questionnaireType: 'inscription', orientationProfile })).status, 200)
  assert.deepEqual(state.schemas[2].required, ['personalitySummary', 'personalitySections', 'skillsAssessment'])
  assert.match(state.prompts[3], /Développeur web/)
  assert.doesNotMatch(state.prompts[3], /improvises toujours/)
  assert.equal(state.writes.length, 1)
  assert.equal(state.writes[0].skills_assessment, draft.skillsAssessment)
})

test('neither an incomplete check nor a second rejected draft can be persisted', async (t) => {
  const partial = { portraitFits: true, checks: [...approved.checks.slice(0, 2), ...refused.checks.slice(2)] }
  for (const [name, replies] of [
    ['missing, fabricated and unfinished reviews', [draft, { ...approved, checks: [] },
      { ...approved, checks: [{ ...check, id: 'p9' }] }, { ...approved, finishReason: 'MAX_TOKENS' }]],
    ['all pairs rejected twice', [draft, refused, draft, refused]],
    ['the same two jobs confirmed twice', [draft, partial, draft, partial]],
    ['a later rejection supersedes the earlier approval', [draft, partial, draft,
      { portraitFits: true, checks: [...refused.checks.slice(0, 2), ...approved.checks.slice(2)] }]]
  ]) await t.test(name, async (t) => {
    const { state, request } = await routeFixture(t, { answers, reply: (attempt) => replies[attempt - 1] })
    const response = await request({ orientationProfile })
    assert.equal(response.status, 503)
    assert.equal((await response.json()).code, 'ORIENTATION_ANALYSIS_INCOMPLETE')
    assert.equal(state.prompts.length, 4)
    assert.deepEqual(state.schemas[3].required, ['portraitFits', 'checks'])
    assert.equal(state.writes.length, 0)
  })
})

test('duplicate generation joins the current passage and scoped reads never return the previous result', async (t) => {
  const attemptId = 'c0dedead-cafe-4000-8000-000000000002'
  const old = 'c0dedead-cafe-4000-8000-000000000001'
  let release
  const wait = new Promise((resolve) => { release = resolve })
  const { state, request, results } = await routeFixture(t, { attemptId, reply: async () => { await wait; return analysisFixture } })
  const first = request({ attemptId })
  const second = request({ attemptId })
  try {
    const concurrent = await Promise.race([first, second])
    assert.equal(concurrent.status, 202)
    assert.equal((await concurrent.json()).attempt.status, 'generating')
    assert.deepEqual((await (await results(attemptId)).json()).results, null)
  } finally { release() }
  const responses = await Promise.all([first, second])
  const generated = await responses.find((response) => response.status === 200).json()
  assert.equal(generated.attempt.id, attemptId)
  const stored = await (await results(attemptId)).json()
  assert.equal(stored.attempt.status, 'saved')
  assert.equal(stored.results.inscriptionResults.personalityAnalysis, generated.analysis.personalityAnalysis)
  assert.equal((await (await results(old)).json()).results, null)
  assert.equal((await request({ attemptId })).status, 202)
  assert.equal(state.prompts.length, 1)
  assert.equal(state.writes.length, 1)
})

test('real analysis route persists structured personality and degree/location choices, without paid model calls', async (t) => {
  const { state, request, results } = await routeFixture(t, {
    reply: () => ({ ...analysisFixture, personalitySections: {
      ...analysisFixture.personalitySections, learning: analysisFixture.personalitySections.learning[0].split(/(?<=\.) /)
    } })
  })
  const response = await request()
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  assert.equal(state.prompts.length, 1)
  assert.ok(state.prompts[0].includes('Master, Doctorat'))
  assert.ok(state.prompts[0].includes('Près de chez moi'))
  assert.doesNotMatch(state.prompts[0], /Alpes-Maritimes/)
  assert.ok(state.prompts[0].includes(FORMATION_RECOMMENDATION_GUIDELINES))
  assert.deepEqual(state.schemas[0].properties.personalitySections.required, ['motivation', 'learning', 'environment', 'nextSteps'])
  assert.equal(state.writes.length, 1)
  const written = state.writes[0]
  assert.deepEqual(written.skills_data.personalitySummary, personalitySummary)
  const sections = readPersonalitySections(written.personality_analysis)
  assert.deepEqual(sections.map(({ title }) => title), PERSONALITY_SECTION_TITLES)
  assert.equal(sections.length, 4)
  assert.equal(sections[1].paragraphs.length, 1)
  assert.match(state.prompts[0], /environ 300 mots/)
  assert.doesNotMatch(written.personality_analysis, /\bQ2\b/)
  assert.deepEqual(written.job_recommendations, analysisFixture.jobRecommendations)
  const { analysis } = await response.json()
  assert.deepEqual(analysis.personalitySummary, personalitySummary)
  assert.equal(analysis.personalityAnalysis, written.personality_analysis)
  const stored = await results()
  assert.equal(stored.status, 200)
  const { results: display } = await stored.json()
  assert.deepEqual(display.inscriptionResults.personalitySummary, personalitySummary)
  assert.equal(display.inscriptionResults.personalityAnalysis, analysis.personalityAnalysis)
  assert.deepEqual(analysis.portrait, written.skills_data.portrait)
  assert.deepEqual(display.inscriptionResults.portrait, analysis.portrait)
  assert.deepEqual(analysis.portrait.strengths, [], 'An isolated answer is not an established strength')
  assert.deepEqual(analysis.portrait.explorations, written.study_recommendations.slice(0, 3).map((study) => study.degree))
  assert.equal(analysis.studyRecommendations[0].signalLabel, 'Numérique')
  assert.deepEqual(written.skills_data.orientationProfile.searchProfile.formationPreferences, ['Master', 'Doctorat'])
  assert.equal(written.skills_data.orientationProfile.searchProfile.department, '06')
  assert.deepEqual(written.study_recommendations.slice(0, 2).map((study) => study.degree), ['Master informatique', 'Doctorat informatique'])
})

test('a short personality analysis is retried and never persisted as a complete result', async (t) => {
  const { state, request } = await routeFixture(t, {
    reply: () => ({ ...analysisFixture, personalitySections: { motivation: ['Profil de test.'] } })
  })
  const response = await request()
  assert.equal(response.status, 503)
  assert.equal((await response.json()).code, 'ORIENTATION_ANALYSIS_INCOMPLETE')
  assert.equal(state.prompts.length, 3)
  assert.match(state.prompts[1], /motivation, learning, environment, nextSteps/)
  assert.deepEqual(state.schemas.slice(1).map((schema) => schema.required), [['personalitySections'], ['personalitySections']])
  assert.equal(new Set(state.signals).size, 1, 'Retries must share the same deadline')
  assert.equal(state.writes.length, 0)
})

test('the next complete response recovers from a truncated attempt', async (t) => {
  const { state, request } = await routeFixture(t, {
    reply: (attempt) => attempt === 1 ? { ...analysisFixture, finishReason: 'MAX_TOKENS' } : analysisFixture
  })
  const response = await request()
  assert.equal(response.status, 200)
  assert.equal(state.prompts.length, 2)
  assert.match(state.prompts[1], /tronquée/)
  assert.ok(state.tokenBudgets[1] > state.tokenBudgets[0], 'A truncated response gets more room to finish')
  assert.equal(state.writes.length, 1)
})

test('failure to load saved preferences stops analysis rather than generating an unrelated profile', async (t) => {
  const { state, request } = await routeFixture(t, { preferencesError: true })
  const response = await request()
  assert.equal(response.status, 503)
  assert.equal((await response.json()).code, 'ORIENTATION_PREFERENCES_UNAVAILABLE')
  assert.equal(state.prompts.length, 0)
  assert.equal(state.writes.length, 0)
})

test('model generation deadlines surface a retryable error without persisting partial results', async (t) => {
  const { state, request } = await routeFixture(t, { generationTimeout: true })
  const response = await request()
  assert.equal(response.status, 503)
  assert.equal((await response.json()).code, 'ORIENTATION_ANALYSIS_TIMEOUT')
  assert.equal(state.writes.length, 0)
})

test('provider rate limiting is retryable by the student without repeating a quota failure three times', async (t) => {
  const { state, request } = await routeFixture(t, {
    reply: () => new Response('Fixture provider details', { status: 429 })
  })
  const response = await request()
  assert.equal(response.status, 503)
  const error = await response.json()
  assert.equal(error.code, 'ORIENTATION_ANALYSIS_UNAVAILABLE')
  assert.doesNotMatch(error.error, /Fixture/)
  assert.equal(state.prompts.length, 1)
  assert.equal(state.writes.length, 0)
})

test('a transient provider 503 recovers within the existing generation deadline', async (t) => {
  const { state, request } = await routeFixture(t, {
    reply: (attempt) => attempt === 1 ? new Response('Fixture unavailable', { status: 503 }) : analysisFixture
  })
  const response = await request()
  assert.equal(response.status, 200)
  assert.equal(state.prompts.length, 2)
  assert.equal(new Set(state.signals).size, 1)
  assert.equal(state.writes.length, 1)
})

test('multiple study departments preserve their scope while a missing section is repaired', async (t) => {
  const { state, request } = await routeFixture(t, {
    model: 'gemini-4-hydrogen',
    reply: (attempt) => attempt === 1
      ? { ...analysisFixture, personalitySections: {
        ...analysisFixture.personalitySections,
        motivation: []
      } }
      : { personalitySections: analysisFixture.personalitySections, personalitySummary: ['Réponse hors schéma.'] }
  })
  const response = await request({ orientationProfile: { searchProfile: { studyDepartment: '06', studyDepartments: ['06', '75'], studyLocation: 'near_home' } } })
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  assert.equal(state.prompts.length, 2)
  assert.match(state.prompts[0], /2 départements/)
  assert.doesNotMatch(state.prompts[0], /Paris|Alpes-Maritimes|Changer de ville/)
  assert.match(state.prompts[1], /trop longues : motivation\./)
  assert.deepEqual(state.schemas[1].required, ['personalitySections'])
  assert.equal(state.writes.length, 1)
  assert.equal(state.writes[0].skills_data.orientationProfile.searchProfile.studyDepartment, '06')
  assert.deepEqual(state.writes[0].skills_data.orientationProfile.searchProfile.studyDepartments, ['06', '75'])
  const { analysis } = await response.json()
  assert.deepEqual(analysis.personalitySummary, personalitySummary)
  assert.deepEqual(analysis.jobRecommendations, analysisFixture.jobRecommendations)
  const sections = readPersonalitySections(analysis.personalityAnalysis)
  assert.deepEqual(sections.map(({ title }) => title), PERSONALITY_SECTION_TITLES)
  assert.equal(sections[0].paragraphs[0], analysisFixture.personalitySections.motivation[0])
})

test('an unrelated evidence id cannot justify a study; repair the studies only', async (t) => {
  const { state, request } = await routeFixture(t, {
    reply: (attempt) => attempt === 1 ? {
      ...analysisFixture, studyRecommendations: [{ degree: 'BTS', type: 'Une piste.', signalId: 'persona' }]
    } : { studyRecommendations: analysisFixture.studyRecommendations }
  })
  const response = await request({ orientationProfile: { personaName: 'Le Créateur', personaSlug: 'createur' } })
  assert.equal(response.status, 200)
  assert.deepEqual(state.schemas[1].required, ['studyRecommendations'])
  assert.deepEqual(state.schemas[1].properties.studyRecommendations.items.properties.signalId.enum, ['matiere1', 'matiere2'])
  assert.doesNotMatch(state.prompts[0], /Profil déjà déterminé : "Le Créateur"/, 'The saved answers, not a stale client persona, determine the name')
  assert.equal(state.writes.length, 1)
})

test('successive partial replies fill only the fields that still fail validation', async (t) => {
  const { state, request } = await routeFixture(t, {
    reply: (attempt) => [
      { ...analysisFixture, personalitySummary: [], studyRecommendations: [] },
      { personalitySummary },
      { studyRecommendations: analysisFixture.studyRecommendations }
    ][attempt - 1]
  })
  const response = await request()
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  assert.deepEqual(state.schemas.slice(1).map((schema) => schema.required), [
    ['personalitySummary', 'studyRecommendations'], ['studyRecommendations']
  ])
  assert.equal(state.writes.length, 1)
  const { analysis } = await response.json()
  assert.deepEqual(analysis.personalitySummary, personalitySummary)
  assert.deepEqual(analysis.studyRecommendations.slice(0, 2).map(({ degree }) => degree), ['Master informatique', 'Doctorat informatique'])
})

test('structured model parts reconstruct a JSON reply without thoughts or partial results', () => {
  const candidate = { finishReason: 'STOP', content: { parts: [
    { thought: true, text: 'Considered alternatives.' }, { text: '{"recommendation":"' }, { text: 'licence"}' }
  ] } }
  assert.deepEqual(JSON.parse(zeliaGeminiText({ candidates: [candidate] }, '')), { recommendation: 'licence' })
  assert.equal(zeliaGeminiText({ candidates: [{ ...candidate, finishReason: 'MAX_TOKENS' }] }), '')
})
