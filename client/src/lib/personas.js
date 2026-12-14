// Persona system for the orientation flow.
// 5 work-style axes measured separately from interests (legacy comparisons remain supported),
// RIASEC interests (questions.category = 'interest', see questionScale.js) scored independently,
// + 12 curated personas with portrait-chinois attributes.

import { MAX_LEVEL, isIndependentQuestion, isInterestQuestion, parseAnswer } from './questionScale.js'

export const AXES = [
  { id: 'hands_mind', poles: ['mains', 'tete'] },
  { id: 'solo_team', poles: ['solo', 'equipe'] },
  { id: 'creative_structured', poles: ['creatif', 'structure'] },
  { id: 'field_office', poles: ['terrain', 'bureau'] },
  { id: 'risk_safety', poles: ['audace', 'securite'] }
]

export const PERSONAS = [
  {
    slug: 'explorateur-creatif',
    name: "L'Explorateur Créatif",
    tagline: 'Tu observes le monde avec des yeux neufs et tu transformes tout ce que tu croises en idée.',
    traits: ['Empathie', 'Imagination', 'Observation', 'Curiosité'],
    domaines: ['Création', 'Voyage & découverte', 'Culture & environnement'],
    signature: { hands_mind: 'tete', solo_team: 'solo', creative_structured: 'creatif', field_office: 'terrain', risk_safety: 'audace' },
    portrait: {
      animal: { emoji: '🐙', label: 'La pieuvre' },
      couleur: { emoji: '🟠', label: 'Orange' },
      ville: { emoji: '🗼', label: 'Tokyo' },
      objet: { emoji: '📷', label: "L'appareil photo" },
      personnage: { emoji: '🐀', label: 'Rémy (Ratatouille)' }
    },
    avatar: { bg: '#FFF7E6', hair: '#a55728' }
  },
  {
    slug: 'batisseur',
    name: 'Le Bâtisseur',
    tagline: 'Tu aimes le concret : quand tu construis quelque chose, il tient debout et il sert à tout le monde.',
    traits: ['Fiabilité', 'Pragmatisme', 'Persévérance', 'Coopération'],
    domaines: ['Technique & artisanat', 'Construction', 'Production'],
    signature: { hands_mind: 'mains', solo_team: 'equipe', creative_structured: 'structure', field_office: 'terrain', risk_safety: 'securite' },
    portrait: {
      animal: { emoji: '🦫', label: 'Le castor' },
      couleur: { emoji: '🟤', label: 'Terracotta' },
      ville: { emoji: '🚲', label: 'Amsterdam' },
      objet: { emoji: '🧰', label: 'La boîte à outils' },
      personnage: { emoji: '👷', label: 'Bob le bricoleur' }
    },
    avatar: { bg: '#FDE7E9', hair: '#6b4423' }
  },
  {
    slug: 'stratege',
    name: 'Le Stratège',
    tagline: 'Trois coups d\u2019avance, toujours. Tu comprends vite et tu vois ce que les autres ne voient pas.',
    traits: ['Logique', 'Anticipation', 'Concentration', 'Précision'],
    domaines: ['Droit & analyse', 'Ingénierie', 'Sciences & stratégie'],
    signature: { hands_mind: 'tete', solo_team: 'solo', creative_structured: 'structure', field_office: 'bureau', risk_safety: 'securite' },
    portrait: {
      animal: { emoji: '🦉', label: 'La chouette' },
      couleur: { emoji: '🔵', label: 'Bleu nuit' },
      ville: { emoji: '🏔️', label: 'Genève' },
      objet: { emoji: '♟️', label: "L'échiquier" },
      personnage: { emoji: '🧙', label: 'Hermione Granger' }
    },
    avatar: { bg: '#E3F2FD', hair: '#2f2f2f' }
  },
  {
    slug: 'connecteur',
    name: 'Le Connecteur',
    tagline: 'Tu rassembles les gens sans effort : avec toi, un groupe devient une équipe.',
    traits: ['Énergie', 'Communication', 'Enthousiasme', 'Ouverture'],
    domaines: ['Relationnel', 'Animation & événementiel', 'Commerce terrain'],
    signature: { hands_mind: 'tete', solo_team: 'equipe', creative_structured: 'creatif', field_office: 'terrain', risk_safety: 'audace' },
    portrait: {
      animal: { emoji: '🐬', label: 'Le dauphin' },
      couleur: { emoji: '🟡', label: 'Jaune soleil' },
      ville: { emoji: '🏖️', label: 'Rio' },
      objet: { emoji: '🎤', label: 'Le micro' },
      personnage: { emoji: '🏴‍☠️', label: 'Luffy (One Piece)' }
    },
    avatar: { bg: '#FFF7E6', hair: '#b58143' }
  },
  {
    slug: 'protecteur',
    name: 'Le Protecteur',
    tagline: 'Tu veilles sur les autres : ta force tranquille rassure et fait avancer tout le monde.',
    traits: ['Bienveillance', 'Calme', 'Loyauté', 'Écoute'],
    domaines: ['Santé & social', 'Sécurité', 'Environnement'],
    signature: { hands_mind: 'mains', solo_team: 'equipe', creative_structured: 'creatif', field_office: 'terrain', risk_safety: 'securite' },
    portrait: {
      animal: { emoji: '🐘', label: "L'éléphant" },
      couleur: { emoji: '🟢', label: 'Vert forêt' },
      ville: { emoji: '🍁', label: 'Montréal' },
      objet: { emoji: '🧭', label: 'La boussole' },
      personnage: { emoji: '🦁', label: 'Mufasa' }
    },
    avatar: { bg: '#EAF7F0', hair: '#3b2c2a' }
  },
  {
    slug: 'observateur',
    name: "L'Observateur",
    tagline: 'Rien ne t\u2019échappe. Tu captes les détails et tu en fais des idées qui comptent.',
    traits: ['Curiosité', 'Finesse', 'Indépendance', 'Créativité'],
    domaines: ['Recherche', 'Écriture & analyse', 'Qualité & expertise'],
    signature: { hands_mind: 'tete', solo_team: 'solo', creative_structured: 'creatif', field_office: 'bureau', risk_safety: 'securite' },
    portrait: {
      animal: { emoji: '🐈', label: 'Le chat' },
      couleur: { emoji: '🟣', label: 'Violet' },
      ville: { emoji: '⛩️', label: 'Kyoto' },
      objet: { emoji: '📓', label: 'Le carnet de notes' },
      personnage: { emoji: '🕵️', label: 'L (Death Note)' }
    },
    avatar: { bg: '#F3E8FF', hair: '#2f2f2f' }
  },
  {
    slug: 'createur',
    name: 'Le Créateur',
    tagline: 'Tu fabriques des choses que personne n\u2019avait imaginées : ton style, tes règles.',
    traits: ['Originalité', 'Sensibilité', 'Audace', 'Ingéniosité'],
    domaines: ['Arts & design', "Artisanat d'art", 'Mode & image'],
    signature: { hands_mind: 'mains', solo_team: 'solo', creative_structured: 'creatif', field_office: 'bureau', risk_safety: 'audace' },
    portrait: {
      animal: { emoji: '🦊', label: 'Le renard' },
      couleur: { emoji: '🌸', label: 'Rose' },
      ville: { emoji: '🌆', label: 'Séoul' },
      objet: { emoji: '🎨', label: 'La tablette graphique' },
      personnage: { emoji: '🕸️', label: 'Miles Morales' }
    },
    avatar: { bg: '#FDE7E9', hair: '#a55728' }
  },
  {
    slug: 'competiteur',
    name: 'Le Compétiteur',
    tagline: 'Tu vises haut et tu embarques ton équipe avec toi : le dépassement, c\u2019est ton moteur.',
    traits: ['Détermination', 'Leadership', 'Énergie', 'Ambition'],
    domaines: ['Sport & performance', 'Commerce terrain', 'Logistique & challenge'],
    signature: { hands_mind: 'mains', solo_team: 'equipe', creative_structured: 'structure', field_office: 'terrain', risk_safety: 'audace' },
    portrait: {
      animal: { emoji: '🐆', label: 'Le guépard' },
      couleur: { emoji: '🔴', label: 'Rouge' },
      ville: { emoji: '⚽', label: 'Barcelone' },
      objet: { emoji: '⏱️', label: 'Le chrono' },
      personnage: { emoji: '🥇', label: 'Kylian Mbappé' }
    },
    avatar: { bg: '#FFF7E6', hair: '#2f2f2f' }
  },
  {
    slug: 'mediateur',
    name: 'Le Médiateur',
    tagline: 'Tu poses les bonnes questions et tu sais trouver un terrain d’entente sans perdre de vue les règles du jeu.',
    traits: ['Écoute', 'Équité', 'Diplomatie', 'Rigueur'],
    domaines: ['Droit & médiation', 'Service public', 'Ressources humaines'],
    signature: { hands_mind: 'tete', solo_team: 'equipe', creative_structured: 'structure', field_office: 'bureau', risk_safety: 'securite' },
    portrait: {
      animal: { emoji: '🦢', label: 'Le cygne' },
      couleur: { emoji: '⚪', label: 'Blanc' },
      ville: { emoji: '🏛️', label: 'Strasbourg' },
      objet: { emoji: '⚖️', label: 'La balance' },
      personnage: { emoji: '🛡️', label: 'Athéna' }
    },
    avatar: { bg: '#EEF2FF', hair: '#4a3728' }
  },
  {
    slug: 'eclaireur',
    name: "L'Éclaireur",
    tagline: 'Tu avances avec méthode dans l’inconnu : tu observes, tu vérifies et tu trouves le passage.',
    traits: ['Analyse', 'Autonomie', 'Courage', 'Précision'],
    domaines: ['Investigation & terrain', 'Environnement', 'Logistique'],
    signature: { hands_mind: 'tete', solo_team: 'solo', creative_structured: 'structure', field_office: 'terrain', risk_safety: 'audace' },
    portrait: {
      animal: { emoji: '🦅', label: "L'aigle" },
      couleur: { emoji: '🟤', label: 'Ocre' },
      ville: { emoji: '🏔️', label: 'Chamonix' },
      objet: { emoji: '🔦', label: 'La lampe torche' },
      personnage: { emoji: '🧭', label: 'Indiana Jones' }
    },
    avatar: { bg: '#FFF3E2', hair: '#5a3825' }
  },
  {
    slug: 'artisan-visionnaire',
    name: "L'Artisan Visionnaire",
    tagline: 'Tu imagines avec tes mains : tu préfères créer quelque chose de concret qui porte ta patte.',
    traits: ['Ingéniosité', 'Créativité', 'Indépendance', 'Audace'],
    domaines: ["Artisanat d'art", 'Cuisine & création', 'Paysage & design'],
    signature: { hands_mind: 'mains', solo_team: 'solo', creative_structured: 'creatif', field_office: 'terrain', risk_safety: 'audace' },
    portrait: {
      animal: { emoji: '🐝', label: "L'abeille" },
      couleur: { emoji: '🟡', label: 'Miel' },
      ville: { emoji: '🎭', label: 'Venise' },
      objet: { emoji: '🪡', label: 'Le fil' },
      personnage: { emoji: '🧑‍🍳', label: 'Colette (Ratatouille)' }
    },
    avatar: { bg: '#FFF8E1', hair: '#8d4f2a' }
  },
  {
    slug: 'coordinateur',
    name: 'Le Coordinateur',
    tagline: 'Tu fais circuler les idées et les moyens pour qu’un projet avance vraiment, du plan à la réalisation.',
    traits: ['Organisation', 'Énergie', 'Pragmatisme', 'Leadership'],
    domaines: ['Organisation & logistique', 'Production', 'Événementiel'],
    signature: { hands_mind: 'mains', solo_team: 'equipe', creative_structured: 'structure', field_office: 'bureau', risk_safety: 'audace' },
    portrait: {
      animal: { emoji: '🐕', label: 'Le chien de berger' },
      couleur: { emoji: '🔴', label: 'Rouge brique' },
      ville: { emoji: '🚆', label: 'Lyon' },
      objet: { emoji: '📋', label: 'Le planning' },
      personnage: { emoji: '🚀', label: 'Buzz l’Éclair' }
    },
    avatar: { bg: '#FDE7E9', hair: '#3c302b' }
  }
]

export const PORTRAIT_LABELS = {
  animal: 'Un animal',
  couleur: 'Une couleur',
  ville: 'Une ville',
  objet: 'Un objet',
  personnage: 'Personnage de fiction'
}

const balancedPersona = {
  slug: 'polyvalent', name: 'Profil polyvalent', signature: {},
  avatar: { bg: '#EEF2FF', hair: '#4a3728' }
}

// A nearby signature must not contradict the traits that give the persona its name.
const definingPoles = {
  'explorateur-creatif': ['creatif', 'terrain'], batisseur: ['mains', 'structure'],
  stratege: ['tete', 'structure'], connecteur: ['equipe', 'creatif'],
  protecteur: ['equipe', 'securite'], observateur: ['tete', 'solo'],
  createur: ['mains', 'creatif'], competiteur: ['equipe', 'audace'],
  mediateur: ['equipe', 'structure'], eclaireur: ['tete', 'terrain'],
  'artisan-visionnaire': ['mains', 'creatif'], coordinateur: ['equipe', 'structure']
}

export function getPersonaBySlug(slug) {
  if (slug === balancedPersona.slug) return balancedPersona
  return PERSONAS.find((persona) => persona.slug === slug) || null
}

function hashString(value) {
  let hash = 0
  const text = String(value || '')
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

const AXIS_LEVEL_THRESHOLDS = [
  { min: 4 / 3 - 1e-9, level: 'nette' },
  { min: 2 / 3 - 1e-9, level: 'moderee' },
  { min: 1e-6, level: 'legere' }
]

function getAxisLevel(score) {
  const magnitude = Math.abs(score)
  return AXIS_LEVEL_THRESHOLDS.find((threshold) => magnitude >= threshold.min)?.level || 'equilibre'
}

// Scores answers on the 5 axes (-2..+2, first pole positive) and returns the closest persona
// (same answers always give the same persona). Relative RIASEC interests (0..1) are computed separately
// for recommendations and never change the persona.
// `questions`: [{ id, category, options }], `answers`: { [questionId]: stored answer }
export function computePersonaFromAnswers(questions, answers) {
  const questionList = Array.isArray(questions) ? questions : []
  const hasIndependentQuestions = questionList.some(isIndependentQuestion)
  const axisTotals = {}
  const interestTotals = {}
  let hasInterestDilemmas = false

  for (const question of questionList) {
    const parsed = parseAnswer(question, answers?.[question.id])
    // Only an explicit comparison makes disagreement vote for its other pole.
    if (!parsed || (isIndependentQuestion(question) && parsed.signed < 0)) continue
    if (isInterestQuestion(question)) {
      if (parsed.alternative) {
        hasInterestDilemmas = true
        for (const [code, direction] of [[parsed.value, 1], [parsed.alternative, -1]]) {
          const entry = interestTotals[code] || { sum: 0, count: 0 }
          entry.sum += 0.5 + direction * parsed.signed / 4
          entry.count += 1
          interestTotals[code] = entry
        }
        continue
      }
      const entry = interestTotals[parsed.value] || { sum: 0, count: 0 }
      entry.sum += parsed.level / MAX_LEVEL
      entry.count += 1
      interestTotals[parsed.value] = entry
      continue
    }
    const axis = AXES.find((candidate) => candidate.id === question.category)
    if (!axis || !axis.poles.includes(parsed.value)) continue
    const entry = axisTotals[axis.id] || { sum: 0, count: 0 }
    entry.sum += parsed.value === axis.poles[0] ? parsed.signed : -parsed.signed
    entry.count += 1
    axisTotals[axis.id] = entry
  }

  const axisScores = {}
  for (const axis of AXES) {
    const entry = axisTotals[axis.id]
    axisScores[axis.id] = entry?.count ? entry.sum / entry.count : 0
  }

  const interests = {}
  for (const [code, entry] of Object.entries(interestTotals)) {
    interests[code] = entry.count ? entry.sum / entry.count : 0
  }
  // Only legacy questionnaires infer C from the structured pole.
  if (!hasIndependentQuestions && !interestTotals.C && axisTotals.creative_structured?.count) {
    interests.C = Math.max(0, -axisScores.creative_structured) / 2
  }

  const axisStrength = Object.fromEntries(AXES.map(({ id }) => [id, getAxisLevel(axisScores[id])]))
  const marked = AXES.filter(({ id }) => ['nette', 'moderee'].includes(axisStrength[id]))
  const ranked = PERSONAS.flatMap((persona) => {
    let total = 0
    let defining = 0
    for (const axis of AXES) {
      const pole = persona.signature[axis.id]
      const fit = pole === axis.poles[0] ? axisScores[axis.id] : -axisScores[axis.id]
      total += fit
      if (definingPoles[persona.slug].includes(pole)) {
        if (fit < 0) return []
        if (marked.includes(axis)) defining += fit
      }
    }
    return defining && total > 0 ? [{ persona, total, defining }] : []
  }).sort((a, b) => b.total - a.total || b.defining - a.defining)
  const [first, second] = ranked
  const tied = second && first.total === second.total && first.defining === second.defining
  const best = marked.length >= 2 && first && !tied ? first.persona : balancedPersona

  const profile = {}
  for (const axis of AXES) {
    const score = axisScores[axis.id]
    profile[axis.id] = score > 0 ? axis.poles[0] : score < 0 ? axis.poles[1] : null
  }

  const topInterests = Object.entries(interests)
    .filter(([, value]) => hasInterestDilemmas ? value > 0.5 : value >= 0.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([code]) => code)

  const lowerPriorityInterests = hasInterestDilemmas
    ? Object.entries(interests)
      .filter(([code, value]) => value < 0.5 && interestTotals[code]?.count >= 2)
      .sort((a, b) => a[1] - b[1])
      .map(([code]) => code)
    : []

  return { persona: best, profile, axisScores, axisStrength, interests, topInterests, lowerPriorityInterests }
}

function hexNoHash(hex) {
  return (hex || '').replace('#', '')
}

export function buildLoreleiUrl(config, size = 360) {
  const query = new URLSearchParams()
  query.set('seed', config.seed || 'zelia')
  query.set('size', String(size))
  query.set('radius', String(config.radius ?? 30))
  if (config.bg) {
    query.set('backgroundType', 'solid')
    query.set('backgroundColor', hexNoHash(config.bg))
  }
  if (config.skin) query.set('skinColor', hexNoHash(config.skin))
  if (config.hair) query.set('hairColor', hexNoHash(config.hair))
  query.set('accessoriesProbability', config.glasses ? '100' : '0')
  if (config.glasses) query.set('accessories', 'glasses')
  return `https://api.dicebear.com/9.x/lorelei/svg?${query.toString()}`
}

// Deterministic avatar per persona; `seedExtra` (user id / name) makes it unique per user.
export function buildPersonaAvatarConfig(personaSlug, seedExtra = '') {
  const persona = getPersonaBySlug(personaSlug) || PERSONAS[0]
  const skinTones = ['#f9d7b8', '#f1c89e', '#d9a275', '#c68642', '#8d5524']
  const seedHash = hashString(`${persona.slug}|${seedExtra}`)
  return {
    seed: `${persona.slug}-${seedHash.toString(36)}`,
    bg: persona.avatar.bg,
    hair: persona.avatar.hair,
    skin: skinTones[seedHash % skinTones.length],
    glasses: seedHash % 3 === 0,
    radius: 30
  }
}
