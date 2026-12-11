import { AXES, computePersonaFromAnswers } from '../../client/src/lib/personas.js'
import { INTEREST_LABELS, isDilemmaQuestion, parseAnswer, stripAnswerStrength } from '../../client/src/lib/questionScale.js'

const approachLabels = {
  mains: 'Essayer par toi-même', tete: 'Analyser avant d’agir',
  solo: 'Avancer en autonomie', equipe: 'Travailler avec les autres',
  creatif: 'Imaginer des variantes', structure: 'Suivre une méthode',
  terrain: 'Changer de cadre', bureau: 'Avoir des repères stables',
  audace: 'Tenter une autre voie', securite: 'Anticiper les difficultés'
}
const strengthQualities = {
  mains: 'Pragmatisme', tete: 'Analyse',
  solo: 'Autonomie', equipe: 'Coopération',
  creatif: 'Créativité', structure: 'Rigueur',
  terrain: 'Dynamisme', bureau: 'Concentration',
  audace: 'Audace', securite: 'Prévoyance'
}
const intensityLabels = { legere: 'légère', moderee: 'modérée', nette: 'nette' }

export function resolveInterpretation(interpretations, response) {
  if (!interpretations || typeof interpretations !== 'object') return null
  const label = stripAnswerStrength(response)
  return interpretations[response] || interpretations[label] || interpretations[`Clairement : ${label}`] || null
}

export const QUESTIONNAIRE_NUANCE_INSTRUCTION = `Dans les questionnaires v5 et v6, chaque question compare deux activités ou façons de travailler. « Carrément » et « Plutôt oui » favorisent la première option, nettement ou légèrement. « Pas du tout » et « Plutôt pas » favorisent l'alternative, nettement ou légèrement : ce ne sont pas des rejets des deux activités. La v4 enregistrait directement l'activité choisie ; ses premiers préfixes « Clairement : » et « Plutôt : » indiquaient une préférence nette ou légère. La v3 utilisait l'adhésion à une affirmation sans comparaison. Les anciennes réponses binaires « Plutôt : <choix> » sont fortes, « Un peu : <choix> » légères. L'activité moins choisie n'est pas détestée ni inaccessible. Croise plusieurs dilemmes avant de déprioriser une piste ; une réponse isolée ne doit jamais exclure un secteur. Un axe équilibré n'est pas un trait marqué. Ces réponses sont des préférences relatives, pas des aptitudes mesurées ni un test psychométrique validé.`

export function buildOrientationQuestionnaireContext(responses, searchProfile = {}, careerAspiration = '') {
  const questions = responses
    .filter((item) => item.questions)
    .map((item) => ({ ...item.questions, id: item.question_id }))
  const answers = Object.fromEntries(responses.map((item) => [item.question_id, item.response]))
  const { persona, profile, axisScores, axisStrength, topInterests, lowerPriorityInterests } = computePersonaFromAnswers(questions, answers)
  const answered = questions.filter((question) => parseAnswer(question, answers[question.id]))
  const measured = AXES.map((axis) => ({
    ...axis, count: answered.filter((q) => q.category === axis.id).length
  })).filter((axis) => axis.count)
  const strengths = measured
    .filter(({ id, count }) => count >= 2 && ['moderee', 'nette'].includes(axisStrength[id]))
    .sort((a, b) => Math.abs(axisScores[b.id]) - Math.abs(axisScores[a.id]))
    .map(({ id }) => strengthQualities[profile[id]]).slice(0, 4)
  const axisSummary = measured.map(({ id, poles }) => axisStrength[id] === 'equilibre'
    ? `Équilibre entre « ${approachLabels[poles[0]]} » et « ${approachLabels[poles[1]]} »`
    : `${approachLabels[profile[id]]} (préférence ${intensityLabels[axisStrength[id]]})`
  ).join(' ; ')
  const signals = {}
  const approachSignals = {}
  const observations = []
  for (const question of questions) {
    const response = answers[question.id]
    const parsed = parseAnswer(question, response)
    const interpretation = resolveInterpretation(question.interpretations, response)
    if (!response || (!interpretation && !parsed)) continue
    // Older banks store the two sides in prose, including example occupations that were never selected.
    const activity = (Array.isArray(question.options) && question.options.find((option) => option.label === response)?.activity)
      || (typeof interpretation === 'string' && interpretation.match(/(?:dans cette comparaison pour|activité choisie)\s*:\s*([^.(;]+)/iu)?.[1]?.trim())
    const observation = activity || interpretation || `${question.content} — ${response}`
    observations.push(activity && parsed ? `${observation} (préférence ${Math.abs(parsed.signed) === 2 ? 'nette' : 'légère'} dans ce dilemme).` : observation)
    if (!parsed?.alternative && parsed?.signed < 0) continue
    const group = question.category === 'interest' ? signals : approachSignals
    group[`r${question.id}`] = observation
  }
  for (const [prefix, values] of [['matiere', searchProfile.strongSubjects], ['domaine', searchProfile.careerDomains]]) {
    for (const [i, value] of (values || []).entries()) signals[`${prefix}${i + 1}`] = value
  }
  if (careerAspiration) signals.projet = careerAspiration
  if (!Object.keys(signals).length) Object.assign(signals, approachSignals)
  const hasDilemmas = questions.some((question) => isDilemmaQuestion(question)
    || (Array.isArray(question.options) && question.options.some((option) => option.alternative)))
  const interestSummary = topInterests.map((code) => INTEREST_LABELS[code]).join(' ; ')
  const lowerPrioritySummary = lowerPriorityInterests.map((code) => INTEREST_LABELS[code]).join(' ; ')
  const interestInstruction = [
    interestSummary
      ? `Familles d'activités relativement préférées : ${interestSummary}.`
      : `Aucune famille d'activités ne se détache : garde des pistes variées.`,
    lowerPrioritySummary
      ? `Familles moins choisies sur plusieurs comparaisons : ${lowerPrioritySummary}. Dépriorise-les progressivement, sans exclusion définitive ni veto sur une préférence métier explicite.`
      : '',
    `Les familles RIASEC regroupent des activités différentes : retiens seulement celles effectivement choisies dans les réponses détaillées. Croise l'ensemble des réponses et des préférences sans associer automatiquement une famille ou un persona à un secteur ou à un métier. Une activité présente seulement dans une alternative moins choisie n'est pas une envie déclarée.`,
    hasDilemmas
      ? `Le classement provient des réponses enregistrées, normalisées par le nombre de comparaisons de chaque famille. Ce n'est ni un niveau absolu d'intérêt ni une probabilité de réussite. En cas de choix contradictoires, explique l'hésitation plutôt que d'inventer une préférence nette.`
      : ''
  ].filter(Boolean).join(' ')

  return { interestSummary, lowerPrioritySummary, interestInstruction, persona: measured.length ? persona : null, strengths, axisSummary, observations, signals }
}
