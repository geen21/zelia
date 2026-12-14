import { computePersonaFromAnswers } from './personas.js'
import {
  getAnswerChoiceIndex, getPreferredActivity, isComparativeQuestion, isIndependentQuestion,
  isInterestQuestion, parseAnswer
} from './questionScale.js'

const MILESTONE_META = {
  5: { step: 5, badge: '5 / 20', tone: 'spark' },
  10: { step: 10, badge: '10 / 20', tone: 'halfway' },
  15: { step: 15, badge: '15 / 20', tone: 'sprint' }
}

function describe(picks) {
  return picks
    .map(({ activity }) => String(activity || '')
      .replace(/\s*\([^)]*\)/g, '')
      .split(/\s*(?:,|;|\sou\s)\s*/i)[0]
      .trim()
      .toLowerCase())
    .filter(Boolean)
    .join(' et ')
}

function firstSteps(ranked) {
  const style = ranked.find(({ question }) => !isInterestQuestion(question))
  const interest = ranked.find(({ question }) => isInterestQuestion(question))
  const picks = [style, interest].filter(Boolean)
  if (!picks.length) return 'Tes cinq premières réponses sont enregistrées. Prends ton temps pour la suite.'
  const nuanced = picks.every(({ strength }) => strength === 1)
  return `${nuanced ? 'À essayer' : 'Ce qui te tente déjà'} : ${describe(picks)}.`
}

function halfway(ranked) {
  const recent = ranked.filter(({ index }) => index >= 5)
  const interests = recent.filter(({ question }) => isInterestQuestion(question))
  if (interests.length >= 2) return `Mi-parcours ! Tu aimerais ${describe(interests.slice(0, 2))}.`
  const pick = interests[0] || recent[0]
  return pick ? `Mi-parcours ! Une piste à tester : ${describe([pick])}.` : 'Mi-parcours ! Il reste dix questions.'
}

function lastSteps(questions, answers, ranked, counts) {
  const { axisStrength } = computePersonaFromAnswers(questions, answers)
  const mixedBank = questions.some(isIndependentQuestion) && questions.some(isComparativeQuestion)
  const style = ranked.find(({ question }) => {
    const comparison = isComparativeQuestion(question)
    const minimumAnswers = comparison && mixedBank ? 1 : 2
    return counts[question.category] >= minimumAnswers &&
      ['nette', 'moderee'].includes(axisStrength[question.category])
  })
  const interest = ranked.find(({ question }) => isInterestQuestion(question))
  const picks = [style, interest].filter(Boolean)
  return picks.length
    ? `À retenir pour la suite : ${describe(picks)}.`
    : 'Plus que 5 questions ! Ensuite, tu pourras explorer différents univers.'
}

export function getOrientationMilestone(questions, answers, completed) {
  const meta = MILESTONE_META[completed]
  if (!meta || questions.length < completed) return null
  const answered = questions.slice(0, completed)
  const counts = {}
  const ranked = []
  for (const [index, question] of answered.entries()) {
    const answer = answers[question.id]
    const rating = parseAnswer(question, answer)
    if (!rating) {
      if (getAnswerChoiceIndex(question, answer) < 0) return null
      continue
    }
    counts[question.category] = (counts[question.category] || 0) + 1
    const activity = getPreferredActivity(question, answer)
    if (activity) ranked.push({ question, activity, index, strength: Math.abs(rating.signed) })
  }
  ranked.sort((a, b) => b.strength - a.strength || b.index - a.index)
  const text = completed === 5 ? firstSteps(ranked)
    : completed === 10 ? halfway(ranked)
      : lastSteps(answered, answers, ranked, counts)
  return { ...meta, text }
}
