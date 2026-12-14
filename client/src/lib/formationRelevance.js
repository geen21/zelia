// Thematic relevance between a user's orientation profile (recommended jobs,
// recommended studies, chosen career domains) and a formation row. A formation
// is only considered relevant when its title shares vocabulary with at least
// one of those signals; the diploma word alone ("bachelor", "BTS"...) never is.

import { CAREER_DOMAIN_LABELS, FORMATION_ACRONYMS, formationDegree, formationSubject, normalizeRelevanceText } from './orientationEvidence.js'
import { getNationalAcademicGrade, getNationalDiplomaFormat } from './formationLevel.js'

export { normalizeRelevanceText }
export const BEST_MATCH_MIN_SCORE = 80

const DIPLOMA_WORDS = new Set([
  // French glue words
  'les', 'des', 'une', 'aux', 'sur', 'par', 'pour', 'avec', 'dans', 'sans', 'sous', 'chez', 'entre', 'vers',
  'que', 'qui', 'son', 'ses', 'leur', 'leurs', 'cette', 'tout', 'tous', 'plus', 'tres', 'option', 'options',
  'parcours', 'specialite', 'mention', 'cursus', 'grade', 'campus', 'mineure', 'majeure', 'dit', 'type',
  // Diploma and school words: they say nothing about the field
  'formation', 'formations', 'diplome', 'diplomes', 'etat', 'titre', 'certificat', 'niveau', 'annee', 'annees',
  'bac', 'bts', 'btsa', 'btsm', 'but', 'dut', 'cap', 'licence', 'licences', 'bachelor', 'bachelors', 'master', 'masters',
  'mastere', 'mba', 'msc', 'bsc', 'doctorat', 'prepa', 'classe', 'preparatoire', 'cpge', 'deust', 'dnmade', 'made',
  'professionnel', 'professionnelle', 'professionnels', 'professionnelles', 'pro', 'alternance', 'apprentissage',
  'initiale', 'continue', 'ecole', 'ecoles', 'superieure', 'superieur', 'universite', 'institut', 'lycee', 'iut',
  'cfa', 'programme', 'programmes', 'cycle', 'valant', 'francophone', 'anglophone',
  'metier', 'metiers', 'etude', 'etudes', 'secteur', 'domaine', 'filiere', 'national', 'nationale',
  'ingenierie'
])

const STOPWORDS = new Set([
  ...DIPLOMA_WORDS, 'international', 'internationale', 'ingenieur', 'ingenieure',
  // Generic role words in job titles (chef de chantier, ingénieur environnement...)
  'technicien', 'technicienne', 'techniciens', 'chef', 'cheffe',
  'charge', 'chargee', 'responsable', 'assistant', 'assistante', 'agent', 'agente', 'expert', 'experte',
  'conseiller', 'conseillere', 'specialiste', 'operateur', 'operatrice', 'adjoint', 'adjointe', 'directeur',
  'directrice', 'gestionnaire', 'animateur', 'animatrice', 'employe', 'employee', 'ouvrier', 'ouvriere',
  // Too broad to discriminate between fields
  'sciences', 'science', 'technique', 'techniques', 'technologie', 'technologies', 'generale', 'general',
  'appliquee', 'appliquees', 'humaines', 'sociales', 'arts', 'art'
])

// Lexical search for legacy profiles and related programmes.
const RELATED_TERMS = {
  btp: ['batiment', 'travaux', 'genie civil', 'construction', 'chantier'],
  chantier: ['batiment', 'travaux', 'btp', 'construction'],
  batiment: ['btp', 'travaux', 'construction', 'genie civil'],
  construction: ['batiment', 'btp', 'travaux', 'genie civil'],
  environnement: ['ecologie', 'developpement durable', 'eau', 'energie', 'biodiversite'],
  geometre: ['topographie', 'geomatique', 'geometre'],
  topographie: ['geometre', 'geomatique'],
  amenagement: ['urbanisme', 'territoire', 'geographie'],
  territoire: ['amenagement', 'urbanisme'],
  urbanisme: ['amenagement', 'territoire'],
  maintenance: ['electrotechnique', 'mecanique'],
  industrielle: ['industrie', 'production', 'mecanique'],
  produit: ['conception', 'design industriel', 'production'],
  conception: ['conception', 'design industriel', 'production'],
  informatique: ['numerique', 'developpement web', 'developpement logiciel', 'logiciel', 'reseau'],
  numerique: ['informatique'],
  infirmier: ['soins infirmiers', 'sante'],
  soin: ['sante', 'soins'],
  sante: ['soins', 'paramedical'],
  cuisinier: ['cuisine', 'restauration', 'arts culinaires'],
  cuisine: ['restauration', 'culinaires'],
  electricien: ['electricite', 'electrotechnique'],
  mecanicien: ['mecanique', 'maintenance vehicules'],
  comptable: ['comptabilite', 'gestion', 'finance'],
  journaliste: ['journalisme', 'communication', 'information']
}

const CAREER_DOMAIN_TERMS = {
  sante_soin: ['santé', 'soins infirmiers', 'paramédical', 'médical'],
  construction_technique: ['bâtiment', 'BTP', 'génie civil', 'travaux publics', 'maintenance', 'mécanique'],
  creation_communication: ['communication', 'design', 'audiovisuel', 'graphisme'],
  service_public: ['droit', 'administration', 'sécurité', 'social'],
  terrain_sport: ['sport', 'environnement', 'nature', 'agriculture', 'aménagement'],
  science_numerique: ['informatique', 'numérique', 'data', 'mathématiques', 'physique', 'biologie'],
  hotellerie_restauration: ['hôtellerie', 'restauration', 'cuisine', 'tourisme'],
  commerce_entrepreneuriat: ['commerce', 'vente', 'management', 'entrepreneuriat', 'marketing'],
  // Labels saved by earlier versions of the questionnaire.
  arts_creation: ['design', 'graphisme', 'création', 'audiovisuel'],
  sciences_recherche: ['recherche', 'data', 'mathématiques', 'physique', 'biologie', 'chimie'],
  technologie_numerique: ['informatique', 'numérique', 'développement web', 'cybersécurité', 'réseaux', 'data'],
  sante_bien_etre: ['santé', 'paramédical', 'bien-être', 'esthétique'],
  education_formation: ['éducation', 'enseignement', 'animation'],
  commerce_vente: ['commerce', 'vente', 'négociation', 'business'],
  marketing_communication: ['marketing', 'communication', 'publicité'],
  finance_gestion: ['finance', 'comptabilité', 'gestion', 'banque'],
  droit_justice: ['droit', 'justice', 'juridique'],
  environnement_developpement_durable: ['environnement', 'développement durable', 'écologie', 'énergie'],
  sport_loisirs: ['sport', 'STAPS', 'loisirs'],
  transport_logistique: ['transport', 'logistique'],
  batiment_travaux_publics: ['bâtiment', 'BTP', 'travaux publics', 'génie civil'],
  cuisine_hotellerie: ['cuisine', 'hôtellerie', 'restauration'],
  social_humanitaire: ['social', 'humanitaire', 'éducateur'],
  culture_patrimoine: ['culture', 'patrimoine', 'musée']
}

const CAREER_DOMAIN_QUERY = {
  sante_soin: 'santé',
  construction_technique: 'bâtiment',
  creation_communication: 'communication',
  service_public: 'social',
  terrain_sport: 'environnement',
  science_numerique: 'informatique',
  hotellerie_restauration: 'restauration',
  commerce_entrepreneuriat: 'commerce',
  arts_creation: 'design',
  sciences_recherche: 'sciences',
  technologie_numerique: 'informatique',
  sante_bien_etre: 'santé',
  education_formation: 'enseignement',
  commerce_vente: 'commerce',
  marketing_communication: 'marketing',
  finance_gestion: 'finance',
  droit_justice: 'droit',
  environnement_developpement_durable: 'environnement',
  sport_loisirs: 'sport',
  transport_logistique: 'logistique',
  batiment_travaux_publics: 'bâtiment',
  cuisine_hotellerie: 'cuisine',
  social_humanitaire: 'social',
  culture_patrimoine: 'culture'
}

export function buildCareerDomainQueries(domains = []) {
  return [...new Set((Array.isArray(domains) ? domains : []).flatMap((domain) => {
    const key = Object.hasOwn(CAREER_DOMAIN_TERMS, domain)
      ? domain
      : Object.keys(CAREER_DOMAIN_LABELS).find((id) => CAREER_DOMAIN_LABELS[id] === domain)
    return key && CAREER_DOMAIN_QUERY[key] ? [CAREER_DOMAIN_QUERY[key]] : []
  }))]
}

// Light stemming: a shared 6-letter prefix is enough to equate
// environnement/environnemental, industriel/industrielle, produit/produits...
function stem(token) {
  // "Informatique" is not "information", nor is "année commune" communication.
  if (/^(informati|communication)/.test(token)) return token.replace(/s$/, '')
  return token.length > 6 ? token.slice(0, 6) : token.replace(/s$/, '')
}

function significantTokens(text, excluded = STOPWORDS) {
  return normalizeRelevanceText(text)
    .split(' ')
    .filter((token) => token.length >= 3 && !excluded.has(token))
}

// The catalog search compares accented text, so queries keep the original words.
function significantOriginalWords(text, excluded = STOPWORDS) {
  return String(text ?? '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => {
      const normalized = normalizeRelevanceText(word)
      return normalized.length >= 3 && !excluded.has(normalized)
    })
    .map((word) => word.toLowerCase())
}

function stemSet(text) {
  const stems = new Set()
  for (const token of significantTokens(text)) {
    stems.add(stem(token))
    for (const expanded of significantTokens(FORMATION_ACRONYMS[token])) stems.add(stem(expanded))
  }
  return stems
}

function expandedTokens(label, excluded = STOPWORDS) {
  return [...new Set(significantTokens(label, excluded).flatMap((token) => (
    Object.hasOwn(FORMATION_ACRONYMS, token) ? significantTokens(FORMATION_ACRONYMS[token], excluded) : [token]
  )))]
}

function primarySubject(value) {
  return formationSubject(value)
    .replace(/^BTS\s*-\s*(?:Services|Production)\s*-\s*/i, '')
    .replace(/^Formations? (?:des écoles?|d['’]ingénieur|aux métiers)[^-]*Bac\s*\+\s*\d\s*-?\s*/iu, '')
    .replace(/^(?:(?:diplôme|titre|formation) d['’])?ingénieure?\b/iu, '')
}

export function studyTerms(value) {
  return [...new Set(expandedTokens(primarySubject(value), DIPLOMA_WORDS).map((word) => word.length > 3 ? word.replace(/s$/, '') : word))]
}

function reviewedFormat(title, raw = {}) {
  const normalized = normalizeRelevanceText(title)
  if (/^(?:diplome d etat|d e|de|deass|dees|ifsi)\b/.test(normalized)) return 'de'
  if (/^dn ?made\b/.test(normalized) || /^DNM-/i.test(raw.nmc)) return 'dnmade'
  if (/^(?:(?:diplome|titre|formation) d )?ingenieure?\b/.test(normalized) || /^FI-/i.test(raw.nmc)) return 'ingenieur'
  return getNationalDiplomaFormat({ nmc: raw.nmc, nm: [title] }) || getNationalDiplomaFormat({ nmc: raw.diploma_level })
}

function studyOption(title) {
  return normalizeRelevanceText(formationDegree(title)).match(/\boptions? (.+)/)?.[1] || ''
}

// Each signal token accepts its own stem plus the stems of related terms.
function buildTokenAlternatives(token) {
  const related = RELATED_TERMS[token] || []
  const alternatives = [[stem(token)]]
  for (const term of related) {
    const parts = significantTokens(term).map(stem)
    if (parts.length) alternatives.push(parts)
  }
  return alternatives
}

function buildGroup(kind, label, weight, reason = label) {
  const tokens = expandedTokens(label)
  if (!tokens.length) return null
  return {
    kind,
    label,
    reason,
    weight,
    tokens: tokens.map((token) => ({ token, alternatives: buildTokenAlternatives(token) }))
  }
}

function getAnalysisBlock(analysis) {
  return analysis?.inscriptionResults || analysis || {}
}

function pickTitle(item, keys) {
  if (!item) return ''
  if (typeof item === 'string') return item
  for (const key of keys) {
    if (item[key]) return String(item[key])
  }
  return ''
}

function reviewedStudyGroup(study, jobs) {
  if (!study?.signalLabel || !Array.isArray(study.signalIds) || !study.signalIds.includes(study.signalId)
    || !study.jobTitle || !jobs.some((job) => job?.title === study.jobTitle)) return null
  const label = formationSubject(study.degree)
  const terms = studyTerms(label)
  if (!terms.length) return null
  const corroborated = study.signalId === 'projet'
    || (new Set(study.signalIds).size > 1 && study.signalIds.some((id) => /^r\d+$/.test(id)))
  return { kind: 'study', label, jobTitle: study.jobTitle, terms, format: reviewedFormat(label), option: studyOption(study.degree), reason: study.signalLabel, corroborated }
}

function domainGroups(domain) {
  const key = Object.keys(CAREER_DOMAIN_LABELS).find((id) => CAREER_DOMAIN_LABELS[id] === domain)
    || normalizeRelevanceText(domain).replace(/ /g, '_')
  const terms = CAREER_DOMAIN_TERMS[key] || []
  return terms.map((term) => buildGroup('domain', term, 0.65, CAREER_DOMAIN_LABELS[key] || term))
}

export function buildFormationRelevanceProfile({ analysis, profile = {} } = {}) {
  const block = getAnalysisBlock(analysis) || {}
  const jobs = Array.isArray(block.jobRecommendations) ? block.jobRecommendations : []
  const studies = Array.isArray(block.studyRecommendations) ? block.studyRecommendations : []
  const domains = Array.isArray(profile.career_domains) ? profile.career_domains : []

  if ([...studies, ...jobs].some((item) => item?.signalIds || item?.jobTitle)) {
    const groups = studies.map((study) => reviewedStudyGroup(study, jobs)).filter(Boolean)
    return { groups, anchored: true, reviewed: true }
  }
  const anchored = studies.some((study) => study?.signalLabel || study?.signalId)
  const groups = studies.slice(0, 8).map((item) => {
    const title = formationSubject(pickTitle(item, ['degree', 'diploma', 'title']))
    // Older analyses had an unchecked signalId. Do not present it as verified evidence.
    return item?.signalId ? buildGroup('study', title, 0.65) : buildGroup('study', title, 1, item?.signalLabel || title)
  }).filter(Boolean)
  if (!anchored) {
    groups.push(...jobs.slice(0, 8).map((item) => buildGroup('job', pickTitle(item, ['title', 'intitule']), 1)).filter(Boolean))
    groups.push(...domains.flatMap(domainGroups).filter(Boolean))
  }
  return { groups, anchored }
}

export function buildFormationExplorationProfile(relevance, profile) {
  if (!relevance.reviewed) return relevance
  // A nearby programme must explain its own match, not inherit the verified pair's evidence.
  return buildFormationRelevanceProfile({
    analysis: {
      studyRecommendations: relevance.groups.map(({ label }) => ({ degree: primarySubject(label) })),
      jobRecommendations: relevance.groups.map(({ jobTitle }) => ({ title: jobTitle }))
    },
    profile
  })
}

// Exact field words count fully; neighbouring terms only partially, so a
// formation sharing just the broader family never looks like a perfect match.
const RELATED_TERM_CREDIT = 0.6

function groupCoverage(group, formationStems) {
  let matched = 0
  for (const { alternatives } of group.tokens) {
    const [direct, ...related] = alternatives
    if (direct.every((part) => formationStems.has(part))) matched += 1
    else if (related.some((parts) => parts.every((part) => formationStems.has(part)))) matched += RELATED_TERM_CREDIT
  }
  return matched / group.tokens.length
}

function getFormationTitleText(formation) {
  const raw = formation?.raw || formation || {}
  const name = Array.isArray(raw.nm) ? raw.nm.find(Boolean) : raw.nm
  return formation?.title || raw.formation_name || name || raw.nmc
}

// The catalogue can prepare a programme once, independently of any student's choices.
export function prepareFormationRelevance(formation) {
  const raw = formation?.raw || formation || {}
  const title = formationDegree(getFormationTitleText(formation))
  const format = reviewedFormat(title, raw)
  const track = (name) => ({ terms: new Set(studyTerms(name)), option: studyOption(name) })
  const tracks = (Array.isArray(raw.fl) ? raw.fl : []).map(track).filter(({ terms }) => terms.size)
  const detailed = track(title)
  // fl lists the actual disciplines. Never pool words across tracks or use tf (family)
  // or aut (admission routes). A generic or missing fl falls back to the programme title.
  const subjects = tracks.length ? tracks : [detailed]
  const broad = raw.fl?.length > 1 || /\bportail\b/i.test(title)
  return { format, subjects, detailed, broad, grade: getNationalAcademicGrade(raw), stems: stemSet(primarySubject(title)) }
}

function scoreReviewedFormation({ format, subjects, detailed, broad, grade }, groups, levelMatches) {
  const matchedGroups = new Set()
  let best = { relevant: false, score: null, coverage: 0 }
  let incompatibleOption = false
  for (const group of groups) {
    if (group.format !== format && !(group.format === 'master' && grade === 'master')) continue
    for (const { terms: subject, option } of subjects) {
      const shared = group.terms.filter((term) => subject.has(term)).length
      if (!shared) continue
      const coverage = 2 * shared / (group.terms.length + subject.size)
      // A different state diploma can qualify for a different regulated profession.
      if (coverage < 2 / 3 || (format === 'de' && coverage !== 1)) continue
      if (!group.terms.every((term) => subject.has(term) || (!broad && detailed.terms.has(term)))) continue
      // The general title must not let another option of this diploma back in on the second pass.
      const actualOption = option || (broad ? '' : detailed.option)
      if (group.option && !` ${actualOption} `.includes(` ${group.option} `)) {
        incompatibleOption = true
        continue
      }
      matchedGroups.add(group.label)
      const focused = group.corroborated && !broad && coverage === 1 && (!actualOption || Boolean(group.option))
      const rawScore = Math.round(50 + 40 * coverage / Math.sqrt(subjects.length) + (levelMatches ? 2 : 0))
      const score = focused ? rawScore : Math.min(rawScore, BEST_MATCH_MIN_SCORE - 1)
      if (score > best.score) best = { relevant: true, score, coverage, reason: group.reason }
    }
  }
  return { ...best, matchedGroups: [...matchedGroups], incompatibleOption }
}

// Returns { relevant, score, coverage, matchedGroups }. Score is a 0-100 match
// percentage that only rises above ~85 when a recommendation is fully covered.
export function scoreFormationRelevance(formation, relevanceProfile, options) {
  return scorePreparedFormation(prepareFormationRelevance(formation), relevanceProfile, options)
}

export function scorePreparedFormation(programme, relevanceProfile, { levelMatches = false, explorationProfile } = {}) {
  const groups = relevanceProfile?.groups || []
  if (relevanceProfile?.reviewed) {
    const exact = scoreReviewedFormation(programme, groups, levelMatches)
    if (exact.relevant || !explorationProfile || exact.incompatibleOption || programme.format === 'de') return exact
    const close = scorePreparedFormation(programme, explorationProfile, { levelMatches })
    return close.relevant
      ? { ...close, score: Math.min(BEST_MATCH_MIN_SCORE - 1, close.score), exploratory: true }
      : exact
  }
  if (!groups.length) return { relevant: false, score: null, coverage: 0, matchedGroups: [] }

  const formationStems = programme.stems
  let best = 0
  let focused = false
  let reason = ''
  const matchedGroups = []
  for (const group of groups) {
    const coverage = groupCoverage(group, formationStems)
    if (coverage < 0.3) continue
    matchedGroups.push(group.label)
    if (coverage * group.weight > best) {
      best = coverage * group.weight
      reason = group.reason
      focused = coverage === 1 && group.weight === 1
        && formationStems.size <= group.tokens.length + 3 && !programme.broad
    }
  }

  if (best <= 0) return { relevant: false, score: null, coverage: 0, matchedGroups }

  // A broad portal can mention several interests without specialising in any of them.
  const score = Math.round(50 + best * 40 + (levelMatches ? 2 : 0))
  return {
    relevant: true,
    score: focused ? score : Math.min(BEST_MATCH_MIN_SCORE - 1, score),
    coverage: best,
    reason,
    matchedGroups
  }
}

// Search queries derived from the profile signals: recommended studies first
// (already formation-shaped), then the field words of recommended jobs, then
// chosen career domains.
export function buildRelevanceSearchQueries(relevanceProfile, limit = 8) {
  const seen = new Set()
  const queries = []
  const order = ['study', 'job', 'domain']
  for (const kind of order) {
    for (const group of relevanceProfile?.groups || []) {
      if (group.kind !== kind) continue
      const query = kind === 'study'
        ? group.label
        : [...new Set(significantOriginalWords(group.label))].slice(0, 3).join(' ')
      const key = normalizeRelevanceText(query)
      if (!key || seen.has(key)) continue
      seen.add(key)
      queries.push({ kind, query, label: group.label })
      if (queries.length >= limit) return queries
    }
  }
  return queries
}

export function buildRelevanceDiscoveryQueries(relevanceProfile, limit = 8) {
  const topics = buildRelevanceSearchQueries(relevanceProfile, limit)
  const excluded = relevanceProfile.reviewed ? DIPLOMA_WORDS : STOPWORDS
  const variants = topics.map(({ query }) => {
    const words = significantOriginalWords(query, excluded).flatMap((word) => (
      significantOriginalWords(FORMATION_ACRONYMS[normalizeRelevanceText(word)] || word, excluded)
    ))
    return [...new Set(words)].slice(0, 3).join(' ')
  })
  return [...new Set([...variants, ...topics.map(({ query }) => query)].filter(Boolean))]
}
