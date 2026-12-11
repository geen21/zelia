import { parseAnswer } from './questionScale.js'

const MILESTONES = {
  5: ['Déjà cinq réponses !', 'Pour la suite, choisis ce qui te tente, même un peu.'],
  10: ['Tu es à mi-parcours !', 'Si deux options te tentent, tu as le droit de nuancer.'],
  15: ['Plus que cinq questions !', 'Pas besoin de trancher une fois pour toutes.']
}

const ENCOURAGEMENTS = {
  R: 'Tu as plusieurs fois choisi le concret, la technique ou la nature.',
  I: 'Dans plusieurs choix, tu as préféré les sciences, la logique ou l’analyse.',
  A: 'La création et l’expression artistique t’ont tenté dans plusieurs choix.',
  S: 'Dans plusieurs choix, tu as privilégié le contact et l’échange.',
  E: 'Tu as plusieurs fois choisi de diriger, vendre ou faire du commerce.',
  C: 'Tu as plusieurs fois choisi d’organiser, planifier ou gérer.'
}

export function getOrientationMilestone(questions, answers, completed) {
  const milestone = MILESTONES[completed]
  if (!milestone) return ''
  const picks = questions.slice(0, completed).map((question) => ({
    question, pick: parseAnswer(question, answers[question.id])
  }))
  if (picks.length !== completed || picks.some(({ pick }) => !pick)) return ''

  const evidence = new Map()
  for (const { question, pick } of picks) {
    if (question.category !== 'interest') continue
    for (const [family, signed] of [[pick.value, pick.signed], [pick.alternative, -pick.signed]]) {
      if (!ENCOURAGEMENTS[family]) continue
      const votes = evidence.get(family) || []
      votes.push(signed)
      evidence.set(family, votes)
    }
  }
  const consistent = [...evidence].filter(([, votes]) =>
    votes.length >= 2 && votes.every((vote) => vote > 0) && votes.includes(2))
  const [progress, fallback] = milestone
  let detail = fallback
  if (consistent.length === 1) detail = ENCOURAGEMENTS[consistent[0][0]]
  else if (completed === 5 && picks.every(({ pick }) => Math.abs(pick.signed) === 2) &&
    new Set(picks.map(({ pick }) => pick.signed)).size === 2) {
    detail = 'Tes premiers choix sont tranchés. Tu peux aussi répondre « plutôt ».'
  }
  return `${progress} ${detail}`
}
