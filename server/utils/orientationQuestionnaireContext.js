import { AXES, computePersonaFromAnswers } from '../../client/src/lib/personas.js'
import {
  INTEREST_LABELS, getPreferredActivity, isComparativeQuestion, isDilemmaQuestion,
  isIndependentQuestion, parseAnswer, stripAnswerStrength, UNKNOWN_ANSWER
} from '../../client/src/lib/questionScale.js'

const approachLabels = {
  mains: 'Apprendre en pratiquant', tete: 'Prendre le temps de comprendre',
  solo: 'Avancer en autonomie', equipe: 'Travailler avec les autres',
  creatif: 'Imaginer des variantes', structure: 'Suivre une méthode',
  terrain: 'Travailler sur le terrain', bureau: 'Travailler à un poste fixe',
  audace: 'Ajuster en cours de route', securite: 'Prévoir les étapes à l’avance'
}
const strengthQualities = {
  mains: 'Pragmatisme', tete: 'Analyse',
  solo: 'Autonomie', equipe: 'Coopération',
  creatif: 'Créativité', structure: 'Rigueur',
  terrain: 'Mobilité', bureau: 'Stabilité',
  audace: 'Audace', securite: 'Prévoyance'
}
const intensityLabels = { legere: 'légère', moderee: 'modérée', nette: 'nette' }

function buildEvidence(activities, searchProfile, careerAspiration) {
  const domains = searchProfile.careerDomains || []
  if (!activities.length && !domains.length && !careerAspiration) return null
  const support = Object.fromEntries(activities.map(({ id, strength }) => [id, strength]))
  const signals = {}
  if (careerAspiration) signals.projet = careerAspiration
  for (const { id, label } of activities.sort((a, b) => support[b.id] - support[a.id])) signals[id] = label
  for (const [index, label] of domains.entries()) signals[`domaine${index + 1}`] = label
  return { signals, support }
}

export function resolveInterpretation(interpretations, response) {
  if (!interpretations || typeof interpretations !== 'object') return null
  const label = stripAnswerStrength(response)
  return interpretations[response] || interpretations[label] || interpretations[`Clairement : ${label}`] || null
}

export const QUESTIONNAIRE_NUANCE_INSTRUCTION = `Dans les questionnaires v5 et v6, chaque question compare deux activités ou façons de travailler. « Carrément » et « Plutôt oui » favorisent la première option, nettement ou légèrement. « Pas du tout » et « Plutôt pas » favorisent l'alternative, nettement ou légèrement : ce ne sont pas des rejets des deux activités. La v4 enregistrait directement l'activité choisie ; ses premiers préfixes « Clairement : » et « Plutôt : » indiquaient une préférence nette ou légère. La v3 utilisait l'adhésion à une affirmation sans comparaison. Les anciennes réponses binaires « Plutôt : <choix> » sont fortes, « Un peu : <choix> » légères. L'activité moins choisie n'est pas détestée ni inaccessible. Croise plusieurs dilemmes avant de déprioriser une piste ; une réponse isolée ne doit jamais exclure un secteur. Un axe équilibré n'est pas un trait marqué. Ces réponses sont des préférences relatives, pas des aptitudes mesurées ni un test psychométrique validé.`

const INDEPENDENT_NUANCE_INSTRUCTION = `Chaque question porte sur une seule activité ou façon de travailler. Plusieurs envies peuvent coexister, sans avoir à les départager. Une réponse négative concerne uniquement l'activité citée : elle ne favorise aucune autre activité et n'exclut pas tout un secteur. Les « Je ne sais pas » sont ignorés. Ne déduis aucun trait d'un axe absent ou équilibré. Ces envies ne mesurent pas des aptitudes.`

const MIXED_NUANCE_INSTRUCTION = `Les questions de catégorie interest portent chacune sur une activité : plusieurs envies peuvent coexister et une réponse négative ne favorise aucune autre activité. Les cinq questions de façon de travailler sont des comparaisons explicites : « Carrément » et « Plutôt oui » favorisent la première façon, « Pas du tout » et « Plutôt pas » favorisent précisément l'autre. Ces comparaisons décrivent le style de travail, jamais un secteur ou un métier. Les « Je ne sais pas » sont ignorés.`

export function buildOrientationQuestionnaireContext(responses, searchProfile = {}, careerAspiration = '') {
  const questions = responses
    .filter((item) => item.questions)
    .map((item) => ({ ...item.questions, id: item.question_id }))
  const answers = Object.fromEntries(responses.map((item) => [item.question_id, item.response]))
  const hasIndependentQuestions = questions.some(isIndependentQuestion)
  const hasComparisons = questions.some(isComparativeQuestion)
  const mixed = hasIndependentQuestions && hasComparisons
  const { persona, profile, axisScores, axisStrength, interests, topInterests, lowerPriorityInterests } = computePersonaFromAnswers(questions, answers)
  const answered = questions.filter((question) => parseAnswer(question, answers[question.id]))
  const measured = AXES.map((axis) => ({
    ...axis, count: answered.filter((q) => q.category === axis.id).length
  })).filter((axis) => axis.count && answered.some((q) =>
    q.category === axis.id && (isComparativeQuestion(q) || getPreferredActivity(q, answers[q.id]))))
  const confirmedPoles = measured
    .filter(({ id, count }) => count >= (mixed ? 1 : 2) && ['moderee', 'nette'].includes(axisStrength[id]))
    .sort((a, b) => Math.abs(axisScores[b.id]) - Math.abs(axisScores[a.id]))
    .map(({ id }) => profile[id])
  const strengths = confirmedPoles.slice(0, 4).map((pole) => strengthQualities[pole])
  const axisSummary = measured.map(({ id, poles }) => axisStrength[id] === 'equilibre'
    ? `Équilibre entre « ${approachLabels[poles[0]]} » et « ${approachLabels[poles[1]]} »`
    : `${approachLabels[profile[id]]} (préférence ${intensityLabels[axisStrength[id]]})`
  ).join(' ; ')
  const signals = {}
  const approachSignals = {}
  const activities = []
  const observations = []
  for (const question of questions) {
    const response = answers[question.id]
    const parsed = parseAnswer(question, response)
    const interpretation = resolveInterpretation(question.interpretations, response)
    if (isIndependentQuestion(question)) {
      if (!parsed) continue
      observations.push(interpretation || `${question.content} — ${response}`)
      const activity = getPreferredActivity(question, response)
      if (question.category === 'interest' && parsed.signed > 0 && activity) {
        activities.push({ id: `r${question.id}`, label: activity, strength: parsed.signed })
      }
      continue
    }
    if (!response || (!interpretation && !parsed)) continue
    if (response === UNKNOWN_ANSWER && !parsed) continue
    // Older banks store the two sides in prose, including example occupations that were never selected.
    const preferred = getPreferredActivity(question, response)
    const activity = preferred
      || (typeof interpretation === 'string' && interpretation.match(/(?:dans cette comparaison pour|activité choisie)\s*:\s*([^.(;]+)/iu)?.[1]?.trim())
    const observation = activity || interpretation || `${question.content} — ${response}`
    observations.push(activity && parsed ? `${observation} (préférence ${Math.abs(parsed.signed) === 2 ? 'nette' : 'légère'} dans ce dilemme).` : observation)
    if (!parsed?.alternative && parsed?.signed < 0) continue
    const group = question.category === 'interest' ? signals : approachSignals
    group[`r${question.id}`] = observation
    if (question.category === 'interest' && preferred && parsed) {
      const code = parsed.signed > 0 ? parsed.value : parsed.alternative
      activities.push({ id: `r${question.id}`, label: preferred, strength: Math.abs(parsed.signed) * interests[code] })
    }
  }
  const evidence = buildEvidence(activities, searchProfile, careerAspiration)
  if (hasIndependentQuestions || evidence) {
    return {
      persona, strengths, axisSummary, observations, evidence, signals: evidence?.signals || {},
      requiresCareerDomain: !evidence,
      nuanceInstruction: mixed ? MIXED_NUANCE_INSTRUCTION : hasIndependentQuestions ? INDEPENDENT_NUANCE_INSTRUCTION : QUESTIONNAIRE_NUANCE_INSTRUCTION,
      interestInstruction: (hasIndependentQuestions
        ? `Seules les activités qui attirent l’élève figurent parmi les repères, par intensité. `
        : `Les activités choisies sont classées selon l’intensité de la préférence et sa famille de comparaisons. Une comparaison n’est pas une demande de pratiquer les deux activités. `)
        + `Croise-les avec les univers et le projet explicitement choisis, sans grille de secteurs prédéfinie. Les matières solides peuvent conforter une envie, pas en créer une. Les façons de travailler servent à nuancer le portrait, jamais à déduire un métier.`
    }
  }
  for (const [i, value] of (searchProfile.strongSubjects || []).entries()) signals[`matiere${i + 1}`] = value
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
