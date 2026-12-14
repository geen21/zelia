import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import {
  AGREEMENT_LEVELS, getAnswerChoices, getAnswerChoiceIndex, isComparativeQuestion,
  isDilemmaQuestion, parseAnswer, stripAnswerStrength
} from '../../client/src/lib/questionScale.js'
import { AXES, PERSONAS, computePersonaFromAnswers } from '../../client/src/lib/personas.js'
import { currentProgressAnswers, hasDeclaredInterest, isCurrentOrientationBank } from '../../client/src/lib/orientationBank.js'
import { questions as browserQuestions } from '../../client/scripts/fixtures/orientation-bank-v7.mjs'
import { buildOrientationQuestionnaireContext, QUESTIONNAIRE_NUANCE_INSTRUCTION, resolveInterpretation } from '../utils/orientationQuestionnaireContext.js'

const db = new PGlite()
try {
  await db.exec(`
    CREATE TABLE public.questions (
      id bigint PRIMARY KEY, content text NOT NULL, category text NOT NULL,
      questionnaire_type text NOT NULL, interpretations jsonb NOT NULL
    );
    CREATE TABLE public.user_responses (
      question_id bigint REFERENCES public.questions(id), response text NOT NULL
    );
  `)
  await db.exec(await readFile(new URL('../database/migrate_questions_v2.sql', import.meta.url), 'utf8'))
  await db.query('INSERT INTO public.user_responses VALUES ($1, $2)', [301, 'Un peu : Le préparer en groupe'])
  const originalQuestions = (await db.query('SELECT * FROM public.questions ORDER BY id')).rows
  const originalResponses = (await db.query('SELECT * FROM public.user_responses')).rows
  const migration = await readFile(new URL('../database/migrate_questions_v3.sql', import.meta.url), 'utf8')
  await db.exec(migration)
  const { rows: questions } = await db.query("SELECT * FROM public.questions WHERE questionnaire_type = 'inscription_v3' ORDER BY id")
  assert.equal(questions.length, 20)
  assert.equal(new Set(questions.map((question) => question.content)).size, 20)
  assert.deepEqual(questions.map((question) => question.id), Array.from({ length: 20 }, (_, index) => 400 + index))
  assert.equal(questions.filter((question) => question.category === 'interest').length, 10)
  for (const axis of AXES) {
    const axisQuestions = questions.filter((question) => question.category === axis.id)
    assert.equal(axisQuestions.length, 2)
    assert.deepEqual(axisQuestions.map((question) => question.options[0].value).sort(), [...axis.poles].sort())
  }
  assert.deepEqual([...new Set(questions.filter((question) => question.category === 'interest').map((question) => question.options[0].value))].sort(), ['A', 'E', 'I', 'R', 'S'])

  for (const question of questions) {
    assert.ok(question.content.length <= 95, `Statement too long: ${question.content}`)
    assert.equal(new Set(question.options.map((option) => option.value)).size, 1)
    assert.deepEqual(question.options.map(({ label, level }) => ({ label, level })), AGREEMENT_LEVELS)
    assert.deepEqual(getAnswerChoices(question).map((choice) => choice.answer), [...AGREEMENT_LEVELS].reverse().map(({ label }) => label))
    for (const { label, level } of AGREEMENT_LEVELS) {
      assert.ok(question.interpretations[label], `Missing interpretation for ${question.id}/${label}`)
      assert.equal(parseAnswer(question, label).signed, [-2, -1, 1, 2][level])
    }
    assert.equal(parseAnswer(question, 'Un peu : ancien choix'), null)
  }
  for (const persona of PERSONAS) {
    const answers = Object.fromEntries(questions.map((question) => [
      question.id,
      question.category === 'interest' || question.options[0].value === persona.signature[question.category]
        ? 'Carrément'
        : 'Pas du tout'
    ]))
    assert.equal(computePersonaFromAnswers(questions, answers).persona.slug, persona.slug)
  }

  await db.exec(migration)
  assert.deepEqual((await db.query('SELECT * FROM public.questions WHERE id < 400 ORDER BY id')).rows, originalQuestions)
  assert.deepEqual((await db.query('SELECT * FROM public.user_responses')).rows, originalResponses)
  assert.deepEqual((await db.query("SELECT * FROM public.questions WHERE questionnaire_type = 'inscription_v3' ORDER BY id")).rows, questions)
  const { rows: [historical] } = await db.query(`
    SELECT q.content, q.interpretations, r.response
    FROM public.questions q JOIN public.user_responses r ON r.question_id = q.id
  `)
  assert.equal(historical.content, 'Pour un exposé noté, tu préfères...')
  assert.ok(historical.interpretations[stripAnswerStrength(historical.response)])

  await db.query('INSERT INTO public.user_responses VALUES ($1, $2)', [400, 'Carrément'])
  const beforeV4 = (await db.query('SELECT * FROM public.questions ORDER BY id')).rows
  const responsesBeforeV4 = (await db.query('SELECT * FROM public.user_responses ORDER BY question_id')).rows
  const v4Migration = await readFile(new URL('../database/migrate_questions_v4.sql', import.meta.url), 'utf8')
  await db.exec(v4Migration)
  const { rows: dilemmas } = await db.query("SELECT * FROM public.questions WHERE questionnaire_type = 'inscription_v4' ORDER BY id")
  assert.equal(dilemmas.length, 20)
  assert.deepEqual(dilemmas.map((q) => q.id), Array.from({ length: 20 }, (_, i) => 500 + i))
  assert.equal(new Set(dilemmas.map((q) => q.content)).size, 20)
  const exposure = {}
  const sideExposure = {}
  for (const q of dilemmas) {
    assert.ok(isDilemmaQuestion(q))
    assert.ok(q.content.length <= 95, `Dilemma too long: ${q.content}`)
    const choices = getAnswerChoices(q)
    assert.equal(q.options.length, 2)
    assert.equal(choices.length, 2)
    assert.deepEqual(choices.map((c) => c.label), q.options.map((o) => o.label))
    assert.deepEqual(choices.map((c) => c.strength), [2, 2])
    assert.equal(new Set(choices.map((c) => c.value)).size, 2)
    assert.equal(new Set(choices.map((c) => c.label)).size, 2)
    for (const c of choices) {
      const parsed = parseAnswer(q, c.answer)
      assert.equal(parsed.value, c.value)
      assert.equal(parsed.signed, c.strength)
      assert.notEqual(parsed.alternative, c.value)
      assert.equal(getAnswerChoiceIndex(q, c.answer), c.index)
      assert.match(q.interpretations[c.answer], /Activité choisie/)
      assert.match(q.interpretations[c.answer], /pas un rejet absolu/)
      assert.doesNotMatch(q.interpretations[c.answer], /infirmier|métiers?\s/i)
    }
    for (const invalid of ['Carrément', 'Plutôt oui', 'inconnu', undefined]) {
      assert.equal(parseAnswer(q, invalid), null)
      assert.equal(getAnswerChoiceIndex(q, invalid), -1)
    }
    if (q.category === 'interest') {
      for (const [side, c] of choices.entries()) {
        exposure[c.value] = (exposure[c.value] || 0) + 1
        sideExposure[c.value] ||= [0, 0]
        sideExposure[c.value][side] += 1
      }
    }
  }
  assert.deepEqual(Object.keys(exposure).sort(), ['A', 'C', 'E', 'I', 'R', 'S'])
  assert.ok(Object.values(exposure).every((count) => count >= 3 && count <= 4))
  assert.ok(Object.values(sideExposure).every(([a, b]) => Math.abs(a - b) <= 1))
  for (const axis of AXES) {
    const axisQuestions = dilemmas.filter((q) => q.category === axis.id)
    assert.equal(axisQuestions.length, 2)
    assert.deepEqual(axisQuestions.map((q) => q.options[0].value).sort(), [...axis.poles].sort())
    for (const q of axisQuestions) {
      assert.deepEqual([...new Set(q.options.map((o) => o.value))].sort(), [...axis.poles].sort())
    }
  }
  for (const persona of PERSONAS) {
    const answers = Object.fromEntries(dilemmas.map((q) => [
      q.id,
      getAnswerChoices(q).find((c) => c.strength === 2 && (q.category === 'interest' || c.value === persona.signature[q.category])).answer
    ]))
    const result = computePersonaFromAnswers(dilemmas, answers)
    assert.equal(result.persona.slug, persona.slug)
    assert.ok(Object.values(result.axisStrength).every((s) => s === 'nette'))
  }
  const allFirst = Object.fromEntries(dilemmas.map((q) => [q.id, getAnswerChoices(q)[0].answer]))
  const allLast = Object.fromEntries(dilemmas.map((q) => [q.id, getAnswerChoices(q)[1].answer]))
  const firstProfile = computePersonaFromAnswers(dilemmas, allFirst)
  assert.ok(Object.values(firstProfile.axisStrength).every((s) => s === 'equilibre'))
  assert.equal(firstProfile.persona.slug, computePersonaFromAnswers(dilemmas, allLast).persona.slug)
  const care = dilemmas.find((q) => q.id === 501)
  for (const position of [0, 1]) {
    const c = getAnswerChoices(care)[position]
    const result = computePersonaFromAnswers([care], { [care.id]: c.answer })
    assert.equal(result.interests[c.value], 1)
    assert.equal(result.interests[parseAnswer(care, c.answer).alternative], 0)
    assert.deepEqual(result.lowerPriorityInterests, [], 'One choice must not deprioritize a whole family.')
  }
  // Prefer transmission/animation, but not care. The model must receive that distinction.
  const interestQuestions = dilemmas.filter((q) => q.category === 'interest')
  const relativeAnswers = Object.fromEntries(interestQuestions.map((q) => [
    q.id,
    getAnswerChoices(q).find((c) => c.strength === 2 && (q.id === 501 ? c.value === 'R' : q.options.some((o) => o.value === 'S') ? c.value === 'S' : c.index === 0)).answer
  ]))
  const evidence = interestQuestions.map((q) => ({ question_id: q.id, response: relativeAnswers[q.id], questions: q }))
  const context = buildOrientationQuestionnaireContext(evidence)
  assert.match(context.interestSummary, /transmission/)
  assert.doesNotMatch(context.interestSummary, /soin|infirmier/)
  assert.match(context.interestInstruction, /sans associer automatiquement une famille ou un persona à un secteur ou à un métier/)
  assert.doesNotMatch(context.interestInstruction, /infirmier|programmation|goût du sport|sans intérêt explicite pour les soins/)
  assert.match(context.interestInstruction, /Dépriorise-les progressivement, sans exclusion définitive/)
  assert.match(QUESTIONNAIRE_NUANCE_INSTRUCTION, /une réponse isolée ne doit jamais exclure un secteur/)
  const scored = computePersonaFromAnswers(interestQuestions, relativeAnswers)
  for (const [code, score] of Object.entries(scored.interests)) {
    const comparisons = interestQuestions.filter((q) => q.options.some((o) => o.value === code))
    const wins = comparisons.filter((q) => parseAnswer(q, relativeAnswers[q.id]).value === code).length
    assert.equal(score, wins / comparisons.length, `Unnormalised score for ${code}`)
  }
  const balanced = interestQuestions.slice(0, 1).concat(interestQuestions.slice(0, 1).map((q) => ({ ...q, id: 999 })))
  const neutral = computePersonaFromAnswers(balanced, { [balanced[0].id]: balanced[0].options[0].label, 999: balanced[1].options[1].label })
  assert.deepEqual(neutral.topInterests, [], 'Ties must not invent a dominant interest.')
  assert.deepEqual(neutral.lowerPriorityInterests, [])

  await db.exec(v4Migration)
  assert.deepEqual((await db.query('SELECT * FROM public.questions WHERE id < 500 ORDER BY id')).rows, beforeV4)
  assert.deepEqual((await db.query('SELECT * FROM public.user_responses ORDER BY question_id')).rows, responsesBeforeV4)
  assert.deepEqual((await db.query("SELECT * FROM public.questions WHERE questionnaire_type = 'inscription_v4' ORDER BY id")).rows, dilemmas)
  // An already-applied four-option v4 migration may have saved prefixed answers.
  const initialOptions = care.options.flatMap((o) => [
    { ...o, label: `Clairement : ${o.label}`, strength: 2 },
    { ...o, label: `Plutôt : ${o.label}`, strength: 1 }
  ])
  const initialQuestion = { ...care, options: initialOptions }
  assert.equal(getAnswerChoices(initialQuestion).length, 2, 'Even the initial v4 database must show only two activities.')
  const initialInterpretations = Object.fromEntries(initialOptions.map((o) => [o.label, `Interprétation de ${o.label}`]))
  for (const choice of getAnswerChoices(initialQuestion)) {
    assert.equal(parseAnswer(initialQuestion, choice.answer).signed, 2, 'A direct binary choice must not become a weak choice on the initial v4 database.')
    assert.equal(resolveInterpretation(initialInterpretations, choice.answer), initialInterpretations[`Clairement : ${choice.answer}`])
  }
  for (const option of initialOptions) {
    assert.equal(parseAnswer(initialQuestion, option.label).signed, option.strength)
    assert.equal(parseAnswer(care, option.label).signed, option.strength)
    assert.equal(getAnswerChoiceIndex(care, option.label), care.options.findIndex((o) => o.value === option.value))
  }
  const historicalV4Answer = initialOptions[1].label
  await db.query('UPDATE public.questions SET options = $1, interpretations = $2 WHERE id = $3', [
    JSON.stringify(initialOptions), JSON.stringify({ [historicalV4Answer]: 'Préférence légère pour les soins, pas une aptitude.' }), care.id
  ])
  await db.query('INSERT INTO public.user_responses VALUES ($1, $2)', [care.id, historicalV4Answer])
  await db.exec(v4Migration)
  const updatedCare = (await db.query('SELECT * FROM public.questions WHERE id = $1', [care.id])).rows[0]
  assert.equal(updatedCare.options.length, 2)
  assert.ok(updatedCare.interpretations[historicalV4Answer], 'Do not erase interpretations of existing v4 answers.')
  assert.equal(parseAnswer(updatedCare, historicalV4Answer).signed, 1)
  assert.equal((await db.query('SELECT response FROM public.user_responses WHERE question_id = $1', [care.id])).rows[0].response, historicalV4Answer)

  const beforeV5 = (await db.query('SELECT * FROM public.questions ORDER BY id')).rows
  const responsesBeforeV5 = (await db.query('SELECT * FROM public.user_responses ORDER BY question_id')).rows
  const v5Migration = await readFile(new URL('../database/migrate_questions_v5.sql', import.meta.url), 'utf8')
  await db.exec(v5Migration)
  const { rows: comparisons } = await db.query("SELECT * FROM public.questions WHERE questionnaire_type = 'inscription_v5' ORDER BY id")
  assert.equal(comparisons.length, 20)
  assert.deepEqual(comparisons.map((q) => q.id), Array.from({ length: 20 }, (_, i) => 600 + i))
  assert.equal(new Set(comparisons.map((q) => q.content)).size, 20)
  const comparisonExposure = {}
  for (const q of comparisons) {
    assert.ok(q.content.length <= 85, `Comparison too long: ${q.content}`)
    // Both options must belong to one shared situation, otherwise they are not a real dilemma.
    assert.match(q.content, /^[^,]+, je préfère .+ plutôt qu['e]/i, `Missing shared context: ${q.content}`)
    assert.doesNotMatch(q.content, /quitte à|malgré|sous la pluie|même /i)
    assert.deepEqual(q.options.map(({ label, level }) => ({ label, level })), AGREEMENT_LEVELS)
    assert.equal(new Set(q.options.map((o) => o.value)).size, 1)
    assert.equal(new Set(q.options.map((o) => o.alternative)).size, 1)
    assert.notEqual(q.options[0].value, q.options[0].alternative)
    const choices = getAnswerChoices(q)
    assert.deepEqual(choices.map((c) => c.label), ['Carrément', 'Plutôt oui', 'Plutôt pas', 'Pas du tout'])
    assert.deepEqual(choices.map((c) => c.level), [3, 2, 1, 0])
    assert.deepEqual(getAnswerChoices({ ...q, options: [...q.options].reverse() }), choices)
    for (const [index, choice] of choices.entries()) {
      const parsed = parseAnswer(q, choice.answer)
      assert.equal(parsed.signed, [2, 1, -1, -2][index])
      assert.equal(parsed.alternative, q.options[0].alternative)
      assert.equal(getAnswerChoiceIndex(q, choice.answer), index)
      const interpretation = resolveInterpretation(q.interpretations, choice.answer)
      assert.match(interpretation, /Préférence (nette|légère)/)
      assert.match(interpretation, /pas un rejet absolu/)
      if (q.category === 'interest') {
        const score = computePersonaFromAnswers([q], { [q.id]: choice.answer })
        assert.equal(score.interests[parsed.value], [1, 0.75, 0.25, 0][index])
        assert.equal(score.interests[parsed.alternative], [0, 0.25, 0.75, 1][index])
        assert.deepEqual(score.lowerPriorityInterests, [], 'One disagreement must not deprioritize a whole family.')
      } else {
        const axis = AXES.find((a) => a.id === q.category)
        const score = computePersonaFromAnswers([q], { [q.id]: choice.answer })
        assert.equal(score.axisScores[axis.id], (parsed.value === axis.poles[0] ? 1 : -1) * parsed.signed)
      }
    }
    for (const invalid of ['Clairement A', 'Plutôt B', 'inconnu', historicalV4Answer]) {
      assert.equal(parseAnswer(q, invalid), null)
      assert.equal(getAnswerChoiceIndex(q, invalid), -1)
    }
    if (q.category === 'interest') {
      for (const code of [q.options[0].value, q.options[0].alternative]) {
        comparisonExposure[code] = (comparisonExposure[code] || 0) + 1
      }
    }
  }
  const contexts = comparisons.map((q) => q.content.split(',')[0].toLowerCase())
  assert.equal(new Set(contexts).size, comparisons.length, 'Each dilemma must use a different situation.')
  assert.deepEqual(Object.keys(comparisonExposure).sort(), ['A', 'C', 'E', 'I', 'R', 'S'])
  assert.ok(Object.values(comparisonExposure).every((count) => count >= 3 && count <= 4))
  for (const axis of AXES) {
    const axisQuestions = comparisons.filter((q) => q.category === axis.id)
    assert.equal(axisQuestions.length, 2)
    assert.deepEqual(axisQuestions.map((q) => q.options[0].value).sort(), [...axis.poles].sort())
    assert.deepEqual(axisQuestions.map((q) => q.options[0].alternative).sort(), [...axis.poles].sort())
  }
  for (const persona of PERSONAS) {
    const answers = Object.fromEntries(comparisons.map((q) => [
      q.id,
      q.category === 'interest' || q.options[0].value === persona.signature[q.category] ? 'Carrément' : 'Pas du tout'
    ]))
    const result = computePersonaFromAnswers(comparisons, answers)
    assert.equal(result.persona.slug, persona.slug)
    assert.ok(Object.values(result.axisStrength).every((s) => s === 'nette'))
  }
  for (const label of AGREEMENT_LEVELS.map((l) => l.label)) {
    const answers = Object.fromEntries(comparisons.map((q) => [q.id, label]))
    assert.ok(Object.values(computePersonaFromAnswers(comparisons, answers).axisStrength).every((s) => s === 'equilibre'))
  }
  const v5Interests = comparisons.filter((q) => q.category === 'interest')
  // Coaching, teaching and welcoming are preferred, but the hospital care side is rejected.
  const noCareAnswers = Object.fromEntries(v5Interests.map((q) => [q.id, [609, 611, 619].includes(q.id) ? 'Pas du tout' : 'Carrément']))
  const v5Profile = computePersonaFromAnswers(v5Interests, noCareAnswers)
  for (const [code, score] of Object.entries(v5Profile.interests)) {
    const related = v5Interests.filter((q) => [q.options[0].value, q.options[0].alternative].includes(code))
    const wins = related.filter((q) => {
      const parsed = parseAnswer(q, noCareAnswers[q.id])
      return (parsed.signed > 0 ? parsed.value : parsed.alternative) === code
    }).length
    assert.equal(score, wins / related.length, `Unnormalised comparative score for ${code}`)
  }
  const v5Context = buildOrientationQuestionnaireContext(v5Interests.map((q) => ({
    question_id: q.id, response: noCareAnswers[q.id], questions: q
  })))
  assert.match(v5Context.interestSummary, /transmission/)
  assert.doesNotMatch(v5Context.interestSummary, /soin|infirmier/)
  assert.match(v5Context.interestInstruction, /normalisées par le nombre de comparaisons/)
  const careQuestion = comparisons.find((q) => q.id === 619)
  assert.match(resolveInterpretation(careQuestion.interpretations, 'Carrément'), /pour : S'occuper des patients/)
  assert.match(resolveInterpretation(careQuestion.interpretations, 'Pas du tout'), /pour : Travailler en laboratoire/)
  assert.match(QUESTIONNAIRE_NUANCE_INSTRUCTION, /ce ne sont pas des rejets des deux activités/)
  await db.exec(v5Migration)
  assert.deepEqual((await db.query('SELECT * FROM public.questions WHERE id < 600 ORDER BY id')).rows, beforeV5)
  assert.deepEqual((await db.query('SELECT * FROM public.user_responses ORDER BY question_id')).rows, responsesBeforeV5)
  assert.deepEqual((await db.query("SELECT * FROM public.questions WHERE questionnaire_type = 'inscription_v5' ORDER BY id")).rows, comparisons)
  await db.query('INSERT INTO public.user_responses VALUES ($1, $2)', [601, 'Pas du tout'])
  const beforeV6 = (await db.query('SELECT * FROM public.questions ORDER BY id')).rows
  const responsesBeforeV6 = (await db.query('SELECT * FROM public.user_responses ORDER BY question_id')).rows
  const v6Migration = await readFile(new URL('../database/migrate_questions_v6.sql', import.meta.url), 'utf8')
  await db.exec(v6Migration)
  const v6Query = "SELECT * FROM public.questions WHERE questionnaire_type = 'inscription_v6' ORDER BY id"
  const { rows: v6 } = await db.query(v6Query)
  assert.deepEqual(v6.map((q) => q.id), Array.from({ length: 20 }, (_, i) => 700 + i))
  assert.equal(isCurrentOrientationBank(v6.map((q) => ({ ...q, contenu: q.content }))), false)
  assert.equal(isCurrentOrientationBank(comparisons.map((q) => ({ ...q, contenu: q.content }))), false)
  const cached = { 700: 'Carrément', 800: 'Plutôt pas', 801: 'Je ne sais pas', 802: 'Non' }
  assert.deepEqual(currentProgressAnswers({ version: 'orientation-flow-v5-20', answers: cached }), {})
  assert.deepEqual(currentProgressAnswers({ version: 'orientation-flow-v6-20', answers: cached }), {})
  assert.deepEqual(currentProgressAnswers({ version: 'orientation-flow-v7-20', answers: cached }), { 800: 'Plutôt pas', 801: 'Je ne sais pas' })
  const review = await readFile(new URL('../database/orientation_decisions_v6.md', import.meta.url), 'utf8')
  const grid = [...review.matchAll(/^\| (\d+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)]
  assert.deepEqual(grid.map(([, id]) => Number(id)), v6.map((q) => q.id), 'Review every decision without the setting.')
  const decisionKey = (sides) => sides.map((side) => side.trim().toLocaleLowerCase('fr')).sort().join(' / ')
  const gridDecisions = grid.map(([, , tradeoff]) => {
    const sides = tradeoff.split(' / ')
    assert.equal(sides.length, 2)
    return decisionKey(sides)
  })
  assert.equal(new Set(gridDecisions).size, 20, 'Changing the setting or reversing the editorial decision is not a new purpose.')
  assert.equal(new Set(grid.map(([, , , information]) => information)).size, 20, 'What is learned must be distinct.')
  const questionDecisions = new Set()
  const extractTradeoff = (content) => (
    content.match(/^Tu préfères (.+) plutôt qu(?:e |’)(.+)\s\?$/u)
    || content.match(/^Tu préfères (.+) (?:aux? |à )(.+)\s\?$/u)
    || content.match(/^Tu te vois plus (.+) qu(?:e |’)(.+)\s\?$/u)
  )
  for (const [i, q] of v6.entries()) {
    const [, first, second] = extractTradeoff(q.content) || []
    assert.ok(first && second && q.content.length <= 60, `Expected one short natural comparative question (<= 60 chars): ${q.content}`)
    questionDecisions.add(decisionKey([first, second]))
    const prior = comparisons[i]
    assert.equal(q.category, prior.category)
    assert.deepEqual(q.options.map(({ activity, ...scoring }) => scoring), prior.options, 'Preserve both pole directions, relative scoring and six-family exposures.')
    assert.deepEqual(getAnswerChoices(q).map((choice) => choice.label), ['Carrément', 'Plutôt oui', 'Plutôt pas', 'Pas du tout'])
    const [against, mildlyAgainst, mildlyFor, inFavor] = q.options.map((o) => o.activity)
    assert.ok(inFavor && against && inFavor !== against)
    assert.equal(mildlyFor, inFavor)
    assert.equal(mildlyAgainst, against)
    for (const { label, level, activity } of q.options) {
      assert.doesNotMatch(activity, /[();]|\bmétiers?\b/i)
      const alternative = level >= 2 ? against : inFavor
      const strength = level === 0 || level === 3 ? 'nette' : 'légère'
      assert.ok(q.interpretations[label].startsWith(`Préférence ${strength} dans cette comparaison pour : ${activity}. Alternative moins choisie : ${alternative}.`))
      assert.match(q.interpretations[label], /pas un rejet absolu ni une aptitude mesurée/)
      const context = buildOrientationQuestionnaireContext([{ question_id: q.id, questions: q, response: label }])
      assert.equal(context.observations.length, 1)
      assert.ok(context.observations[0].includes(activity) && context.observations[0].includes(strength))
      assert.ok(!context.observations[0].includes(alternative))
      if (q.category === 'interest') {
        assert.deepEqual(context.signals, { [`r${q.id}`]: activity })
        assert.equal(context.evidence.support[`r${q.id}`], strength === 'nette' ? 2 : 0.75)
      }
    }
  }
  assert.equal(questionDecisions.size, 20, 'Do not repeat a question by changing only the setting or switching sides.')
  const socialMechanics = v6.find(({ id }) => id === 701)
  assert.deepEqual(socialMechanics.options.map((o) => o.activity), [
    'Travailler dans la mécanique et la réparation', 'Travailler dans la mécanique et la réparation',
    'Travailler dans le social et l’accompagnement', 'Travailler dans le social et l’accompagnement'
  ])
  for (const persona of PERSONAS) {
    for (const mode of ['signature', 'nuanced', 'balanced']) {
      function profile(bank) {
        return computePersonaFromAnswers(bank, Object.fromEntries(bank.map((q, i) => {
          const favor = q.category === 'interest' ? i % 3 === 0 : q.options[0].value === persona.signature[q.category]
          const label = mode === 'balanced' ? 'Plutôt oui'
            : mode === 'nuanced' ? favor ? 'Plutôt oui' : 'Plutôt pas' : favor ? 'Carrément' : 'Pas du tout'
          return [q.id, label]
        })))
      }
      assert.deepEqual(profile(v6), profile(comparisons), `${persona.slug}/${mode}: v6 scores or ranking changed`)
    }
  }
  // Re-running v6 must replace already-migrated v6 wording/options/interpretations in place, even with saved responses.
  await db.query("UPDATE public.questions SET content = 'Ancienne formulation v6' WHERE id IN (703, 705, 711, 719)")
  await db.query('INSERT INTO public.user_responses VALUES ($1, $2)', [703, 'Plutôt oui'])
  await db.exec(v6Migration)
  assert.deepEqual((await db.query(v6Query)).rows, v6)
  assert.deepEqual((await db.query('SELECT * FROM public.questions WHERE id < 700 ORDER BY id')).rows, beforeV6)
  assert.deepEqual((await db.query('SELECT * FROM public.user_responses WHERE question_id < 700 ORDER BY question_id')).rows, responsesBeforeV6)

  const beforeV7 = (await db.query('SELECT * FROM public.questions ORDER BY id')).rows
  const v7Migration = await readFile(new URL('../database/migrate_questions_v7.sql', import.meta.url), 'utf8')
  await db.exec(v7Migration)
  const v7Query = "SELECT * FROM public.questions WHERE questionnaire_type = 'inscription_v7' ORDER BY id"
  const { rows: v7 } = await db.query(v7Query)
  const apiBank = v7.map(({ id, content: contenu, category, options }) => ({ id, contenu, category, options }))
  assert.deepEqual(apiBank, browserQuestions, 'Browser fixtures must match the migrated question bank.')
  assert.ok(isCurrentOrientationBank(apiBank))
  assert.equal(isCurrentOrientationBank(apiBank.map((q, i) => i === 3 ? { ...q, options: null } : q)), false)
  assert.equal(isCurrentOrientationBank(apiBank.map((q, i) => i === 3 ? { ...q, options: q.options.slice(0, 4) } : q)), false)
  const publishedWithoutStoredAlternatives = apiBank.map((question) => ({
    ...question,
    options: question.options.map((option) => {
      const current = { ...option }
      delete current.alternative
      if (question.category !== 'interest' && option.level != null && option.level < 2) current.activity = null
      return current
    })
  }))
  assert.ok(isCurrentOrientationBank(publishedWithoutStoredAlternatives))
  assert.equal(parseAnswer(publishedWithoutStoredAlternatives[0], 'Pas du tout').alternative, 'tete')
  assert.equal(computePersonaFromAnswers(
    publishedWithoutStoredAlternatives,
    { [publishedWithoutStoredAlternatives[0].id]: 'Pas du tout' }
  ).profile.hands_mind, 'tete')
  assert.equal(new Set(v7.map(({ content }) => content)).size, 20)
  const interests = v7.filter((q) => q.category === 'interest')
  assert.equal(interests.length, 15)
  assert.deepEqual([...new Set(interests.map((q) => q.options[0].value))].sort(), ['A', 'C', 'E', 'I', 'R', 'S'])
  for (const axis of AXES) {
    const [question] = v7.filter((q) => q.category === axis.id)
    assert.ok(question)
    assert.ok(isComparativeQuestion(question))
    assert.deepEqual([question.options[0].value, question.options[0].alternative].sort(), [...axis.poles].sort())
  }
  const labels = ['Carrément', 'Plutôt oui', 'Je ne sais pas', 'Plutôt pas', 'Pas du tout']
  for (const question of v7) {
    assert.ok(question.content.endsWith(' ?'), question.content)
    if (question.category === 'interest') {
      assert.equal(isComparativeQuestion(question), false)
      assert.ok(question.options.every((option) => !option.alternative))
    } else {
      assert.ok(isComparativeQuestion(question))
      assert.ok(question.options.filter(({ level }) => level != null).every((option) =>
        option.alternative && option.alternative !== option.value))
    }
    const shuffled = { ...question, options: [...question.options].reverse() }
    assert.deepEqual(getAnswerChoices(shuffled).map(({ label }) => label), labels)
    for (const [index, response] of labels.entries()) {
      assert.equal(getAnswerChoiceIndex(question, response), index)
      assert.equal(parseAnswer(shuffled, response)?.signed, [2, 1, undefined, -1, -2][index])
      const result = buildOrientationQuestionnaireContext([{ question_id: question.id, questions: question, response }])
      const positiveInterest = question.category === 'interest' && index < 2
      assert.equal(hasDeclaredInterest([question], { [question.id]: response }), positiveInterest)
      if (question.category === 'interest') {
        assert.deepEqual(result.observations, index === 2 ? [] : [question.interpretations[response]])
        assert.deepEqual(result.strengths, [])
        assert.equal(result.requiresCareerDomain, !positiveInterest)
        assert.deepEqual(result.signals, positiveInterest
          ? { [`r${question.id}`]: question.options.find((option) => option.level === 3).activity }
          : {})
      } else {
        assert.equal(result.observations.length, index === 2 ? 0 : 1)
        assert.match(result.observations[0] || '', index === 2 ? /^$/ : /préférence/)
        assert.deepEqual(result.strengths, [])
      }
    }
  }
  const responsesFor = (answers) => v7.map((q) => ({
    question_id: q.id, questions: q, response: answers[q.id] || 'Je ne sais pas'
  }))
  for (const [first, second] of [[801, 805], [803, 809], [815, 809], [803, 807]]) {
    const both = buildOrientationQuestionnaireContext(responsesFor({ [first]: 'Carrément', [second]: 'Plutôt oui' }))
    assert.deepEqual(both.evidence.support, { [`r${first}`]: 2, [`r${second}`]: 1 })
    const one = buildOrientationQuestionnaireContext(responsesFor({ [first]: 'Pas du tout', [second]: 'Plutôt oui' }))
    assert.deepEqual(one.evidence.support, { [`r${second}`]: 1 })
    assert.equal(both.persona.slug, one.persona.slug)
  }
  const uncertain = buildOrientationQuestionnaireContext(responsesFor({ 802: 'Pas du tout', 814: 'Plutôt pas' }), { strongSubjects: ['Maths'] })
  assert.equal(uncertain.persona.slug, 'polyvalent')
  assert.equal(uncertain.axisSummary, '')
  assert.deepEqual(uncertain.signals, {}, 'No profession can be inferred from a refusal, a subject or an unanswered pole.')
  const unknown = Object.fromEntries(v7.map(({ id }) => [id, 'Je ne sais pas']))
  assert.deepEqual(computePersonaFromAnswers(v7, { ...unknown, 804: 'Carrément' }).interests, {})
  for (const axis of AXES) {
    const question = v7.find((candidate) => candidate.category === axis.id)
    const strongest = question.options.find((option) => option.level === 3)
    const first = computePersonaFromAnswers(v7, { ...unknown, [question.id]: 'Carrément' })
    const second = computePersonaFromAnswers(v7, { ...unknown, [question.id]: 'Pas du tout' })
    assert.equal(first.profile[axis.id], strongest.value)
    assert.equal(second.profile[axis.id], strongest.alternative)
  }
  for (const persona of PERSONAS) {
    const answers = Object.fromEntries(v7.map((q) => [q.id, q.category === 'interest' ? 'Je ne sais pas'
      : q.options[0].value === persona.signature[q.category] ? 'Carrément' : 'Pas du tout']))
    assert.equal(computePersonaFromAnswers(v7, answers).persona.slug, persona.slug)
  }
  await db.query('INSERT INTO public.user_responses VALUES ($1, $2)', [803, 'Je ne sais pas'])
  const withV7Responses = (await db.query('SELECT * FROM public.user_responses ORDER BY question_id')).rows
  await db.exec(`UPDATE public.questions SET options = (
    SELECT jsonb_agg(option_value ORDER BY
      CASE option_value ->> 'label'
        WHEN 'Pas du tout' THEN 0 WHEN 'Plutôt pas' THEN 1
        WHEN 'Plutôt oui' THEN 2 WHEN 'Carrément' THEN 3
        ELSE 4
      END)
    FROM jsonb_array_elements(options) existing(option_value)
  ) WHERE questionnaire_type = 'inscription_v7'`)
  await db.exec(v7Migration)
  assert.deepEqual((await db.query(v7Query)).rows, v7)
  assert.deepEqual((await db.query('SELECT * FROM public.questions WHERE id < 800 ORDER BY id')).rows, beforeV7)
  assert.deepEqual((await db.query('SELECT * FROM public.user_responses ORDER BY question_id')).rows, withV7Responses)
  await db.exec("UPDATE public.questions SET questionnaire_type = 'other' WHERE id = 801")
  await assert.rejects(db.exec(v7Migration), /already used/)
  await db.exec('ROLLBACK')
  assert.equal((await db.query('SELECT questionnaire_type FROM public.questions WHERE id = 801')).rows[0].questionnaire_type, 'other')

  await db.exec("UPDATE public.questions SET questionnaire_type = 'other' WHERE id = 701")
  await assert.rejects(db.exec(v6Migration), /already used/)
  await db.exec('ROLLBACK')
  assert.equal((await db.query('SELECT questionnaire_type FROM public.questions WHERE id = 701')).rows[0].questionnaire_type, 'other')
  await db.exec("UPDATE public.questions SET questionnaire_type = 'other' WHERE id = 600")
  await assert.rejects(db.exec(v5Migration), /already used/)
  await db.exec('ROLLBACK')
  assert.equal((await db.query('SELECT questionnaire_type FROM public.questions WHERE id = 600')).rows[0].questionnaire_type, 'other')

  await db.exec("UPDATE public.questions SET questionnaire_type = 'other' WHERE id = 500")
  await assert.rejects(db.exec(v4Migration), /already used/)
  await db.exec('ROLLBACK')
  assert.equal((await db.query('SELECT questionnaire_type FROM public.questions WHERE id = 500')).rows[0].questionnaire_type, 'other')

  await db.exec("UPDATE public.questions SET questionnaire_type = 'other' WHERE id = 400")
  await assert.rejects(db.exec(migration), /already used/)
  await db.exec('ROLLBACK')
  assert.equal((await db.query('SELECT questionnaire_type FROM public.questions WHERE id = 400')).rows[0].questionnaire_type, 'other')
  console.log('Orientation v3–v7: explicit comparisons, independent activities, unanswered preferences, scoring, idempotence and historical answers verified.')
} finally {
  await db.close()
}
