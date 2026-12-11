import { AXES, computePersonaFromAnswers } from './personas.js'
import { parseAnswer } from './questionScale.js'

const STYLE_SENTENCE = {
  mains: 'tu apprends en pratiquant',
  tete: 'tu aimes comprendre avant d’agir',
  solo: 'tu avances mieux en autonomie',
  equipe: 'tu carbures au collectif',
  creatif: 'tu préfères garder ta liberté',
  structure: 'tu aimes avoir un plan clair',
  terrain: 'tu te vois sur le terrain',
  bureau: 'tu préfères un cadre posé',
  audace: 'tu te lances vite',
  securite: 'tu aimes tout anticiper'
}

const STYLE_NOUN = {
  mains: 'apprendre sur le vif',
  tete: 'comprendre en profondeur',
  solo: 'avancer en autonomie',
  equipe: 'avancer en équipe',
  creatif: 'garder ta liberté',
  structure: 'suivre un cadre clair',
  terrain: 'bouger sur le terrain',
  bureau: 'un cadre posé',
  audace: 'te lancer vite',
  securite: 'tout bien préparer'
}

const CONFIRMED_AXIS_LABEL = {
  mains: 'passer à la pratique',
  tete: 'comprendre avant d’agir',
  solo: 'avancer en autonomie',
  equipe: 'avancer en équipe',
  creatif: 'inventer ta propre voie',
  structure: 'avoir un cadre clair',
  terrain: 'bouger sur le terrain',
  bureau: 'travailler dans un cadre posé',
  audace: 'oser te lancer',
  securite: 'sécuriser tes choix'
}

const EARLY_INTEREST_NOUN = {
  S: 'le contact humain',
  R: 'la technique',
  I: 'les sciences',
  E: 'le commerce',
  A: 'la création',
  C: 'la gestion'
}

const PAIR_INTEREST_NOUN = {
  R: 'le concret',
  I: 'les sciences',
  A: 'la création',
  S: 'le contact humain',
  E: 'le commerce',
  C: 'l’organisation'
}

const INTEREST_NOUN = {
  R: 'le concret et la technique',
  I: 'les sciences et l’analyse',
  A: 'la création',
  S: 'le contact humain',
  E: 'le commerce et l’initiative',
  C: 'l’organisation et la gestion'
}

const STRONG_INTEREST_AT_10 = {
  R: 'Mi-parcours ! Le concret, la technique et la nature reviennent fort.',
  I: 'Mi-parcours ! Les sciences et le numérique se confirment chez toi.',
  A: 'Mi-parcours ! La création s’impose déjà comme un vrai fil rouge.',
  S: 'Mi-parcours ! L’humain et la transmission ressortent nettement.',
  E: 'Mi-parcours ! Le commerce et la direction d’équipe prennent l’avantage.',
  C: 'Mi-parcours ! La gestion et l’organisation reviennent nettement.'
}

const MILESTONE_META = {
  5: { step: 5, badge: '5 / 20', tone: 'spark' },
  10: { step: 10, badge: '10 / 20', tone: 'halfway' },
  15: { step: 15, badge: '15 / 20', tone: 'sprint' }
}

function getChosenOption(pick) {
  if (pick.signed > 0) return { code: pick.value, strength: pick.signed }
  if (pick.alternative) return { code: pick.alternative, strength: Math.abs(pick.signed) }
  return null
}

function collectInterestStats(picks) {
  const stats = new Map()
  for (const { question, pick } of picks) {
    if (question.category !== 'interest') continue
    const sides = pick.alternative
      ? [[pick.value, pick.signed], [pick.alternative, -pick.signed]]
      : [[pick.value, pick.signed]]
    for (const [family, signed] of sides) {
      if (!INTEREST_NOUN[family]) continue
      const votes = stats.get(family) || []
      votes.push(signed)
      stats.set(family, votes)
    }
  }
  return stats
}

function pickStrongest(entries) {
  return [...entries].sort((a, b) => b.strength - a.strength)[0]?.code || null
}

function buildStep5Text(picks) {
  const styles = []
  const interests = []
  for (const { question, pick } of picks) {
    const chosen = getChosenOption(pick)
    if (!chosen) continue
    if (question.category === 'interest') {
      if (EARLY_INTEREST_NOUN[chosen.code]) interests.push(chosen)
    } else if (STYLE_SENTENCE[chosen.code]) {
      styles.push(chosen)
    }
  }
  const topStyle = pickStrongest(styles)
  const topInterest = pickStrongest(interests)
  const allNuanced = picks.every(({ pick }) => Math.abs(pick.signed) === 1)

  if (topStyle && topInterest) {
    return allNuanced
      ? `Tout en nuance : tu penches déjà vers ${STYLE_NOUN[topStyle]} et ${EARLY_INTEREST_NOUN[topInterest]}.`
      : `Déjà une piste : ${STYLE_SENTENCE[topStyle]}, avec un faible pour ${EARLY_INTEREST_NOUN[topInterest]}.`
  }
  if (topStyle) return `Premier repère : ${STYLE_SENTENCE[topStyle]}.`
  if (topInterest) return `Premier repère : ${EARLY_INTEREST_NOUN[topInterest]} t’attire déjà.`
  return 'Premiers repères enregistrés : Zélia affine déjà ton profil.'
}

function buildStep10Text(picks) {
  const stats = collectInterestStats(picks)
  const repeatedWinners = [...stats.entries()]
    .filter(([, votes]) => votes.length >= 2 && votes.every((vote) => vote > 0))
    .map(([family, votes]) => ({
      family,
      total: votes.reduce((sum, value) => sum + value, 0),
      hasStrong: votes.includes(2)
    }))
    .sort((a, b) => b.total - a.total || Number(b.hasStrong) - Number(a.hasStrong))

  if (repeatedWinners.length === 1) {
    return STRONG_INTEREST_AT_10[repeatedWinners[0].family]
  }
  if (repeatedWinners.length >= 2) {
    const [first, second] = repeatedWinners
    return `Mi-parcours ! Deux envies ressortent fort : ${PAIR_INTEREST_NOUN[first.family]} et ${PAIR_INTEREST_NOUN[second.family]}.`
  }

  const recentPicks = picks.slice(5, 10)
  const recentStyles = []
  const recentInterests = []
  for (const { question, pick } of recentPicks) {
    const chosen = getChosenOption(pick)
    if (!chosen) continue
    if (question.category === 'interest') {
      if (!PAIR_INTEREST_NOUN[chosen.code]) continue
      const votes = stats.get(chosen.code) || []
      const winRatio = votes.length ? votes.filter((v) => v > 0).length / votes.length : 0
      recentInterests.push({ ...chosen, winRatio })
    } else if (STYLE_NOUN[chosen.code]) {
      recentStyles.push(chosen)
    }
  }
  recentInterests.sort((a, b) => b.winRatio - a.winRatio || b.strength - a.strength)
  const topStyle = pickStrongest(recentStyles)
  const topInterest = recentInterests[0]?.code || null

  if (topStyle && topInterest) {
    return `Mi-parcours ! Ton style se précise entre ${STYLE_NOUN[topStyle]} et ${PAIR_INTEREST_NOUN[topInterest]}.`
  }
  if (topInterest) {
    return `Mi-parcours ! ${INTEREST_NOUN[topInterest][0].toUpperCase()}${INTEREST_NOUN[topInterest].slice(1)} ressort dans tes choix.`
  }
  return 'Mi-parcours ! Tes réponses dessinent un profil curieux et ouvert.'
}

function buildStep15Text(answeredQuestions, answers, picks) {
  const { profile, axisScores, axisStrength, interests } = computePersonaFromAnswers(answeredQuestions, answers)
  const confirmedAxes = AXES
    .map((axis) => ({
      id: axis.id,
      pole: profile[axis.id],
      score: Math.abs(axisScores[axis.id] || 0),
      strength: axisStrength[axis.id],
      count: picks.filter(({ question }) => question.category === axis.id).length
    }))
    .filter(({ count, strength, pole }) => count >= 2 && ['nette', 'moderee'].includes(strength) && CONFIRMED_AXIS_LABEL[pole])
    .sort((a, b) => b.score - a.score)

  const stats = collectInterestStats(picks)
  const rankedInterests = Object.entries(interests || {})
    .filter(([family, score]) => INTEREST_NOUN[family] && score > 0.5)
    .map(([family, score]) => ({ family, score, count: (stats.get(family) || []).length }))
    .sort((a, b) => b.score - a.score || b.count - a.count)

  const topAxis = confirmedAxes[0]?.pole || null
  const topInterest = rankedInterests[0]?.family || null

  if (topAxis && topInterest) {
    return `Plus que 5 questions ! Ton duo se confirme : ${CONFIRMED_AXIS_LABEL[topAxis]} et ${PAIR_INTEREST_NOUN[topInterest]}.`
  }
  if (topInterest) {
    return `Plus que 5 questions ! Profil polyvalent, cap sur ${INTEREST_NOUN[topInterest]}.`
  }
  if (confirmedAxes.length >= 2) {
    return `Plus que 5 questions ! Tu combines ${CONFIRMED_AXIS_LABEL[confirmedAxes[0].pole]} et ${CONFIRMED_AXIS_LABEL[confirmedAxes[1].pole]}.`
  }
  if (topAxis) {
    return `Plus que 5 questions ! Un repère est déjà net : ${CONFIRMED_AXIS_LABEL[topAxis]}.`
  }
  return 'Plus que 5 questions ! Tes choix montrent un profil très polyvalent.'
}

export function getOrientationMilestone(questions, answers, completed) {
  const meta = MILESTONE_META[completed]
  if (!meta) return null
  const answeredQuestions = questions.slice(0, completed)
  const picks = answeredQuestions.map((question) => ({
    question,
    pick: parseAnswer(question, answers[question.id])
  }))
  if (picks.length !== completed || picks.some(({ pick }) => !pick)) return null

  const text = completed === 5
    ? buildStep5Text(picks)
    : completed === 10
      ? buildStep10Text(picks)
      : buildStep15Text(answeredQuestions, answers, picks)

  return { ...meta, text }
}
