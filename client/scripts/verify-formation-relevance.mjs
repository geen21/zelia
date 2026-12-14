import assert from 'node:assert/strict'
import {
  BEST_MATCH_MIN_SCORE,
  buildFormationExplorationProfile,
  buildFormationRelevanceProfile,
  buildRelevanceSearchQueries,
  scoreFormationRelevance
} from '../src/lib/formationRelevance.js'
import { buildNationalRelevanceProfile, scoreNationalFormation } from '../src/lib/nationalFormationMatching.js'
import { getBestFormationResultKey, mixFormationResults } from '../src/lib/orientationFormationResults.js'

// Real profile reported as mismatched: field/technical jobs, bachelor preference.
const analysis = {
  jobRecommendations: [
    { title: 'Ingénieur environnement' },
    { title: 'Chef de chantier BTP' },
    { title: 'Technicien ou technicienne de maintenance industrielle' },
    { title: "Chargé d'étude en aménagement du territoire" },
    { title: 'Géomètre-expert' },
    { title: 'Concepteur de produit' }
  ],
  studyRecommendations: []
}
const profile = { formation_preferences: ['bachelor'], career_domains: ['construction_technique'] }
const relevanceProfile = buildFormationRelevanceProfile({ analysis, profile })

const row = (nm) => ({ type: 'formation', title: nm, raw: { nm: [nm] } })
const offTopic = [
  "Formations aux métiers de l'hôtellerie restauration Bac +3 - Bachelor Arts culinaires et entrepreneuriat / Option Cuisine",
  "Formations aux métiers de l'hôtellerie restauration Bac +3 - Bachelor Arts culinaires et entrepreneuriat / Option Pâtisserie",
  "Formation des écoles de commerce et de management Bac + 3 - ICN Bachelor en management (dit Sup'Est)",
  "Sciences Po / Instituts d'études politiques - Sciences Humaines et Sociales - Grade Licence - Campus de Dijon, Bachelor de Sciences Po, Mineure Union européenne, Europe centrale et orientale",
  "Formations aux métiers de l'hôtellerie restauration Bac +4 - Bachelor en Management International de l'Hôtellerie et de la restauration, parcours francophone",
  'Formation des écoles supérieure d\'art Bac + 3 - Bachelor of Arts in Fashion Design - Cursus francophone ou anglophone',
  'Bachelor in Management (BSc)'
]
for (const title of offTopic) {
  const result = scoreFormationRelevance(row(title), relevanceProfile, { levelMatches: true })
  assert.equal(result.relevant, false, `Off-topic formation must be filtered out: ${title}`)
}

const onTopic = [
  'Licence professionnelle Métiers du BTP : génie civil et construction',
  'BUT Génie civil - construction durable',
  'Bachelor Environnement et développement durable',
  'Licence Géographie et aménagement - parcours aménagement du territoire et urbanisme',
  'BTS Géomètre topographe et modélisation numérique',
  'BTS Maintenance des systèmes option systèmes de production',
  'BTS Conception des processus de réalisation de produits option A production unitaire'
]
for (const title of onTopic) {
  const result = scoreFormationRelevance(row(title), relevanceProfile)
  assert.equal(result.relevant, true, `On-topic formation must be kept: ${title}`)
  assert.ok(result.score >= 70 && result.score <= 98, `Unexpected score ${result.score} for ${title}`)
}

const fullCoverage = scoreFormationRelevance(row("Licence Aménagement du territoire"), relevanceProfile, { levelMatches: true })
const partialCoverage = scoreFormationRelevance(row('BTS Maintenance des véhicules'), relevanceProfile, { levelMatches: true })
assert.ok(fullCoverage.score >= BEST_MATCH_MIN_SCORE, 'A fully covered recommendation earns the best-match badge')
assert.ok(partialCoverage.score < BEST_MATCH_MIN_SCORE, 'A partial match must not earn the best-match badge')
assert.ok(fullCoverage.score > partialCoverage.score)

const queries = buildRelevanceSearchQueries(relevanceProfile, 8).map((entry) => entry.query)
assert.ok(queries.includes('environnement'), queries.join(' | '))
assert.ok(queries.includes('chantier btp'), queries.join(' | '))
assert.ok(queries.includes('aménagement territoire'), 'Search queries keep accents for the catalog search')
assert.ok(queries.every((query) => !/^(bachelor|bts|licence)$/i.test(query)), 'Bare diploma words are never search topics')

assert.deepEqual(scoreFormationRelevance(row('BTS Maintenance'), { groups: [] }), { relevant: false, score: null, coverage: 0, matchedGroups: [] })

for (const [degree, title] of [
  ['BTS SIO', 'BTS Services informatiques aux organisations'],
  ['BTS Services informatiques aux organisations', 'BTS SIO']
]) {
  const studyProfile = buildFormationRelevanceProfile({ analysis: {
    personalityType: 'Le Créateur', studyRecommendations: [{ degree, signalLabel: 'Programmer un outil' }]
  } })
  const result = scoreFormationRelevance(row(title), studyProfile, { levelMatches: true })
  assert.equal(result.relevant, true, `Diploma acronyms must match in both directions: ${degree} -> ${title}`)
  assert.equal(result.score, 92, 'The acronym and full title describe the same study recommendation')
  assert.equal(result.reason, 'Programmer un outil')
  assert.equal(scoreFormationRelevance(row('BTS Métiers de la mode'), studyProfile).relevant, false)
  assert.equal(scoreFormationRelevance(row('BTS Tourisme'), studyProfile).relevant, false)
}

assert.equal(getBestFormationResultKey(mixFormationResults([{ id: 1, matchScore: BEST_MATCH_MIN_SCORE - 1 }], [])), null)
assert.equal(getBestFormationResultKey(mixFormationResults([{ id: 1, matchScore: BEST_MATCH_MIN_SCORE }], [])), 'formation-1')

function reviewed(degree, signalIds = ['r707', 'domaine1']) {
  const evidence = { signalIds, signalId: signalIds[0], signalLabel: 'Choix de l’élève' }
  return buildNationalRelevanceProfile({ analysis: {
    jobRecommendations: [{ title: 'Métier vérifié', training: degree, ...evidence }],
    studyRecommendations: [{ degree, jobTitle: 'Métier vérifié', ...evidence }]
  }, profile: { career_domains: ['service_public'], strong_subjects: ['maths'] } })
}

const nice = {
  id: 9857, nmc: 'L1-Info', fl: ['L1 - Informatique'], tf: ['Etudes de santé', 'Licence'],
  nm: ['Licence - Informatique - Accès Santé (LAS)'], aut: ['Santé']
}
const portal = {
  ...nice, nmc: 'L1-ST', nm: ['Licence - Portail Chimie - Physique - Informatique - Accès Santé (LAS)'],
  fl: ['Chimie', 'Physique', 'Mathématiques', 'MIASHS', 'Informatique', 'Electronique', 'Sciences de la Terre', 'Sciences et technologies']
}
const computing = reviewed('Licence Informatique')
const exact = scoreNationalFormation(nice, computing)
assert.equal(exact.reason, 'Choix de l’élève')
assert.ok(exact.score >= BEST_MATCH_MIN_SCORE)
assert.ok(scoreNationalFormation(nice, reviewed('Licence Informatique', ['r707'])).score < BEST_MATCH_MIN_SCORE)
assert.equal(scoreNationalFormation(nice, reviewed('Licence Sciences pour la santé')).relevant, false)
assert.equal(scoreNationalFormation(nice, reviewed('Licence Information et communication')).relevant, false)
assert.equal(scoreNationalFormation(nice, reviewed('BUT Informatique')).relevant, false)
assert.equal(scoreNationalFormation(portal, reviewed('Licence Sciences pour la santé')).relevant, false)
assert.equal(scoreNationalFormation(portal, reviewed('Licence Physique Chimie')).relevant, false)
const broad = scoreNationalFormation(portal, computing)
assert.ok(broad.relevant && broad.score < BEST_MATCH_MIN_SCORE)
assert.equal(scoreNationalFormation({ nmc: 'L1-Info' }, computing).relevant, true)
assert.equal(scoreNationalFormation({ nmc: 'L1-Sante', fl: ['L1 - Sciences pour la santé'] }, reviewed('Licence Sciences pour l’ingénieur')).relevant, false)
assert.equal(scoreNationalFormation({ nm: ['Licence - Droit - mineure informatique'] }, computing).relevant, false)
assert.equal(scoreNationalFormation({ nm: ['BUT - Informatique'] }, computing).relevant, false)
assert.equal(scoreNationalFormation({ nm: ['D.E Educateur Technique Spécialisé'] }, reviewed('Diplôme d’État d’éducateur spécialisé')).relevant, false)
assert.equal(scoreNationalFormation({ nm: ['D.E Infirmier'] }, reviewed('Diplôme d’État d’infirmier')).relevant, true)
const english = reviewed('Licence LLCER anglais')
const languageTrack = { nmc: 'L1-LLCER', fl: ['L1 - Langues, littératures et civilisations étrangères et régionales'] }
assert.equal(scoreNationalFormation({ ...languageTrack, nm: ['Licence LLCER allemand'] }, english).relevant, false)
assert.equal(scoreNationalFormation({ ...languageTrack, nm: ['Licence LLCER anglais'] }, english).relevant, true)
const engineer = { nmc: 'FI-BAC5', fl: ["Formation d'ingénieur Bac + 5"], nm: ["Formation d'ingénieur Bac + 5 - Informatique"] }
assert.equal(scoreNationalFormation(engineer, reviewed('Diplôme d’ingénieur en informatique')).relevant, true)
assert.equal(scoreNationalFormation(engineer, computing).relevant, false)
const ciel = (option) => ({
  nmc: 'BTS-CIEL', fl: [`BTS - Cybersécurité, Informatique et réseaux, Electronique - Option ${option}`]
})
const networkTrack = reviewed('BTS CIEL option A : Informatique et réseaux')
assert.equal(scoreNationalFormation(ciel('B : Electronique et réseaux'), networkTrack).relevant, false)
assert.ok(scoreNationalFormation(ciel('A : Informatique et réseaux'), networkTrack).score >= BEST_MATCH_MIN_SCORE)
assert.ok(scoreNationalFormation(ciel('B : Electronique et réseaux'), reviewed('BTS CIEL')).score < BEST_MATCH_MIN_SCORE)
const motion = {
  fl: ['DN MADE - Numérique'],
  nm: ['DN MADE - Numérique - Spécialité : Designer graphique numérique option motion']
}
const unspecialized = scoreNationalFormation(motion, reviewed('DN MADE Numérique'))
assert.ok(unspecialized.relevant && unspecialized.score < BEST_MATCH_MIN_SCORE)
assert.ok(scoreNationalFormation(motion, reviewed('DN MADE Numérique option motion')).score >= BEST_MATCH_MIN_SCORE)
assert.equal(scoreNationalFormation(motion, reviewed('DN MADE Graphisme option motion')).relevant, false)
const orphan = buildNationalRelevanceProfile({
  analysis: { studyRecommendations: [{ degree: 'Licence Informatique', jobTitle: 'Métier absent', signalIds: ['r707'], signalId: 'r707', signalLabel: 'Numérique' }] },
  profile: { career_domains: ['science_numerique'], strong_subjects: ['numerique'] }
})
assert.equal(scoreNationalFormation(nice, orphan).relevant, false)

const withExploration = (row, relevance) => scoreNationalFormation(row, relevance, {}, buildFormationExplorationProfile(relevance))
assert.equal(withExploration(nice, orphan).relevant, false, 'An orphaned study must not become an exploratory recommendation')
assert.equal(withExploration(nice, reviewed('Licence Information et communication')).relevant, false)
assert.equal(withExploration(ciel('B : Electronique et réseaux'), networkTrack).relevant, false)
assert.equal(withExploration({ nm: ['D.E Educateur Technique Spécialisé'] }, reviewed('Diplôme d’État d’éducateur spécialisé')).relevant, false)
assert.equal(withExploration({ nm: ['BTS - Services - Tourisme'] }, reviewed('BTS SIO')).relevant, false)
assert.equal(withExploration({ nm: ['BTS - Production - Conception de produits (1ère année commune)'] }, reviewed('BTS Communication')).relevant, false)

console.log('Formation relevance: off-topic catalog rows filtered, on-topic rows kept, honest scores and best-match threshold verified.')
