import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  PiArrowLeft,
  PiArrowClockwise,
  PiArrowRight,
  PiBackpack,
  PiBookOpenText,
  PiBooks,
  PiBriefcase,
  PiBuildings,
  PiCalculator,
  PiCaretDoubleDown,
  PiCertificate,
  PiChartBar,
  PiCheckCircle,
  PiCoins,
  PiCookingPot,
  PiFlagCheckered,
  PiFlask,
  PiGlobeHemisphereWest,
  PiGraduationCap,
  PiHeart,
  PiHouseLine,
  PiLaptop,
  PiLightbulb,
  PiMountains,
  PiNotebook,
  PiPaintBrush,
  PiPalette,
  PiPath,
  PiShareNetwork,
  PiShieldCheck,
  PiStorefront,
  PiTranslate,
  PiWrench
} from 'react-icons/pi'
import { orientationAPI, usersAPI, ecolesAPI } from '../lib/api.js'
import { AI_JOB_DECK_SIZE } from '../lib/orientationJobs.js'
import PersonaRevealCard from '../components/PersonaRevealCard.jsx'
import SEO from '../components/SEO.jsx'
import OrientationLoading from '../components/OrientationLoading.jsx'
import OrientationMilestoneReward from '../components/OrientationMilestoneReward.jsx'
import OrientationFormationResults, { FormationInterestHint } from '../components/OrientationFormationResults.jsx'
import OrientationPersonalityAnalysis from '../components/OrientationPersonalityAnalysis.jsx'
import OrientationCallback from '../components/OrientationCallback.jsx'
import OrientationResultsFeedback from '../components/OrientationResultsFeedback.jsx'
import { SCHOOL_SHARING_VERSION } from '../lib/schoolSharing'
import { mixFormationResults, selectPartnerSchoolResults } from '../lib/orientationFormationResults.js'
import { CAREER_DOMAIN_LABELS } from '../lib/orientationEvidence.js'
import { getNationalFormationTitle, getNationalStudyLevels } from '../lib/nationalFormationMatching.js'
import { getDepartmentCode, getDepartmentCodes, getStudyDepartmentCodes, STUDY_DEPARTMENT_QUESTION_ID } from '../lib/departments.js'
import StudyDepartmentPicker from '../components/StudyDepartmentPicker.jsx'
import { filterCandidatesByTargetStudyLevel, getTargetStudyLevel } from '../lib/formationLevel.js'
import { buildLoreleiUrl, buildPersonaAvatarConfig, computePersonaFromAnswers } from '../lib/personas.js'
import { getAnswerChoiceIndex, getAnswerChoices, isAgreementQuestion, isDilemmaQuestion } from '../lib/questionScale.js'
import {
  currentProgressAnswers, hasDeclaredInterest, isCurrentOrientationBank,
  ORIENTATION_PROGRESS_VERSION as ANSWERS_PROGRESS_VERSION, ORIENTATION_QUESTION_LIMIT as QUESTION_LIMIT
} from '../lib/orientationBank.js'
import { getOrientationMilestone } from '../lib/orientationMilestones.js'
import { trackOrientationEvent } from '../lib/analytics.js'
import { attemptError, beginOrientationAttempt, forgetOrientationAttempt, generateAndConfirm, isSavedAnalysis, readAttempt, readOrientationAttempt, updateOrientationAttempt } from '../lib/orientationAttempt.js'
import { getOrientationSelection, normalizeExtraInfoEntries } from '../lib/userContext.js'
import { selectedFormations as selectedFormationItems } from '../lib/adminSelections.js'
import { ZELIA_MASCOT_SRC } from '../lib/brandAssets.js'
import './OrientationFlow.css'

const ANSWERS_PROGRESS_KEY = 'answers_progress'
const RESULTS_SESSION_KEY = 'orientation_result_session'
const FINAL_SELECTION_QUESTION_ID = 'orientation_final_selection'
const QUESTION_SEGMENTS = 4
const ANSWER_REPEAT_GUARD_MS = 150
const DRAG_THRESHOLD = 96
const MAX_PROPOSAL_DECK = 24
const MAX_FINAL_RESULTS = 14
const AI_FORMATION_DECK_SIZE = 8
const AI_FORMATION_KEYWORD_COUNT = 6
const CATALOG_RETRY_ATTEMPTS = 2
const PRESELECTED_CANDIDATES_PER_KIND = 4
const MAX_PARTNER_FINAL_RESULTS = 4
const FORMATION_MATCHING_TIMEOUT_MS = 20000
const CATALOG_SEARCH_CONCURRENCY = 4
const MAX_FORMATION_QUERY_VARIANTS = 2
const FINAL_FORMATION_SEARCH_PLAN_COUNT = 4
const FINAL_FORMATION_PAGE_SIZE = 10
const PROFILE_IDENTITY_KEY = 'orientation_profile_identity'
const ANALYSIS_ERROR_MESSAGES = new Map([
  ['ORIENTATION_PREFERENCES_UNAVAILABLE', 'Tes préférences n’ont pas pu être relues.'],
  ['ORIENTATION_ANALYSIS_INCOMPLETE', 'Ton bilan n’a pas pu être terminé.'],
  ['ORIENTATION_ANALYSIS_UNAVAILABLE', 'La préparation du bilan est momentanément indisponible.'],
  ['ORIENTATION_ANALYSIS_TIMEOUT', 'Ton bilan met plus de temps que prévu.'],
  ['ORIENTATION_STATUS_UNAVAILABLE', 'Impossible de vérifier si ton bilan a été enregistré.'],
  ['ORIENTATION_ATTEMPT_SUPERSEDED', 'Un autre passage a remplacé celui-ci.']
])
const DEFAULT_PROFILE_IDENTITY = { firstName: '', lastName: '' }
const FORMATION_ANCHOR_STOPWORDS = new Set(['formation', 'formations', 'piste', 'parcours', 'etude', 'etudes', 'ecole', 'ecoles', 'universite', 'lycee', 'cfa', 'iut', 'cnam', 'greta', 'diplome', 'metier', 'metiers', 'professionnel', 'professionnelle', 'initiale', 'alternance', 'bts', 'but', 'dut', 'licence', 'bachelor', 'master', 'mastere', 'mba', 'msc', 'ingenieur', 'de', 'du', 'des', 'en', 'et', 'a', 'au', 'aux', 'le', 'la', 'les', 'pour', 'avec', 'dans', 'niveau', 'vise'])

const FORMATION_PREFERENCE_OPTIONS = [
  { label: 'BTS', value: 'bts', icon: PiCertificate, description: 'BTS, BTSA et BTS maritimes' },
  { label: 'BUT', value: 'but', icon: PiBuildings, description: 'Formations en IUT, en 3 ans' },
  { label: 'Licence', value: 'licence', icon: PiBooks, description: 'Licences générales et professionnelles' },
  { label: 'Bachelor', value: 'bachelor', icon: PiGraduationCap, description: 'Bachelors d’écoles à bac +3' },
  { label: 'Master', value: 'master', icon: PiGraduationCap, description: 'Masters et diplômes de grade master' },
  { label: 'École spécialisée', value: 'ecole_specialisee', icon: PiBuildings, description: 'Ingénieur, commerce, santé, social, arts…' },
  { label: 'Alternance', value: 'alternance', icon: PiBriefcase, description: 'Apprentissage selon le diplôme choisi' },
  { label: 'Prépa', value: 'prepa', icon: PiPath, description: 'CPGE scientifiques, économiques ou littéraires' }
]

// Labels kept only for reading previously saved profiles, never as new choices.
const LEGACY_FORMATION_PREFERENCE_OPTIONS = [
  { label: 'Doctorat', value: 'doctorat' },
  { label: 'CAP ou bac pro', value: 'voie_pro' }
]

function getVisibleFormationPreferences(values) {
  return Array.isArray(values)
    ? values.filter((value) => FORMATION_PREFERENCE_OPTIONS.some((option) => option.value === value))
    : []
}

const CAREER_DOMAIN_OPTIONS = [
  { value: 'sante_soin', icon: PiHeart },
  { value: 'construction_technique', icon: PiWrench },
  { value: 'creation_communication', icon: PiPalette },
  { value: 'service_public', icon: PiShieldCheck },
  { value: 'terrain_sport', icon: PiMountains },
  { value: 'science_numerique', icon: PiLightbulb },
  { value: 'hotellerie_restauration', icon: PiCookingPot },
  { value: 'commerce_entrepreneuriat', icon: PiStorefront }
].map((option) => ({ ...option, label: CAREER_DOMAIN_LABELS[option.value] }))

const STRONG_SUBJECT_OPTIONS = [
  { label: 'Maths', value: 'maths', icon: PiCalculator },
  { label: 'Français', value: 'francais', icon: PiBookOpenText },
  { label: 'Anglais', value: 'anglais', icon: PiTranslate },
  { label: 'Sciences', value: 'sciences', icon: PiFlask },
  { label: 'Éco', value: 'eco', icon: PiCoins },
  { label: 'Arts', value: 'arts', icon: PiPaintBrush },
  { label: 'Numérique', value: 'numerique', icon: PiLaptop }
]

const FORMATION_PREFERENCE_SEARCH_QUERIES = {
  bts: 'bts',
  but: 'but',
  licence: 'licence',
  bachelor: 'bachelor',
  master: 'master',
  doctorat: 'doctorat',
  ecole_specialisee: 'école spécialisée',
  alternance: 'alternance',
  prepa: 'classe préparatoire',
  voie_pro: 'cap bac professionnel'
}

const CAREER_DOMAIN_SEARCH_QUERIES = {
  sante_soin: 'santé soins',
  construction_technique: 'construction technique',
  creation_communication: 'création communication',
  service_public: 'service public',
  terrain_sport: 'sport environnement',
  science_numerique: 'sciences numérique',
  hotellerie_restauration: 'hôtellerie restauration',
  commerce_entrepreneuriat: 'commerce entrepreneuriat'
}

const STRONG_SUBJECT_SEARCH_QUERIES = {
  maths: 'mathématiques',
  francais: 'lettres',
  anglais: 'langues',
  sciences: 'sciences',
  eco: 'économie',
  arts: 'arts',
  numerique: 'informatique'
}

const MICRO_STEPS = [
  {
    id: 'school_level',
    title: "Tu es aujourd'hui en...",
    options: [
      { label: '3e', value: '3e', icon: PiNotebook },
      { label: '2nde', value: '2nde', icon: PiBackpack },
      { label: '1ère', value: '1ere', icon: PiBooks },
      { label: 'Terminale', value: 'terminale', icon: PiFlagCheckered },
      { label: 'Post-bac', value: 'post_bac', icon: PiGraduationCap }
    ]
  },
  {
    id: 'strong_subjects',
    title: 'Tu te sens solide en...',
    multi: true,
    options: STRONG_SUBJECT_OPTIONS
  },
  {
    id: 'grade_confidence',
    title: 'Ta moyenne dans ces matières fortes, c’est plutôt...',
    options: [
      { label: 'Moins de 10', value: '<10', icon: PiChartBar },
      { label: '10-12', value: '10-12', icon: PiChartBar },
      { label: '12-14', value: '12-14', icon: PiChartBar },
      { label: '14-16', value: '14-16', icon: PiChartBar },
      { label: '16+', value: '16+', icon: PiChartBar }
    ]
  },
  {
    id: 'formation_preferences',
    title: 'Quelles formations veux-tu voir en priorité ?',
    selectionNoun: 'formats',
    multi: true,
    maxSelections: 3,
    options: FORMATION_PREFERENCE_OPTIONS
  },
  {
    id: 'study_location',
    title: 'Où aimerais-tu étudier ?',
    options: [
      { label: 'Près de chez moi', value: 'near_home', icon: PiHouseLine },
      { label: "N'importe où", value: 'both', icon: PiGlobeHemisphereWest }
    ]
  },
  {
    id: 'career_domains',
    title: 'Quels univers t’attirent le plus ?',
    selectionNoun: 'univers',
    multi: true,
    maxSelections: 3,
    options: CAREER_DOMAIN_OPTIONS
  }
]

const LOCATION_STEP_ID = 'study_location'

function getMicroStepsForIntent() {
  return MICRO_STEPS
}

function getSelectedOptionLabels(options, selectedValues) {
  const values = Array.isArray(selectedValues) ? selectedValues : []
  return options
    .filter((option) => values.includes(option.value))
    .map((option) => option.label)
}

function getSelectedFormationPreferenceOptions(profile = {}) {
  const selectedPreferences = Array.isArray(profile.formation_preferences) ? profile.formation_preferences : []
  return [...FORMATION_PREFERENCE_OPTIONS, ...LEGACY_FORMATION_PREFERENCE_OPTIONS]
    .filter((option) => selectedPreferences.includes(option.value))
}

function getSelectedCareerDomainOptions(profile = {}) {
  const selectedDomains = Array.isArray(profile.career_domains) ? profile.career_domains : []
  return CAREER_DOMAIN_OPTIONS.filter((option) => selectedDomains.includes(option.value))
}

function buildFormationPreferenceSignal(profile = {}) {
  const preferenceLabels = getSelectedFormationPreferenceOptions(profile).map((option) => option.label)

  return preferenceLabels.join(', ').slice(0, 160)
}

function buildCareerDomainSignal(profile = {}) {
  const domainLabels = getSelectedOptionLabels(CAREER_DOMAIN_OPTIONS, profile.career_domains)

  return domainLabels.join(', ').slice(0, 160)
}

function buildOrientationSearchProfile(profile = {}) {
  const studyDepartments = getDepartmentCodes(profile.study_department)
  return {
    gradeConfidence: String(profile.grade_confidence || '').trim(),
    schoolLevel: String(profile.school_level || '').trim(),
    targetLevel: String(profile.target_level || '').trim(),
    studyLocation: String(profile.study_location || '').trim(),
    studyDepartment: studyDepartments[0] || '',
    studyDepartments,
    strongSubjects: getSelectedOptionLabels(STRONG_SUBJECT_OPTIONS, profile.strong_subjects),
    formationPreferences: getSelectedFormationPreferenceOptions(profile).map((option) => option.label),
    careerDomains: getSelectedOptionLabels(CAREER_DOMAIN_OPTIONS, profile.career_domains)
  }
}

function sanitizeMicroProfileForIntent(profile, intent) {
  if (!profile || typeof profile !== 'object') return {}
  const allowedIds = new Set(getMicroStepsForIntent(intent).map((step) => step.id))
  const sanitized = Object.fromEntries(Object.entries(profile).filter(([key]) => allowedIds.has(key)))
  if (Object.hasOwn(sanitized, 'career_domains')) sanitized.career_domains = getSelectedCareerDomainOptions(sanitized).map(({ value }) => value)
  if (sanitized.study_location === 'move_city') sanitized.study_location = 'both'
  if (Object.hasOwn(profile, 'study_department')) sanitized.study_department = getDepartmentCodes(profile.study_department)
  if (sanitized.study_location !== 'near_home') delete sanitized.study_department
  return sanitized
}

async function runWithConcurrency(items, limit, mapper) {
  if (!items.length) return []

  const results = new Array(items.length)
  let nextIndex = 0
  const workerCount = Math.min(Math.max(limit, 1), items.length)

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex
      nextIndex += 1
      results[currentIndex] = await mapper(items[currentIndex], currentIndex)
    }
  }))

  return results
}

async function retryAsync(action, { attempts = 3, label = 'operation', isValidResult = () => true } = {}) {
  let lastError = null

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const result = await action(attempt)
      if (isValidResult(result)) return result
      lastError = new Error(`${label} returned an invalid result`)
    } catch (error) {
      lastError = error
    }

    if (attempt < attempts) {
      console.warn(`${label} failed, retrying ${attempt + 1}/${attempts}`, lastError)
    }
  }

  throw lastError || new Error(`${label} failed`)
}

function hasAnySearchTerm(value, terms) {
  const normalized = normalizeDiversityText(value)
  return terms.some((term) => new RegExp(`\\b${term}\\b`).test(normalized))
}

function uniqueSearchQueries(queries) {
  const seen = new Set()
  return queries.filter((query) => {
    const normalized = normalizeDiversityText(query)
    if (!normalized || seen.has(normalized)) return false
    seen.add(normalized)
    return true
  })
}

function getStoredJson(key, fallback, storage = localStorage) {
  try {
    const raw = storage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function normalizeProfileIdentity(value = {}) {
  return {
    firstName: String(value.firstName || value.first_name || value.prenom || '').trim(),
    lastName: String(value.lastName || value.last_name || value.nom || '').trim()
  }
}

function mergeProfileIdentity(current = DEFAULT_PROFILE_IDENTITY, incoming = DEFAULT_PROFILE_IDENTITY) {
  const currentIdentity = normalizeProfileIdentity(current)
  const incomingIdentity = normalizeProfileIdentity(incoming)
  return {
    firstName: currentIdentity.firstName || incomingIdentity.firstName,
    lastName: currentIdentity.lastName || incomingIdentity.lastName
  }
}

function getStoredDepartment() {
  const stored = getStoredJson('registration_department', null)
  if (stored && typeof stored === 'object') return stored
  return { code: '', name: '' }
}

function getProfileDepartment(profile, fallback) {
  const code = profile?.department || ''
  const name = profile?.department_name || profile?.institution_data?.department_name || code
  return code || name ? { code, name } : fallback
}

function normalizeLocationText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function isSameLocation(left, right) {
  const a = normalizeLocationText(left)
  const b = normalizeLocationText(right)
  if (!a || !b) return false
  return a === b || a.includes(b) || b.includes(a)
}

function getCandidateCity(candidate) {
  return candidate?.raw?.city || candidate?.raw?.commune || candidate?.city || ''
}

function filterNearHomeCandidates(candidates, profile = {}, department = {}) {
  const codes = getStudyDepartmentCodes(profile, department)
  if (!codes.length) return profile.study_location === 'near_home' ? [] : candidates
  return candidates.filter((candidate) => codes.includes(getDepartmentCode(candidate?.raw?.department)))
}

function limitPartnerCandidates(candidates, maxCount = MAX_PARTNER_FINAL_RESULTS) {
  const seenSchools = new Map()
  const limited = []

  for (const candidate of candidates) {
    const schoolKey = normalizeLocationText(candidate?.raw?.school_name || candidate.title)
    const count = seenSchools.get(schoolKey) || 0
    if (count >= 2) continue
    seenSchools.set(schoolKey, count + 1)
    limited.push(candidate)
    if (limited.length >= maxCount) break
  }

  return limited
}

function selectPartnerCandidatesForFinal(rawPartners = [], profile = {}, department = {}, rejectedProposals = [], liked = [], maxCount = MAX_PARTNER_FINAL_RESULTS) {
  const levelCompatiblePartners = filterCandidatesByTargetStudyLevel(rawPartners, profile)
  const compatiblePartners = levelCompatiblePartners.length ? levelCompatiblePartners : rawPartners
  const preferredLocalPartners = filterNearHomeCandidates(compatiblePartners, profile, department)
  const sourcePartners = preferredLocalPartners

  return filterRejectedCandidates(
    limitPartnerCandidates(sourcePartners, maxCount),
    rejectedProposals,
    liked
  )
}

function getStoredAnswersProgress() {
  const url = new URL(window.location.href)
  if (url.searchParams.get('nouveau') === '1') {
    url.searchParams.delete('nouveau')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    for (const key of [
      ANSWERS_PROGRESS_KEY,
      'answers_cache',
      'orientation_micro_profile',
      'orientation_resume_after_auth',
      'orientation_persona',
      'avatar_url'
    ]) localStorage.removeItem(key)
    sessionStorage.removeItem(RESULTS_SESSION_KEY)
    forgetOrientationAttempt()
    return {}
  }

  const stored = getStoredJson(ANSWERS_PROGRESS_KEY, null)
  const answers = currentProgressAnswers(stored)
  if (Object.keys(answers).length) return answers

  localStorage.removeItem(ANSWERS_PROGRESS_KEY)
  localStorage.removeItem('answers_cache')
  localStorage.removeItem('orientation_resume_after_auth')
  sessionStorage.removeItem(RESULTS_SESSION_KEY)
  forgetOrientationAttempt()
  return {}
}

function saveAnswersProgress(answers) {
  localStorage.setItem(ANSWERS_PROGRESS_KEY, JSON.stringify({
    version: ANSWERS_PROGRESS_VERSION,
    questionLimit: QUESTION_LIMIT,
    answers
  }))
}

function cleanQuestionText(raw) {
  if (typeof raw !== 'string') return raw || ''
  const trimmed = raw.trim()
  if (trimmed.startsWith('(')) {
    const firstQuote = trimmed.indexOf('"')
    const secondQuote = trimmed.indexOf('"', firstQuote + 1)
    if (firstQuote !== -1 && secondQuote !== -1) return trimmed.slice(firstQuote + 1, secondQuote)
  }
  return trimmed
}

function getAnalysisBlock(results) {
  return results?.inscriptionResults || results || null
}

function selectionKey(ids) {
  return JSON.stringify([...ids].sort())
}

async function readFormationSelection(attemptId, required = false) {
  const response = await usersAPI.getExtraInfo({ timeout: 10000 })
  const candidates = getOrientationSelection(normalizeExtraInfoEntries(response))
  if (!required && (!Array.isArray(candidates) || !candidates.some((item) => item?.attemptId === attemptId))) return null
  if (!Array.isArray(candidates) || candidates.some((item) => item?.attemptId !== attemptId)) throw new Error('Missing matching selection')
  const formations = selectedFormationItems(candidates).filter((item) => item.id)
  return {
    candidates, formations, ids: new Set(formations.map((item) => item.id)),
    dismissed: new Map(candidates.filter((item) => item.recommendationDismissed).map((item) => [item.id, restoreSelectedFormation(item)])),
    pending: candidates.some((item) => item.confirmationPending)
  }
}

async function saveFormationLikes(candidates, ids, dismissed) {
  try {
    const { data } = await usersAPI.saveOrientationLikes(candidates)
    if (data?.message !== 'Saved') throw new Error('Missing orientation likes confirmation')
  } catch (failure) {
    if (failure.response?.status < 500) throw failure
    // The server may have committed the click before the response was lost.
    const saved = await readFormationSelection(candidates[0].attemptId)
    if (!saved?.pending || selectionKey(saved.ids) !== selectionKey(ids) || selectionKey(saved.dismissed.keys()) !== selectionKey(dismissed.keys())) throw failure
  }
}

function cacheFormationSelection(candidates) {
  try {
    const session = getStoredJson(RESULTS_SESSION_KEY, null, sessionStorage)
    if (session && readOrientationAttempt()?.id === session.attemptId && candidates.every((item) => item.attemptId === session.attemptId)) {
      updateOrientationAttempt({ id: session.attemptId }, { hasSelection: true })
      sessionStorage.setItem(RESULTS_SESSION_KEY, JSON.stringify({ ...session, hasSelection: true }))
      localStorage.setItem(FINAL_SELECTION_QUESTION_ID, JSON.stringify(candidates))
    }
  } catch (storageError) {
    console.warn('Orientation selection cache update failed', storageError)
  }
}

function formationSuggestionKeys(candidate) {
  const raw = candidate.raw || {}
  const school = raw.etab_uai || getCandidateSchoolTitle(candidate)
  const place = raw.commune || raw.city
  const title = getCandidateFormationTitle(candidate)
  return [
    candidate.id,
    raw.canonical_slug && `canonical:${raw.canonical_slug}`,
    raw.gta && raw.etab_uai && `source:${[raw.etab_uai, raw.gta, place].map(normalizeDiversityText).join('|')}`,
    title && getCandidateSchoolTitle(candidate) && `label:${[title, getCandidateSchoolTitle(candidate), place].map(normalizeDiversityText).join('|')}`,
    raw.nmc && school && `catalogue:${[raw.nmc, school, place].map(normalizeDiversityText).join('|')}`
  ].filter(Boolean)
}

function withoutSeenFormations(candidates, seen) {
  const keys = new Set(seen)
  return candidates.filter((candidate) => {
    const offerKeys = formationSuggestionKeys(candidate)
    if (offerKeys.some((key) => keys.has(key))) return false
    offerKeys.forEach((key) => keys.add(key))
    return true
  })
}

function restoreSelectedFormation(candidate) {
  const raw = candidate.raw || {}
  const title = candidate.detail?.title || candidate.title
  if (candidate.sourceTable === 'ecoles_partenaires') {
    return normalizePartnerFormation({
      ...raw, id: candidate.rawId || raw.id, formation_name: raw.formation_name || title,
      school_name: raw.school_name || candidate.schoolName, city: raw.city || candidate.city,
      department: raw.department || candidate.department,
      highlight_in_results: raw.highlight_in_results ?? candidate.highlight_in_results,
      link: raw.link || candidate.link, match_score: candidate.matchScore, match_reason: candidate.matchReason
    })
  }
  return {
    ...normalizeFormation({
      ...raw, id: candidate.rawId || raw.id, nm: raw.nm || [title],
      etab_nom: raw.etab_nom || candidate.schoolName, commune: raw.commune || candidate.city,
      etab_url: raw.etab_url || candidate.link, match_score: candidate.matchScore
    }),
    id: candidate.id, matchReason: candidate.matchReason
  }
}

function pickStudyTitle(study) {
  if (!study) return ''
  return study.degree || study.diploma || study.title || study.type || ''
}

function pickJobTitle(job) {
  if (!job) return ''
  return job.title || job.intitule || String(job || '')
}

function extractKeywords(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 4)
    .filter((token) => !['formation', 'metier', 'ecole', 'master', 'licence', 'bachelor'].includes(token))
    .slice(0, 4)
    .join(' ')
}

function uniquePlans(plans) {
  const seen = new Set()
  return (plans || []).filter((plan) => {
    const key = `${plan?.kind || ''}-${plan?.query || ''}-${plan?.title || ''}`.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function balancePlansForIntent(primaryPlans, intent, fallbackPlans = [], maxCount = 6) {
  if (intent !== 'both') return uniquePlans(primaryPlans).slice(0, maxCount)

  const plans = uniquePlans(primaryPlans)
  const fallbacks = uniquePlans(fallbackPlans)
  const formations = uniquePlans([
    ...plans.filter((plan) => plan.kind === 'formation'),
    ...fallbacks.filter((plan) => plan.kind === 'formation')
  ])
  const metiers = uniquePlans([
    ...plans.filter((plan) => plan.kind === 'metier'),
    ...fallbacks.filter((plan) => plan.kind === 'metier')
  ])

  const balanced = []
  const rounds = Math.max(formations.length, metiers.length)
  for (let index = 0; index < rounds && balanced.length < maxCount; index += 1) {
    if (formations[index] && balanced.length < maxCount) balanced.push(formations[index])
    if (metiers[index] && balanced.length < maxCount) balanced.push(metiers[index])
  }
  return balanced.length ? balanced : plans.slice(0, maxCount)
}

function buildAnalysisRecommendationPlans(intent, analysis, extraText = '') {
  const block = getAnalysisBlock(analysis) || {}
  const studies = Array.isArray(block.studyRecommendations) ? block.studyRecommendations : []
  const jobs = Array.isArray(block.jobRecommendations) ? block.jobRecommendations : []

  const formationPlans = studies.slice(0, 4).map((study) => {
    const title = pickStudyTitle(study)
    return {
      title,
      kind: 'formation',
      query: extractKeywords(`${title} ${study?.type || ''} ${extraText}`) || title,
      reason: study?.type || 'Piste cohérente avec tes réponses'
    }
  }).filter((plan) => plan.title)

  const jobPlans = jobs.slice(0, 4).map((job) => {
    const title = pickJobTitle(job)
    const skills = compactTags([job?.skills, job?.competences, job?.strengths])
    return {
      title,
      kind: 'metier',
      query: extractKeywords(`${title} ${skills.join(' ')} ${extraText}`) || title,
      reason: skills.length ? skills.slice(0, 3).join(', ') : 'Métier compatible avec ton profil'
    }
  }).filter((plan) => plan.title)

  if (intent === 'metiers') return uniquePlans(jobPlans).slice(0, 8)
  if (intent === 'both') return balancePlansForIntent([...formationPlans, ...jobPlans], intent, [], 8)
  return uniquePlans(formationPlans).slice(0, 8)
}

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function collectFormationAnchorTexts(candidates = []) {
  return candidates.flatMap((candidate) => {
    const raw = candidate?.raw || {}
    return [
      candidate?.title,
      raw.formation_name,
      raw.search_query,
      raw.nmc,
      raw.tc,
      Array.isArray(raw.nm) ? raw.nm : raw.nm,
      Array.isArray(raw.keywords) ? raw.keywords : raw.keywords,
      Array.isArray(raw.schoolTypes) ? raw.schoolTypes : raw.schoolTypes
    ]
  })
    .flat(Infinity)
    .map((value) => cleanDetailText(value, 120))
    .filter(Boolean)
}

function normalizeFormationAnchorTerm(value) {
  const tokens = normalizeDiversityText(value)
    .split(' ')
    .filter((token) => token.length >= 3)
    .filter((token) => !FORMATION_ANCHOR_STOPWORDS.has(token))

  return tokens.slice(0, 4).join(' ')
}

function extractFormationAnchorTerms(likedFormations = []) {
  const signalTexts = collectFormationAnchorTexts(likedFormations)
  const normalizedSignal = normalizeDiversityText(signalTexts.join(' '))
  if (!normalizedSignal) return []

  const directTerms = signalTexts.map(normalizeFormationAnchorTerm).filter(Boolean)
  const tokenTerms = normalizedSignal
    .split(' ')
    .filter((token) => token.length >= 3)
    .filter((token) => !FORMATION_ANCHOR_STOPWORDS.has(token))

  return uniqueSearchQueries([...directTerms, ...tokenTerms]).slice(0, 18)
}

function textMatchesFormationAnchors(value, anchorTerms = []) {
  const haystack = normalizeDiversityText(flattenTextParts(value))
  if (!haystack || !anchorTerms.length) return false

  return anchorTerms.some((anchorTerm) => {
    const normalizedTerm = normalizeDiversityText(anchorTerm)
    if (!normalizedTerm) return false
    if (normalizedTerm.includes(' ')) return haystack.includes(normalizedTerm)
    return new RegExp(`\\b${escapeRegExp(normalizedTerm)}\\b`).test(haystack)
  })
}

function filterFormationPlansByAnchorTerms(plans = [], anchorTerms = []) {
  if (!anchorTerms.length) return plans
  return plans.filter((plan) => textMatchesFormationAnchors([plan?.query, plan?.title, plan?.reason], anchorTerms))
}

function buildFormationAnchorPlans(likedFormations = [], count = AI_FORMATION_KEYWORD_COUNT) {
  const anchorTerms = extractFormationAnchorTerms(likedFormations)
  const directPlans = buildCatalogPlansFromCandidates(likedFormations)
  const anchorPlans = anchorTerms.map((term) => ({
    kind: 'formation',
    query: cleanDetailText(term, 80),
    title: `Formations ${cleanDetailText(term, 80)}`,
    reason: 'Recherche liée aux swipes gardés'
  }))
  const plans = uniquePlans([...directPlans, ...anchorPlans])
  return filterFormationPlansByAnchorTerms(plans, anchorTerms).slice(0, count)
}

function filterCandidatesByFormationAnchors(candidates = [], likedFormations = []) {
  const anchorTerms = extractFormationAnchorTerms(likedFormations)
  if (!anchorTerms.length) return candidates

  return candidates.filter((candidate) => {
    if (candidate?.type !== 'formation') return true
    const raw = candidate?.raw || {}
    return textMatchesFormationAnchors([
      candidate?.title,
      candidate?.subtitle,
      Array.isArray(raw.nm) ? raw.nm : raw.nm,
      raw.nmc,
      raw.formation_name,
      raw.etab_nom,
      raw.tc,
      raw.tf,
      raw.domaine,
      raw.secteur
    ], anchorTerms)
  })
}

function normalizePercentageMatchScore(value) {
  const score = Number(value)
  if (!Number.isFinite(score) || score <= 0) return null
  const percent = score <= 1 ? score * 100 : score
  return Math.max(1, Math.min(100, Math.round(percent)))
}

function flattenTextParts(value) {
  if (Array.isArray(value)) return value.flatMap(flattenTextParts)
  if (value === null || value === undefined) return []
  if (typeof value === 'object') return Object.values(value).flatMap(flattenTextParts)
  return [String(value)]
}

function buildGenericFormationPlans(targetLevel) {
  const queries = targetLevel >= 8
    ? ['médecine', 'master', 'ingénieur']
    : targetLevel >= 5
      ? ['master', 'ingénieur', 'école de commerce']
      : targetLevel >= 3
        ? ['licence', 'bachelor', 'but']
        : targetLevel >= 2
          ? ['bts', 'but', 'dut']
          : ['bts', 'licence', 'bachelor']
  return queries.map((query) => ({
    kind: 'formation',
    query,
    title: `Formations ${query}`,
    reason: 'Sélection large cohérente avec ton profil'
  }))
}

function buildFormationPreferencePlans(profile = {}) {
  return getSelectedFormationPreferenceOptions(profile).map((option) => ({
    kind: 'formation',
    query: FORMATION_PREFERENCE_SEARCH_QUERIES[option.value] || option.label,
    title: option.label,
    reason: `Format choisi : ${option.label}`
  }))
}

function buildCareerDomainPlans(profile = {}) {
  return getSelectedCareerDomainOptions(profile).map((option) => ({
    kind: 'formation',
    query: CAREER_DOMAIN_SEARCH_QUERIES[option.value] || option.label,
    title: option.label,
    reason: `Univers choisi : ${option.label}`
  }))
}

function buildStrongSubjectPlans(profile = {}) {
  const selectedSubjects = Array.isArray(profile.strong_subjects) ? profile.strong_subjects : []
  return STRONG_SUBJECT_OPTIONS
    .filter((option) => selectedSubjects.includes(option.value))
    .slice(0, 3)
    .map((option) => ({
      kind: 'formation',
      query: STRONG_SUBJECT_SEARCH_QUERIES[option.value] || option.label,
      title: `Formations ${option.label}`,
      reason: `Matière forte : ${option.label}`
    }))
}

function buildTargetedFormationQueries(query, targetLevel) {
  const cleanQuery = cleanDetailText(query, 80)
  if (!cleanQuery) return []
  const explicitFormationTerms = [
    'bts', 'but', 'dut', 'licence', 'bachelor', 'dn made', 'pass', 'las', 'ifsi', 'iut', 'cfa',
    'lycee', 'universite', 'ecole', 'cnam', 'greta', 'formation professionnelle', 'diplome',
    'ingenieur', 'master', 'mastere', 'mba', 'msc', 'doctorat'
  ]
  if (hasAnySearchTerm(cleanQuery, explicitFormationTerms)) return [cleanQuery]
  if (targetLevel >= 8) {
    if (hasAnySearchTerm(cleanQuery, ['doctorat', 'these', 'phd', 'medecine', 'pharmacie'])) return [cleanQuery]
    return uniqueSearchQueries([cleanQuery, `doctorat ${cleanQuery}`, `médecine ${cleanQuery}`, `pharmacie ${cleanQuery}`])
  }
  if (targetLevel >= 5) {
    if (hasAnySearchTerm(cleanQuery, ['master', 'mastere', 'mba', 'msc', 'ingenieur', 'ingenierie'])) return [cleanQuery]
    return uniqueSearchQueries([cleanQuery, `master ${cleanQuery}`, `mastère ${cleanQuery}`, `ingénieur ${cleanQuery}`, `mba ${cleanQuery}`])
  }
  if (targetLevel >= 3) {
    if (hasAnySearchTerm(cleanQuery, ['licence', 'bachelor', 'but'])) return [cleanQuery]
    return uniqueSearchQueries([cleanQuery, `licence ${cleanQuery}`, `bachelor ${cleanQuery}`, `but ${cleanQuery}`])
  }
  return [cleanQuery]
}

function normalizeFormation(item, index) {
  const nm = Array.isArray(item?.nm) ? item.nm.find(Boolean) : ''
  const formationTitle = nm || item?.formation_name || item?.nmc || 'Formation'
  const school = item?.etab_nom || item?.school_name || ''
  const place = [item?.commune || item?.city, item?.departement || item?.region]
    .filter(Boolean)
    .join(' - ')
  const subtitle = [school ? `École : ${school}` : '', place]
    .filter(Boolean)
    .join(' - ')
  return {
    id: `formation-${item?.id || index}`,
    rawId: item?.id || null,
    type: 'formation',
    title: formationTitle,
    subtitle: subtitle || 'Établissement à préciser',
    source: 'Formation proposée',
    sourceTable: 'formation_france',
    logoKind: 'formation',
    matchScore: normalizePercentageMatchScore(item?.match_score),
    raw: item
  }
}

async function loadFormationSuggestions(page, signal) {
  const { data } = await orientationAPI.searchFormations({
    matching: 'orientation', page, page_size: 30
  }, { signal: AbortSignal.any([signal, AbortSignal.timeout(FORMATION_MATCHING_TIMEOUT_MS)]) })
  if (!Array.isArray(data?.items) || data.items.some((item) =>
    item?.id == null || !Number.isFinite(item.match_score) || item.match_score <= 0 || item.match_score > 100
  )) throw new Error('Invalid ranked formation response')
  return {
    candidates: data.items.map((item, index) => ({
      ...normalizeFormation(item, index), title: getNationalFormationTitle(item), matchReason: item.match_reason
    })),
    nextPage: data.has_more ? page + 1 : null,
    notice: data.notice || ''
  }
}

function normalizeAnalysisFormationCandidate(item, index) {
  const title = cleanDetailText(pickStudyTitle(item), 120)
  if (!title) return null

  const summary = cleanDetailText(item?.type || item?.description || item?.summary || 'Piste cohérente avec ton profil', 220)
  const keywords = compactTags([item?.keywords, extractKeywords(`${title} ${summary}`), title]).slice(0, 6)
  const subtitle = cleanDetailText([
    summary,
    keywords.length ? keywords.slice(0, 3).join(' · ') : ''
  ].filter(Boolean).join(' - '), 190)

  return {
    id: `analysis-formation-${aiJobSlug(title, index)}-${index}`,
    rawId: null,
    type: 'formation',
    title,
    subtitle: subtitle || 'Piste de formation à tester',
    source: 'Bilan Zélia',
    sourceTable: 'analysis_formations',
    logoKind: 'formation',
    matchReason: cleanDetailText(item?.signalLabel, 160),
    raw: {
      formation_name: title,
      nm: [title],
      summary,
      why: summary,
      keywords,
      schoolTypes: [],
      constraints: [],
      diploma_level: title
    }
  }
}

function getAnalysisFormationCandidates(analysis, limit = AI_FORMATION_DECK_SIZE) {
  const block = getAnalysisBlock(analysis) || {}
  const items = Array.isArray(block.studyRecommendations) ? block.studyRecommendations : []
  const seen = new Set()
  return items
    .map(normalizeAnalysisFormationCandidate)
    .filter(Boolean)
    .filter((candidate) => {
      const key = getCandidateFormationDecisionKey(candidate) || normalizeDiversityText(candidate.title)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, limit)
}

function normalizeAnalysisJobCandidate(item, index) {
  const title = cleanDetailText(pickJobTitle(item), 90)
  if (!title) return null

  const skills = compactTags([item?.skills, item?.competences, item?.strengths]).slice(0, 5)
  const summary = cleanDetailText(item?.summary || item?.description || item?.why || (skills.length ? skills.join(' · ') : 'Métier cohérent avec ton profil'), 220)
  const constraints = compactTags([item?.constraints, item?.contraintes, item?.watchOut]).slice(0, 4)
  const training = cleanDetailText(item?.training || item?.studies || item?.formation || item?.access || '', 160)
  return {
    id: `analysis-metier-${aiJobSlug(title, index)}-${index}`,
    rawId: null,
    type: 'metier',
    title,
    subtitle: item?.signalLabel && training ? `Piste d’études : ${training}` : summary || 'Métier proposé selon ton profil',
    source: 'Bilan Zélia',
    sourceTable: 'analysis_metiers',
    logoKind: 'metier',
    matchReason: cleanDetailText(item?.signalLabel, 160),
    raw: {
      title,
      summary,
      why: summary,
      skills,
      constraints,
      training
    }
  }
}

function getAnalysisJobCandidates(analysis, limit = AI_JOB_DECK_SIZE) {
  const block = getAnalysisBlock(analysis) || {}
  const items = Array.isArray(block.jobRecommendations) ? block.jobRecommendations : []
  const seen = new Set()
  return items
    .map(normalizeAnalysisJobCandidate)
    .filter(Boolean)
    .filter((candidate) => {
      const key = getCandidateJobDecisionKey(candidate)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, limit)
}

function aiJobSlug(value, index) {
  const slug = normalizeDiversityText(value).replace(/\s+/g, '-')
  return slug || `metier-${index}`
}

function normalizePartnerFormation(item, index) {
  const formationTitle = item?.formation_name || item?.title || 'Formation partenaire'
  const title = item?.school_name || item?.city || formationTitle
  const subtitle = [formationTitle, item?.city, item?.diploma_level]
    .filter(Boolean)
    .join(' - ')
  return {
    id: `partner-${item?.id || index}`,
    rawId: item?.id || null,
    type: 'formation',
    title,
    subtitle: subtitle || formationTitle,
    source: 'Formation partenaire',
    sourceTable: 'ecoles_partenaires',
    logoKind: 'partner',
    matchScore: normalizePercentageMatchScore(item?.match_score),
    partner: true,
    raw: item
  }
}

function cleanDetailText(value, maxLength = 360) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trim()}...` : text
}

function normalizeExternalHref(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''
  if (/^https?:\/\//i.test(raw) || /^mailto:/i.test(raw)) return raw
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return `mailto:${raw}`
  if (/^www\./i.test(raw)) return `https://${raw}`
  return raw.startsWith('/') ? raw : ''
}

function compactTags(values) {
  const seen = new Set()
  return values
    .flatMap((value) => Array.isArray(value) ? value : [value])
    .map((value) => cleanDetailText(value, 70))
    .filter(Boolean)
    .filter((value) => {
      const key = value.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 7)
}

function buildFormationDescription(candidate, raw) {
  const formationTitle = (Array.isArray(raw?.nm) ? raw.nm.find(Boolean) : '') || raw?.nmc || candidate.subtitle || candidate.title
  const school = raw?.etab_nom || candidate.title
  const place = [raw?.commune, raw?.departement].filter(Boolean).join(' - ')
  const cursus = raw?.tc ? ` Cursus : ${raw.tc}.` : ''
  const access = Array.isArray(raw?.tf) && raw.tf.length ? ` Modalités : ${raw.tf.slice(0, 2).join(', ')}.` : ''
  return cleanDetailText(`${formationTitle}${school ? `, proposé par ${school}` : ''}${place ? ` (${place})` : ''}.${cursus}${access}`, 360)
}

function buildCandidateDetail(candidate) {
  const raw = candidate?.raw || {}

  if (candidate?.type === 'metier') {
    if (candidate?.sourceTable === 'gemini_metiers' || candidate?.sourceTable === 'analysis_metiers') {
      return {
        typeLabel: 'Métier',
        title: candidate.title,
        subtitle: cleanDetailText(candidate.subtitle, 190),
        description: cleanDetailText(raw.why || raw.summary || candidate.subtitle, 420),
        tags: compactTags([raw.skills, candidate.matchReason ? '' : raw.training, raw.constraints]).slice(0, 7),
        link: '',
        linkLabel: ''
      }
    }

    const link = normalizeExternalHref(raw.contact_urlpostulation || raw.origineoffre_urlorigine)
    return {
      typeLabel: 'Métier',
      title: candidate.title,
      subtitle: cleanDetailText([raw.entreprise_nom, raw.lieutravail_libelle].filter(Boolean).join(' - ') || candidate.subtitle, 140),
      description: cleanDetailText(raw.description || raw.contextetravail_horaires || candidate.subtitle, 420),
      tags: compactTags([
        raw.typecontrat,
        raw.experiencelibelle,
        raw.dureetravaillibelle,
        raw.qualificationlibelle,
        raw.secteuractivitelibelle,
        raw.salaire_commentaire
      ]),
      link,
      linkLabel: raw.contact_urlpostulation ? 'Postuler' : 'Voir l’offre'
    }
  }

  if (candidate?.sourceTable === 'gemini_formations' || candidate?.sourceTable === 'analysis_formations') {
    return {
      typeLabel: 'Formation',
      title: candidate.title,
      subtitle: cleanDetailText(candidate.subtitle, 140),
      description: cleanDetailText(raw.why || raw.summary || candidate.subtitle, 420),
      tags: compactTags([raw.diploma_level, raw.keywords, raw.schoolTypes, raw.constraints]).slice(0, 7),
      link: '',
      linkLabel: ''
    }
  }

  if (candidate?.partner) {
    const link = normalizeExternalHref(raw.link || raw.contact_email)
    return {
      typeLabel: 'Formation partenaire',
      title: raw.formation_name || candidate.subtitle || candidate.title,
      subtitle: cleanDetailText([raw.school_name || candidate.title, raw.city].filter(Boolean).join(' - '), 140),
      description: cleanDetailText(raw.description || candidate.subtitle, 420),
      tags: compactTags([raw.diploma_level, raw.domain, raw.city]),
      link,
      linkLabel: raw.contact_email && link.startsWith('mailto:') ? 'Contacter l’école' : 'Voir la formation'
    }
  }

  const link = normalizeExternalHref(raw.fiche || raw.etab_url || raw.email)
  return {
    typeLabel: 'Formation',
    title: (Array.isArray(raw.nm) ? raw.nm.find(Boolean) : '') || raw.nmc || candidate.subtitle || candidate.title,
    subtitle: cleanDetailText([raw.etab_nom || candidate.title, raw.commune].filter(Boolean).join(' - '), 140),
    description: buildFormationDescription(candidate, raw),
    tags: compactTags([raw.tc, raw.tf, raw.region, raw.departement, raw.annee]),
    link,
    linkLabel: raw.email && link.startsWith('mailto:') ? 'Contacter' : raw.fiche ? 'Voir la fiche' : 'Voir l’établissement'
  }
}

function pickCandidateRawSummary(candidate) {
  const raw = candidate?.raw || {}
  if (candidate?.type === 'metier') {
    if (candidate?.sourceTable === 'gemini_metiers' || candidate?.sourceTable === 'analysis_metiers') {
      return {
        title: raw.title || candidate.title || '',
        summary: raw.summary || '',
        why: raw.why || '',
        skills: Array.isArray(raw.skills) ? raw.skills : [],
        constraints: Array.isArray(raw.constraints) ? raw.constraints : [],
        training: raw.training || ''
      }
    }

    return {
      id: raw.id || candidate.rawId || null,
      intitule: raw.intitule || candidate.title || '',
      romecode: raw.romecode || '',
      lieu: raw.lieutravail_libelle || '',
      secteur: raw.secteuractivitelibelle || ''
    }
  }

  if (candidate?.partner) {
    return {
      id: raw.id || candidate.rawId || null,
      school_name: raw.school_name || '',
      formation_name: raw.formation_name || '',
      diploma_level: raw.diploma_level || '',
      highlight_in_results: raw.highlight_in_results,
      city: raw.city || '',
      department: raw.department || ''
    }
  }

  if (candidate?.sourceTable === 'gemini_formations' || candidate?.sourceTable === 'analysis_formations') {
    return {
      formation_name: raw.formation_name || candidate.title || '',
      nm: Array.isArray(raw.nm) ? raw.nm : (raw.nm ? [raw.nm] : []),
      summary: raw.summary || '',
      why: raw.why || '',
      keywords: Array.isArray(raw.keywords) ? raw.keywords : [],
      schoolTypes: Array.isArray(raw.schoolTypes) ? raw.schoolTypes : [],
      diploma_level: raw.diploma_level || ''
    }
  }

  return {
    id: raw.id || candidate?.rawId || null,
    nm: Array.isArray(raw.nm) ? raw.nm : (raw.nm ? [raw.nm] : []),
    nmc: raw.nmc || '',
    etab_nom: raw.etab_nom || '',
    commune: raw.commune || '',
    departement: raw.departement || '',
    region: raw.region || '',
    etab_url: raw.etab_url || raw.fiche || '',
    email: raw.email || ''
  }
}

function serializeFinalCandidate(candidate, requestMoreInformation = candidate?.type === 'formation') {
  const display = getCandidateDisplay(candidate)
  const details = buildCandidateDetail(candidate)
  return {
    id: candidate.id,
    rawId: candidate.rawId || null,
    type: candidate.type,
    title: display.title,
    subtitle: display.subtitle,
    source: candidate.source,
    sourceTable: candidate.sourceTable,
    partner: Boolean(candidate.partner),
    requestMoreInformation: candidate.type === 'formation' && requestMoreInformation,
    sharingVersion: candidate.type === 'formation' && requestMoreInformation ? SCHOOL_SHARING_VERSION : null,
    matchScore: candidate.matchScore || null,
    matchReason: candidate.matchReason || candidate.raw?.match_reason || '',
    detail: {
      typeLabel: details.typeLabel,
      title: details.title,
      subtitle: details.subtitle,
      description: details.description,
      tags: details.tags,
      link: details.link,
      linkLabel: details.linkLabel
    },
    raw: pickCandidateRawSummary(candidate)
  }
}

function getCandidateDisplay(candidate) {
  if (candidate?.type !== 'formation') {
    return {
      title: candidate?.title || '',
      subtitle: candidate?.subtitle || ''
    }
  }

  if (candidate?.sourceTable === 'gemini_formations' || candidate?.sourceTable === 'analysis_formations') {
    return {
      title: candidate?.title || '',
      subtitle: candidate?.subtitle || ''
    }
  }

  const raw = candidate.raw || {}
  const rawName = Array.isArray(raw.nm) ? raw.nm.find(Boolean) : ''
  const school = raw.school_name || raw.etab_nom || candidate.title || ''
  const formation = rawName || raw.formation_name || raw.nmc || candidate.subtitle || candidate.title || ''
  const location = [raw.city || raw.commune, raw.diploma_level || raw.departement || raw.region]
    .filter(Boolean)
    .join(' - ')

  return {
    title: cleanDetailText(school, 140),
    subtitle: cleanDetailText([formation, location].filter(Boolean).join(' - '), 180)
  }
}

function candidateKey(candidate) {
  if (candidate?.partner) {
    return `partner-${candidate.raw?.school_name || candidate.title}-${candidate.raw?.formation_name || candidate.subtitle}`.toLowerCase()
  }
  return `${candidate.sourceTable || candidate.type}-${candidate.rawId || candidate.title}-${candidate.subtitle}`.toLowerCase()
}

function normalizeDiversityText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function getCandidateFormationTitle(candidate) {
  const raw = candidate?.raw || {}
  const name = Array.isArray(raw.nm) ? raw.nm.find(Boolean) : ''
  return name || raw.formation_name || raw.nmc || candidate?.title || ''
}

function getCandidateSchoolTitle(candidate) {
  const raw = candidate?.raw || {}
  return raw.school_name || raw.etab_nom || ''
}

function getCandidateRawDecisionKey(candidate) {
  if (!candidate?.rawId) return ''
  return `${candidate.sourceTable || candidate.type}:${candidate.rawId}`
}

function getCandidateFormationDecisionKey(candidate) {
  if (candidate?.type !== 'formation') return ''
  return normalizeDiversityText(getCandidateFormationTitle(candidate))
}

function getCandidateFormationSchoolDecisionKey(candidate) {
  if (candidate?.type !== 'formation') return ''
  const formation = getCandidateFormationDecisionKey(candidate)
  const school = normalizeDiversityText(getCandidateSchoolTitle(candidate))
  return formation && school ? `${formation}|${school}` : ''
}

function getCandidateJobDecisionKey(candidate) {
  if (candidate?.type !== 'metier') return ''
  return normalizeDiversityText(candidate.title || candidate.raw?.intitule || '')
}

function buildDecisionKeySet(candidates = []) {
  const keys = {
    raw: new Set(),
    formation: new Set(),
    formationSchool: new Set(),
    job: new Set()
  }

  candidates.forEach((candidate) => {
    const rawKey = getCandidateRawDecisionKey(candidate)
    const formationKey = getCandidateFormationDecisionKey(candidate)
    const formationSchoolKey = getCandidateFormationSchoolDecisionKey(candidate)
    const jobKey = getCandidateJobDecisionKey(candidate)
    if (rawKey) keys.raw.add(rawKey)
    if (formationKey) keys.formation.add(formationKey)
    if (formationSchoolKey) keys.formationSchool.add(formationSchoolKey)
    if (jobKey) keys.job.add(jobKey)
  })

  return keys
}

function filterRejectedCandidates(candidates = [], rejected = [], protectedCandidates = []) {
  if (!rejected.length) return candidates
  const rejectedKeys = buildDecisionKeySet(rejected)
  const protectedKeys = buildDecisionKeySet(protectedCandidates)

  return candidates.filter((candidate) => {
    const rawKey = getCandidateRawDecisionKey(candidate)
    if (rawKey && rejectedKeys.raw.has(rawKey) && !protectedKeys.raw.has(rawKey)) return false

    if (candidate.type === 'formation') {
      const formationSchoolKey = getCandidateFormationSchoolDecisionKey(candidate)
      if (formationSchoolKey && rejectedKeys.formationSchool.has(formationSchoolKey) && !protectedKeys.formationSchool.has(formationSchoolKey)) return false

      const formationKey = getCandidateFormationDecisionKey(candidate)
      if (formationKey && rejectedKeys.formation.has(formationKey) && !protectedKeys.raw.has(rawKey) && !protectedKeys.formationSchool.has(formationSchoolKey)) return false
    }

    if (candidate.type === 'metier') {
      const jobKey = getCandidateJobDecisionKey(candidate)
      if (jobKey && rejectedKeys.job.has(jobKey) && !protectedKeys.raw.has(rawKey)) return false
    }

    return true
  })
}

function composeFinalCandidates(dbCandidates = [], partnerCandidates = [], intent = 'formations') {
  const mainCandidates = diversifyCandidates(
    dbCandidates.filter(isConcreteFinalCandidate),
    { maxPerFormation: 1, maxPerSchool: 2, maxPerJobTitle: 2 }
  )
  const bonusPartners = diversifyCandidates(
    partnerCandidates.filter((candidate) => candidate?.sourceTable === 'ecoles_partenaires'),
    { maxPerFormation: 2, maxPerSchool: 2, maxPerJobTitle: 2 }
  ).slice(0, MAX_PARTNER_FINAL_RESULTS)

  const baseList = intent === 'both'
    ? balanceCandidatesForIntent(mainCandidates, mainCandidates, intent, Math.ceil(MAX_FINAL_RESULTS / 2), MAX_FINAL_RESULTS)
    : mainCandidates.slice(0, MAX_FINAL_RESULTS)

  if (!bonusPartners.length) return baseList

  const visibleHead = baseList.slice(0, Math.min(5, baseList.length))
  const tail = baseList.slice(visibleHead.length)
  return mergeUniqueCandidates(visibleHead, bonusPartners, tail)
}

function diversifyCandidates(candidates = [], { maxPerFormation = 1, maxPerSchool = 2, maxPerJobTitle = 2 } = {}) {
  const formationCounts = new Map()
  const schoolCounts = new Map()
  const jobCounts = new Map()
  const diversified = []

  for (const candidate of candidates) {
    if (!candidate) continue

    if (candidate.type === 'formation') {
      const formationKey = normalizeDiversityText(getCandidateFormationTitle(candidate))
      const schoolKey = normalizeDiversityText(getCandidateSchoolTitle(candidate))
      const currentFormationCount = formationKey ? formationCounts.get(formationKey) || 0 : 0
      const currentSchoolCount = schoolKey ? schoolCounts.get(schoolKey) || 0 : 0

      if (formationKey && currentFormationCount >= maxPerFormation) continue
      if (schoolKey && currentSchoolCount >= maxPerSchool) continue

      if (formationKey) formationCounts.set(formationKey, currentFormationCount + 1)
      if (schoolKey) schoolCounts.set(schoolKey, currentSchoolCount + 1)
      diversified.push(candidate)
      continue
    }

    if (candidate.type === 'metier') {
      const jobKey = normalizeDiversityText(candidate.title || candidate.raw?.intitule || '')
      const currentJobCount = jobKey ? jobCounts.get(jobKey) || 0 : 0
      if (jobKey && currentJobCount >= maxPerJobTitle) continue
      if (jobKey) jobCounts.set(jobKey, currentJobCount + 1)
      diversified.push(candidate)
      continue
    }

    diversified.push(candidate)
  }

  return diversified
}

function isDatabaseCandidate(candidate) {
  return candidate?.sourceTable === 'formation_france'
}

function isConcreteFinalCandidate(candidate) {
  return isDatabaseCandidate(candidate) || candidate?.sourceTable === 'ecoles_partenaires' || candidate?.sourceTable === 'gemini_metiers' || candidate?.sourceTable === 'analysis_metiers'
}

function getFormationSearchDepartment(department = {}) {
  const code = getDepartmentCode(department)
  if (code) return code
  const name = String(department.name || department.department_name || '').trim()
  if (name && !/^\d/.test(name)) return name
  const city = String(department.city || department.ville || department.commune || '').trim()
  if (city) return city
  return String(department.code || '').trim()
}

function buildCatalogPlanFromCandidate(candidate, index = 0) {
  if (!candidate) return null
  const kind = candidate.type === 'metier' ? 'metier' : 'formation'
  const raw = candidate.raw || {}
  const rawName = Array.isArray(raw.nm) ? raw.nm.find(Boolean) : ''
  const formationQuery = [
    Array.isArray(raw.keywords) ? raw.keywords.join(' ') : '',
    raw.search_query,
    rawName,
    raw.formation_name,
    raw.nmc,
    raw.tc,
    candidate.title
  ]
    .map((value) => cleanDetailText(value, 90))
    .find((value) => value.length >= 3)
  const jobQuery = [raw.intitule, candidate.title, raw.romecode, raw.secteuractivitelibelle]
    .map((value) => cleanDetailText(value, 90))
    .find((value) => value.length >= 3)
  const fallbackQuery = cleanDetailText(`${candidate.title || ''} ${candidate.subtitle || ''}`, 90)
  const query = kind === 'metier'
    ? (jobQuery || fallbackQuery)
    : (formationQuery || fallbackQuery)

  if (!query || query.length < 3) return null

  return {
    kind,
    query,
    title: candidate.title || query,
    reason: `Résultat lié au swipe ${index + 1}`
  }
}

function buildCatalogPlansFromCandidates(candidates = []) {
  return uniquePlans(candidates.map(buildCatalogPlanFromCandidate).filter(Boolean))
}

function mergeUniqueCandidates(...groups) {
  const seen = new Set()
  const merged = []
  for (const group of groups) {
    for (const candidate of group || []) {
      const key = candidateKey(candidate)
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(candidate)
    }
  }
  return merged
}

function balanceCandidatesForIntent(primaryCandidates, fallbackCandidates, intent, perKind = PRESELECTED_CANDIDATES_PER_KIND, maxCount = perKind) {
  const primary = diversifyCandidates(mergeUniqueCandidates(primaryCandidates))
  const fallback = diversifyCandidates(mergeUniqueCandidates(fallbackCandidates))

  if (intent === 'both') {
    const formations = diversifyCandidates(mergeUniqueCandidates(
      primary.filter((candidate) => candidate.type === 'formation'),
      fallback.filter((candidate) => candidate.type === 'formation')
    )).slice(0, perKind)
    const metiers = diversifyCandidates(mergeUniqueCandidates(
      primary.filter((candidate) => candidate.type === 'metier'),
      fallback.filter((candidate) => candidate.type === 'metier')
    )).slice(0, perKind)
    const balanced = []
    for (let index = 0; index < perKind && balanced.length < maxCount; index += 1) {
      if (formations[index]) balanced.push(formations[index])
      if (metiers[index] && balanced.length < maxCount) balanced.push(metiers[index])
    }
    return balanced.length ? balanced : primary.slice(0, maxCount)
  }

  const expectedType = intent === 'metiers' ? 'metier' : 'formation'
  const typed = diversifyCandidates(mergeUniqueCandidates(
    primary.filter((candidate) => candidate.type === expectedType),
    fallback.filter((candidate) => candidate.type === expectedType)
  ))
  return (typed.length ? typed : primary).slice(0, maxCount)
}

function ResultsScrollHint({ active }) {
  const hasScrolled = useRef(false)
  const [showHint, setShowHint] = useState(false)

  useEffect(() => {
    if (!active || hasScrolled.current) return
    if (window.scrollY > 48) {
      hasScrolled.current = true
      return
    }
    setShowHint(true)
    const dismiss = () => {
      if (window.scrollY <= 48) return
      hasScrolled.current = true
      setShowHint(false)
      window.removeEventListener('scroll', dismiss)
    }
    window.addEventListener('scroll', dismiss, { passive: true })
    return () => window.removeEventListener('scroll', dismiss)
  }, [active])

  if (!active || !showHint) return null
  return <div className="results-scroll-hint">
    <span>Fais défiler pour voir les formations <PiCaretDoubleDown aria-hidden="true" /></span>
  </div>
}

function phaseIndex(phase) {
  return [
    'intro',
    'questions',
    'info',
    'analysis',
    'results'
  ].indexOf(phase)
}

export default function OrientationFlow() {
  const navigate = useNavigate()
  const location = useLocation()
  const dragStartRef = useRef(null)
  const lastAnswerAt = useRef(-Infinity)
  const completedMicroStep = useRef(null)
  const focusStepRef = useRef(false)
  const stageHeadingRef = useRef(null)
  const advisorHeadingRef = useRef(null)
  const resultsReturnScroll = useRef(null)
  const continueResultsRef = useRef(null)
  const newFormationsHeadingRef = useRef(null)
  const selectionInFlight = useRef(false)
  const pendingLikes = useRef(null)
  const savedVotes = useRef({ ids: new Set(), dismissed: new Map() })
  const analysisInFlight = useRef(false)
  const analysisMounted = useRef(true)
  const submittedAnalysis = useRef(null)
  const orientationStepTrackingRef = useRef('')
  const formationsViewedRef = useRef(false)
  const catalogInventory = useRef({ candidates: [], nextPage: 1 })
  const partnerInventory = useRef([])
  const seenFormationKeys = useRef(new Set())
  const refreshController = useRef(null)
  const [initialProfileIdentity] = useState(() => normalizeProfileIdentity(getStoredJson(PROFILE_IDENTITY_KEY, DEFAULT_PROFILE_IDENTITY)))
  const [phase, setPhase] = useState(() => (Object.keys(getStoredAnswersProgress()).length > 0 ? 'questions' : 'intro'))
  const [confirmedSelectionKey, setConfirmedSelectionKey] = useState(null)
  const [savingSelection, setSavingSelection] = useState(false)
  const [selectionSaveError, setSelectionSaveError] = useState('')
  const [syncingLikes, setSyncingLikes] = useState(false)
  const [likeFailure, setLikeFailure] = useState(null)
  const [questions, setQuestions] = useState([])
  const [questionIndex, setQuestionIndex] = useState(0)
  const [questionDirection, setQuestionDirection] = useState('forward')
  const [milestone, setMilestone] = useState(null)
  const mascotPreloadRef = useRef(null)
  const [answers, setAnswers] = useState(() => getStoredAnswersProgress())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [dragX, setDragX] = useState(0)
  const [avatarUrl, setAvatarUrl] = useState('')
  const [persona, setPersona] = useState(null)
  const [userDepartment, setUserDepartment] = useState(() => getStoredDepartment())
  const [analysisData, setAnalysisData] = useState(null)
  const [intent, setIntent] = useState('')
  const [proposalCandidates, setProposalCandidates] = useState([])
  const [proposalIndex, setProposalIndex] = useState(0)
  const [likedProposals, setLikedProposals] = useState([])
  const [proposalHistory, setProposalHistory] = useState([])
  const [infoIndex, setInfoIndex] = useState(0)
  const [microProfile, setMicroProfile] = useState(() => sanitizeMicroProfileForIntent(getStoredJson('orientation_micro_profile', {}), ''))
  const [finalCandidates, setFinalCandidates] = useState([])
  const [checkedIds, setCheckedIds] = useState([])
  const [requestInfoIds, setRequestInfoIds] = useState([])
  const [busyMessage, setBusyMessage] = useState('')
  const [partnerFormations, setPartnerFormations] = useState([])
  const [partnerFormationsLoading, setPartnerFormationsLoading] = useState(false)
  const [partnerFormationsResolved, setPartnerFormationsResolved] = useState(false)
  const [partnerFormationsError, setPartnerFormationsError] = useState('')
  const [partnerRetryCount, setPartnerRetryCount] = useState(0)
  const [dbFormations, setDbFormations] = useState([])
  const [dbFormationsLoading, setDbFormationsLoading] = useState(false)
  const [dbFormationsResolved, setDbFormationsResolved] = useState(false)
  const [dbFormationsError, setDbFormationsError] = useState('')
  const [dbFormationsNotice, setDbFormationsNotice] = useState('')
  const [nationalRetryCount, setNationalRetryCount] = useState(0)
  const [earlierFormations, setEarlierFormations] = useState([])
  const [refreshingFormations, setRefreshingFormations] = useState(false)
  const [formationRefreshStatus, setFormationRefreshStatus] = useState(null)
  const [recommendationsSaveError, setRecommendationsSaveError] = useState('')
  const [recommendationsRetryCount, setRecommendationsRetryCount] = useState(0)
  const [testShareStatus, setTestShareStatus] = useState('')
  const savedRecommendationsPayload = useRef(null)
  const recommendationsSaveQueue = useRef(Promise.resolve())
  const [likedFormationIds, setLikedFormationIds] = useState(() => new Set())
  const [dismissedFormations, setDismissedFormations] = useState(() => new Map())
  const [openedOfferIds, setOpenedOfferIds] = useState(() => new Set())
  const [profileIdentity, setProfileIdentity] = useState(initialProfileIdentity)

  const currentQuestion = questions[questionIndex]
  const choices = useMemo(() => getAnswerChoices(currentQuestion), [currentQuestion])
  const lastRatedIndex = choices.findLastIndex((choice) => choice.level !== null)
  const analysisBlock = useMemo(() => getAnalysisBlock(analysisData), [analysisData])
  const activeMicroSteps = useMemo(() => getMicroStepsForIntent(intent), [intent])
  const jobRecommendations = useMemo(() => getAnalysisJobCandidates(analysisData, 6), [analysisData])
  const formationRecommendations = useMemo(() => getAnalysisFormationCandidates(analysisData, 6), [analysisData])
  const suggestions = useMemo(() => mixFormationResults(dbFormations, partnerFormations), [dbFormations, partnerFormations])
  const currentFormations = useMemo(() => suggestions.flatMap(({ formation, offers }) =>
    offers ? offers.map(normalizePartnerFormation) : [formation]), [suggestions])
  const retainedFormations = useMemo(() => {
    const currentIds = new Set(currentFormations.map(({ id }) => id))
    return earlierFormations.filter(({ id }) => !currentIds.has(id))
  }, [currentFormations, earlierFormations])
  const formationCandidates = useMemo(() => [...retainedFormations, ...currentFormations], [retainedFormations, currentFormations])
  const displayedFormations = useMemo(() => [
    ...retainedFormations.map((formation) => ({ formation, primaryPartnerOffer: false })),
    ...suggestions.flatMap(({ formation, offers }) => offers
      ? offers.flatMap((offer, index) => index === 0 || openedOfferIds.has(offer.id)
        ? [{ formation: normalizePartnerFormation(offer), primaryPartnerOffer: index === 0 }]
        : [])
      : [{ formation }])
  ].filter(({ formation }) => !dismissedFormations.has(formation.id)), [retainedFormations, suggestions, openedOfferIds, dismissedFormations])
  const selectedFormations = formationCandidates.filter((candidate) => likedFormationIds.has(candidate.id))
  const selectionConfirmed = confirmedSelectionKey === selectionKey(likedFormationIds)
  const selectionBusy = savingSelection || syncingLikes
  const advisorRequested = new URLSearchParams(location.search).get('etape') === 'conseiller'
  const advisorOpen = phase === 'results' && selectionConfirmed && advisorRequested
  const reviewHidden = advisorOpen
  // Settle both sources before showing the list, so partner cards won't
  // move the vote buttons under the user's pointer.
  const formationResultsReady = dbFormationsResolved && partnerFormationsResolved
  const formationsBusy = !formationResultsReady || dbFormationsLoading || partnerFormationsLoading

  useLayoutEffect(() => {
    if (advisorOpen) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      advisorHeadingRef.current?.focus({ preventScroll: true })
      return
    }
    if (reviewHidden || resultsReturnScroll.current === null) return
    window.scrollTo({ top: resultsReturnScroll.current, behavior: 'instant' })
    resultsReturnScroll.current = null
    continueResultsRef.current?.focus({ preventScroll: true })
  }, [advisorOpen, reviewHidden])

  useEffect(() => {
    if (!advisorRequested || advisorOpen || loading || phase === 'analysis') return
    const params = new URLSearchParams(location.search)
    params.delete('etape')
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace: true })
  }, [advisorRequested, advisorOpen, loading, phase, location.pathname, location.search, location.hash, navigate])

  useEffect(() => {
    if (phase !== 'results' || !analysisData) return
    let mounted = true
    setPartnerFormationsLoading(true)
    setPartnerFormationsError('')
    ;(async () => {
      try {
        const matchedRes = await ecolesAPI.matched({ timeout: FORMATION_MATCHING_TIMEOUT_MS })
        if (!Array.isArray(matchedRes?.data?.matched)) {
          throw new Error('Invalid partner matching response')
        }
        if (!mounted) return
        partnerInventory.current = matchedRes.data.matched
        setPartnerFormations(matchedRes.data.matched.filter((offer) => !formationSuggestionKeys(normalizePartnerFormation(offer))
          .some((key) => seenFormationKeys.current.has(key))))
        setFormationRefreshStatus(null)
      } catch (fetchError) {
        console.error('Partner formations fetch failed', fetchError)
        if (mounted) {
          setPartnerFormationsError('Impossible de charger les formations partenaires pour le moment.')
        }
      } finally {
        if (mounted) {
          setPartnerFormationsLoading(false)
          setPartnerFormationsResolved(true)
        }
      }
    })()
    return () => { mounted = false }
  }, [phase, analysisData, partnerRetryCount])

  useEffect(() => {
    const mascot = new Image()
    mascot.decoding = 'async'
    mascot.src = ZELIA_MASCOT_SRC
    mascotPreloadRef.current = mascot
  }, [])

  useEffect(() => () => refreshController.current?.abort(), [phase])

  useEffect(() => {
    if (!formationRefreshStatus?.newBatch) return
    newFormationsHeadingRef.current?.focus()
  }, [formationRefreshStatus])

  useEffect(() => {
    if (!focusStepRef.current) return
    focusStepRef.current = false
    if (phase === 'info') window.scrollTo({ top: 0, behavior: 'instant' })
    stageHeadingRef.current?.focus({ preventScroll: true })
  }, [phase, questionIndex, infoIndex, error])

  const hydrateProfileIdentity = useCallback((profile) => {
    const incomingIdentity = normalizeProfileIdentity(profile)
    if (!incomingIdentity.firstName && !incomingIdentity.lastName) return

    setProfileIdentity((current) => {
      const nextIdentity = mergeProfileIdentity(current, incomingIdentity)
      localStorage.setItem(PROFILE_IDENTITY_KEY, JSON.stringify(nextIdentity))
      return nextIdentity
    })
  }, [])

  const progress = useMemo(() => {
    if (loading || phase === 'intro' || !questions.length) return 0
    if (phase !== 'questions') return 100
    return Math.round((questionIndex / questions.length) * 100)
  }, [loading, phase, questionIndex, questions.length])

  const stepLabel = useMemo(() => {
    if (phase === 'intro') return 'Bienvenue'
    if (phase === 'questions') return `Question ${Math.min(questionIndex + 1, questions.length)} / ${questions.length}`
    if (phase === 'info') return `Préférences ${infoIndex + 1} / ${Math.max(activeMicroSteps.length, 1)}`
    if (advisorOpen) return 'Rendez-vous avec Zélia'
    return 'Ton bilan Zélia'
  }, [phase, questionIndex, questions.length, infoIndex, activeMicroSteps.length, advisorOpen])

  useEffect(() => {
    if (loading || error || !phase) return
    const orientationStep = {
      intro: 'intro',
      questions: 'questions',
      info: 'micro_profile',
      analysis: 'analysis',
      results: 'persona'
    }[phase] || phase
    const tracking = {
      orientation_step: orientationStep,
      orientation_step_index: phaseIndex(phase) + 1,
      orientation_total_steps: 5
    }

    if (phase === 'questions') {
      tracking.orientation_step_index = questionIndex + 1
      tracking.orientation_total_steps = questions.length
      tracking.orientation_question_number = questionIndex + 1
      tracking.orientation_question_category = currentQuestion?.category || 'unknown'
      tracking.orientation_answer_count = choices.length
      tracking.orientation_question_format = isAgreementQuestion(currentQuestion) ? 'agreement' : isDilemmaQuestion(currentQuestion) ? 'dilemma' : 'legacy'
    }

    if (phase === 'info') {
      const microStep = activeMicroSteps[infoIndex]
      tracking.orientation_step_index = infoIndex + 1
      tracking.orientation_total_steps = activeMicroSteps.length
      tracking.orientation_micro_step = microStep?.id || 'unknown'
    }
    if (phase === 'results') tracking.orientation_item_count = jobRecommendations.length

    const trackingKey = [orientationStep, tracking.orientation_step_index, tracking.orientation_micro_step || ''].join(':')
    if (orientationStepTrackingRef.current === trackingKey) return
    orientationStepTrackingRef.current = trackingKey
    trackOrientationEvent('orientation_step_viewed', tracking)
  }, [activeMicroSteps, choices.length, currentQuestion, infoIndex, loading, error, phase, questionIndex, questions.length, jobRecommendations.length])

  useEffect(() => {
    if (phase !== 'results') {
      formationsViewedRef.current = false
      return
    }
    if (formationsBusy || formationsViewedRef.current) return
    formationsViewedRef.current = true
    trackOrientationEvent('orientation_step_viewed', {
      orientation_step: 'formations',
      orientation_step_index: phaseIndex('results') + 1,
      orientation_total_steps: 5,
      orientation_item_count: formationCandidates.length
    })
  }, [phase, formationsBusy, formationCandidates.length])

  const getAuthenticatedUser = async () => {
    const token = localStorage.getItem('supabase_auth_token') || localStorage.getItem('token')
    if (!token) return null
    try {
      const { data } = await orientationAPI.getCurrentUser()
      if (!data?.user?.id) throw new Error('Missing orientation user')
      return data.user
    } catch (authError) {
      if (![401, 403].includes(authError.response?.status)) throw authError
      localStorage.removeItem('supabase_auth_token')
      localStorage.removeItem('token')
      return null
    }
  }

  const savePersonaToProfile = useCallback(async (personaObj, url) => {
    const avatarData = {
      url,
      provider: 'dicebear/lorelei',
      persona: personaObj?.slug || null,
      personaName: personaObj?.name || null
    }
    await usersAPI.updateProfile({ avatar: url, avatar_json: avatarData }, { timeout: 10000 }).catch((saveError) => {
      console.warn('Avatar profile save failed', saveError)
    })
  }, [])

  const showCareerDomains = () => {
    completedMicroStep.current = null
    focusStepRef.current = true
    setInfoIndex(activeMicroSteps.findIndex((step) => step.id === 'career_domains'))
    setPhase('info')
  }

  const shareOrientationTest = async () => {
    const shareUrl = new URL('/orientation', window.location.origin).href
    const shareData = {
      title: 'Test d’orientation Zélia',
      text: 'Découvre ton profil et trouve des pistes de formation avec le test d’orientation gratuit Zélia.',
      url: shareUrl
    }

    setTestShareStatus('')
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share(shareData)
        trackOrientationEvent('orientation_test_shared', {
          orientation_step: 'results',
          orientation_action: 'share'
        })
        setTestShareStatus('Merci d’avoir fait découvrir Zélia !')
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`)
        trackOrientationEvent('orientation_test_shared', {
          orientation_step: 'results',
          orientation_action: 'share'
        })
        setTestShareStatus('Lien copié ! À toi de le partager.')
      } else {
        window.prompt('Copie ce lien pour partager le test d’orientation Zélia :', shareData.url)
      }
    } catch (shareError) {
      if (shareError?.name !== 'AbortError') {
        console.warn('Orientation test share failed', shareError)
        setTestShareStatus("Le partage n’a pas fonctionné. Tu peux copier l’adresse de cette page.")
      }
    }
  }

  const runInitialAnalysis = async (sourceQuestions = questions, finalMicroProfile = microProfile, retry = false) => {
    if (analysisInFlight.current) return
    analysisInFlight.current = true
    focusStepRef.current = true
    setError('')
    setPhase('analysis')
    setBusyMessage('Préparation de ton bilan…')
    const afterAuth = localStorage.getItem('orientation_resume_after_auth') === 'analysis'
    let attempt
    let reopening = false
    let analysisStage = 'auth'
    try {
      attempt = await beginOrientationAttempt(ANSWERS_PROGRESS_VERSION)
      if (attempt.status === 'draft' && !hasDeclaredInterest(sourceQuestions, answers) && !getSelectedCareerDomainOptions(finalMicroProfile).length) {
        showCareerDomains()
        return
      }
      const loginToken = () => localStorage.getItem('supabase_auth_token') || localStorage.getItem('token')
      const initialToken = loginToken()
      const user = await getAuthenticatedUser()
      if (!analysisMounted.current || readOrientationAttempt()?.id !== attempt.id) throw attemptError('ORIENTATION_ATTEMPT_SUPERSEDED')
      if (!user) {
        submittedAnalysis.current = null
        trackOrientationEvent('orientation_registration_required', {
          orientation_step: afterAuth ? 'analysis' : 'micro_profile',
          orientation_action: 'register'
        })
        goToAuth('/register')
        return
      }
      if (attempt.userId && attempt.userId !== user.id) {
        forgetOrientationAttempt()
        sessionStorage.removeItem(RESULTS_SESSION_KEY)
        for (const key of [ANSWERS_PROGRESS_KEY, 'answers_cache', 'orientation_micro_profile', 'orientation_resume_after_auth', 'orientation_persona', 'avatar_url']) {
          localStorage.removeItem(key)
        }
        window.location.reload()
        return
      }
      attempt = updateOrientationAttempt(attempt, { userId: user.id })
      const checkCurrent = async () => {
        if (!analysisMounted.current || readOrientationAttempt()?.id !== attempt.id ||
            (loginToken() !== initialToken && (await getAuthenticatedUser())?.id !== user.id)) {
          throw attemptError('ORIENTATION_ATTEMPT_SUPERSEDED')
        }
      }
      const savedSession = getStoredJson(RESULTS_SESSION_KEY, null, sessionStorage)
      const hasSelection = attempt.hasSelection || (savedSession?.attemptId === attempt.id && savedSession.hasSelection)

      const readProfile = () => usersAPI.getProfile({ timeout: 10000 }).then(({ data }) => data?.profile, (profileError) => {
        console.warn('Orientation profile read failed', profileError)
        return null
      })
      const applyProfile = (profile) => {
        if (profile) hydrateProfileIdentity(profile)
        const department = getProfileDepartment(profile, userDepartment)
        setUserDepartment(department)
        return department
      }

      if (attempt.status !== 'draft') {
        analysisStage = 'results'
        reopening = attempt.status === 'saved'
        const data = await readAttempt(orientationAPI, attempt.id)
        if (data.attempt.status === 'superseded') throw attemptError('ORIENTATION_ATTEMPT_SUPERSEDED')
        if (data.attempt.status === 'saved' && isSavedAnalysis(data.results?.inscriptionResults)) {
          const profile = await readProfile()
          await checkCurrent()
          updateOrientationAttempt(attempt, { status: 'saved' })
          sessionStorage.setItem(RESULTS_SESSION_KEY, JSON.stringify({ userId: user.id, attemptId: attempt.id, hasSelection }))
          localStorage.removeItem('orientation_resume_after_auth')
          analysisStage = 'selection'
          const saved = await readFormationSelection(attempt.id, hasSelection)
          await checkCurrent()
          if (saved) {
            if (!hasSelection) cacheFormationSelection(saved.candidates)
            setEarlierFormations(saved.formations.map(restoreSelectedFormation))
            savedVotes.current = { ids: saved.ids, dismissed: saved.dismissed }
            setLikedFormationIds(saved.ids)
            setDismissedFormations(saved.dismissed)
            setConfirmedSelectionKey(saved.pending ? null : selectionKey(saved.ids))
          }
          applyProfile(profile)
          setAnalysisData(data.results)
          focusStepRef.current = true
          setPhase('results')
          return
        }
        if ((data.attempt.status === 'missing' && attempt.status !== 'submitting') || reopening || data.attempt.status === 'saved') {
          throw attemptError('ORIENTATION_STATUS_UNAVAILABLE')
        }
        if (data.attempt.status !== 'missing') {
          attempt = updateOrientationAttempt(attempt, { status: 'submitted' })
          submittedAnalysis.current = attempt
        }
        if (data.attempt.status === 'failed' && !retry) throw attemptError(data.attempt.code || 'ORIENTATION_ANALYSIS_UNAVAILABLE')
      }

      trackOrientationEvent('orientation_analysis_started', {
        orientation_step: 'analysis',
        orientation_action: 'generate'
      })
      if (attempt.status !== 'submitted') {
        submittedAnalysis.current = null
        analysisStage = 'submit_answers'
        setBusyMessage('Enregistrement de tes réponses…')
        const payload = {
          answers: sourceQuestions.map((question) => ({ question_id: question.id, answer: answers[question.id] }))
        }
        localStorage.setItem('answers_cache', JSON.stringify(payload))
        const { persona: computedPersona } = computePersonaFromAnswers(sourceQuestions, answers)
        const personaAvatarUrl = buildLoreleiUrl(buildPersonaAvatarConfig(computedPersona.slug, profileIdentity.firstName || 'zelia'), 360)
        setPersona(computedPersona)
        setAvatarUrl(personaAvatarUrl)
        localStorage.setItem('avatar_url', personaAvatarUrl)
        localStorage.setItem('orientation_persona', computedPersona.slug)
        await savePersonaToProfile(computedPersona, personaAvatarUrl)
        const department = applyProfile(await readProfile())
        await saveMicroProfile(finalMicroProfile, department)
        attempt = updateOrientationAttempt(attempt, {
          status: 'submitting',
          orientationProfile: {
            personaSlug: computedPersona.slug,
            formationPreference: buildFormationPreferenceSignal(finalMicroProfile),
            careerDomains: buildCareerDomainSignal(finalMicroProfile),
            searchProfile: buildOrientationSearchProfile(finalMicroProfile)
          }
        })
        await checkCurrent()
        try {
          if (attempt.status === 'submitting') await orientationAPI.submitInitialAnswers(payload.answers, attempt.id, user.id)
        } catch (submitError) {
          if ([400, 401, 403, 409].includes(submitError.response?.status)) throw submitError
          const { attempt: serverAttempt } = await readAttempt(orientationAPI, attempt.id)
          if (!['submitted', 'generating', 'saved', 'failed'].includes(serverAttempt.status)) throw submitError
        }
        attempt = updateOrientationAttempt(attempt, { status: 'submitted' })
        submittedAnalysis.current = attempt
      }
      analysisStage = 'generate'
      setBusyMessage('Préparation de ton portrait et de tes pistes…')
      await checkCurrent()
      const analysis = await generateAndConfirm(orientationAPI, attempt.id, attempt.orientationProfile, user.id, retry ? undefined : async () => {
        await checkCurrent()
        setBusyMessage('Vérification de ton bilan…')
      })
      await checkCurrent()
      analysisStage = 'results'
      updateOrientationAttempt(attempt, { status: 'saved' })
      sessionStorage.setItem(RESULTS_SESSION_KEY, JSON.stringify({ userId: user.id, attemptId: attempt.id, hasSelection: false }))
      localStorage.removeItem('orientation_resume_after_auth')
      submittedAnalysis.current = null
      setAnalysisData(analysis)
      savedVotes.current = { ids: new Set(), dismissed: new Map() }
      setLikedFormationIds(savedVotes.current.ids)
      setDismissedFormations(savedVotes.current.dismissed)
      setOpenedOfferIds(new Set())
      setLikeFailure(null)
      setConfirmedSelectionKey(null)
      setSelectionSaveError('')
      setDbFormationsResolved(false)
      setPartnerFormationsResolved(false)
      setDbFormations([])
      setPartnerFormations([])
      setEarlierFormations([])
      setFormationRefreshStatus(null)
      seenFormationKeys.current = new Set()
      catalogInventory.current = { candidates: [], nextPage: 1 }
      partnerInventory.current = []
      trackOrientationEvent('orientation_analysis_completed', {
        orientation_step: 'analysis'
      })
      focusStepRef.current = true
      setPhase('results')
    } catch (analysisError) {
      if (!analysisMounted.current) return
      const status = analysisError.response?.status
      const code = analysisError.response?.data?.code || analysisError.code
      console.error('Orientation analysis error', {
        stage: analysisStage, status, ...(ANALYSIS_ERROR_MESSAGES.has(code) && { code })
      })
      trackOrientationEvent('orientation_analysis_failed', {
        orientation_step: 'analysis',
        orientation_error_stage: analysisStage
      })
      focusStepRef.current = true
      if (code === 'ORIENTATION_CAREER_DOMAIN_REQUIRED' && readOrientationAttempt()?.id === attempt.id) {
        forgetOrientationAttempt()
        submittedAnalysis.current = null
        showCareerDomains()
      } else if (code === 'ORIENTATION_ATTEMPT_SUPERSEDED') setError(ANALYSIS_ERROR_MESSAGES.get(code))
      else if (analysisStage === 'selection') setError('Ton bilan est enregistré, mais tes choix de formations n’ont pas pu être relus.')
      else if (reopening) setError('Ton bilan n’a pas pu être rouvert. Réessaie dans un instant.')
      else if (analysisStage === 'submit_answers') setError('Tes réponses n’ont pas pu être enregistrées. Réessaie dans un instant.')
      else setError(ANALYSIS_ERROR_MESSAGES.get(code) || 'Ton bilan n’a pas pu être préparé. Réessaie dans un instant.')
    } finally {
      setBusyMessage('')
      analysisInFlight.current = false
    }
  }

  useEffect(() => {
    let cancelled = false
    analysisMounted.current = true
    ;(async () => {
      try {
        setLoading(true)
        const { data: compactQuestions } = await orientationAPI.getInitialQuestions(QUESTION_LIMIT)
        if (cancelled) return
        if (!isCurrentOrientationBank(compactQuestions)) throw new Error('Current orientation question bank unavailable')
        setQuestions(compactQuestions)

        const firstMissing = compactQuestions.findIndex((question) => getAnswerChoiceIndex(question, answers[question.id]) === -1)
        if (Object.keys(answers).length) {
          trackOrientationEvent('orientation_flow_resumed', {
            orientation_source: localStorage.getItem('orientation_resume_after_auth') === 'analysis' ? 'after_auth' : 'saved_progress'
          })
        }
        const storedAttempt = readOrientationAttempt()
        const resumeExplicitly = localStorage.getItem('orientation_resume_after_auth') === 'analysis'
        const reopenServerOwnedAttempt = storedAttempt?.version === ANSWERS_PROGRESS_VERSION
          && storedAttempt.status !== 'draft'
        if (firstMissing === -1 && (resumeExplicitly || reopenServerOwnedAttempt)) {
          runInitialAnalysis(compactQuestions)
          return
        }

        if (firstMissing === -1 && compactQuestions.length) {
          setInfoIndex(0)
          setPhase('info')
          setLoading(false)
          return
        }
        if (firstMissing >= 0) {
          sessionStorage.removeItem(RESULTS_SESSION_KEY)
          if (Object.keys(answers).length) {
            setPhase('questions')
            setQuestionIndex(firstMissing)
          }
        }
      } catch (loadError) {
        console.error('Orientation questions load error', loadError)
        if (!cancelled) {
          trackOrientationEvent('orientation_load_failed', { orientation_error_stage: 'questions' })
          setError('Impossible de charger le parcours pour le moment.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true; analysisMounted.current = false }
  }, [])

  const persistAnswer = useCallback((questionId, value) => {
    const nextAnswers = { ...answers, [questionId]: value }
    setAnswers(nextAnswers)
    saveAnswersProgress(nextAnswers)
    localStorage.setItem('answers_cache', JSON.stringify({
      answers: Object.entries(nextAnswers).map(([qid, answer]) => ({ question_id: Number(qid), answer }))
    }))
    return nextAnswers
  }, [answers])

  const answerQuestion = useCallback((choiceIndex) => {
    if (phase !== 'questions' || !currentQuestion) return
    const now = performance.now()
    if (now - lastAnswerAt.current < ANSWER_REPEAT_GUARD_MS) return
    const safeIndex = Math.max(0, Math.min(Number(choiceIndex) || 0, choices.length - 1))
    const picked = choices[safeIndex]
    lastAnswerAt.current = now
    trackOrientationEvent('orientation_question_answered', {
      orientation_step: 'questions',
      orientation_question_number: questionIndex + 1,
      orientation_question_category: currentQuestion.category || 'unknown',
      orientation_answer_position: safeIndex + 1,
      orientation_answer_count: choices.length,
      orientation_question_format: isAgreementQuestion(currentQuestion) ? 'agreement' : isDilemmaQuestion(currentQuestion) ? 'dilemma' : 'legacy'
    })
    const nextAnswers = persistAnswer(currentQuestion.id, picked.answer)
    setMilestone(Object.hasOwn(answers, currentQuestion.id) ? null :
      getOrientationMilestone(questions, nextAnswers, questionIndex + 1))
    dragStartRef.current = null
    setDragX(0)
    setQuestionDirection('forward')
    focusStepRef.current = true
    if (questionIndex >= questions.length - 1) {
      trackOrientationEvent('orientation_step_completed', {
        orientation_step: 'questions',
        orientation_step_index: questions.length,
        orientation_total_steps: questions.length,
        orientation_action: 'answer'
      })
      completedMicroStep.current = null
      setInfoIndex(0)
      setPhase('info')
    } else {
      setQuestionIndex(questionIndex + 1)
    }
  }, [answers, choices, currentQuestion, persistAnswer, phase, questionIndex, questions])

  useEffect(() => {
    const onKeyDown = (event) => {
      if (phase === 'questions' && currentQuestion && !event.repeat && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const choiceIndex = event.key === 'ArrowRight' ? lastRatedIndex
          : event.key === 'ArrowLeft' ? 0
            : /^[1-5]$/.test(event.key) && Number(event.key) <= choices.length ? Number(event.key) - 1 : -1
        if (choiceIndex < 0) return
        event.preventDefault()
        answerQuestion(choiceIndex)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [answerQuestion, choices.length, currentQuestion, lastRatedIndex, phase])

  const onPointerDown = (event) => {
    if (phase !== 'questions' || !event.isPrimary || event.button !== 0 || performance.now() - lastAnswerAt.current < ANSWER_REPEAT_GUARD_MS) return
    dragStartRef.current = { x: event.clientX, pointerId: event.pointerId }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onPointerMove = (event) => {
    if (dragStartRef.current?.pointerId !== event.pointerId) return
    const delta = event.clientX - dragStartRef.current.x
    setDragX(Math.max(-180, Math.min(180, delta)))
  }

  const onPointerUp = (event) => {
    if (dragStartRef.current?.pointerId !== event.pointerId) return
    const delta = event.clientX - dragStartRef.current.x
    dragStartRef.current = null
    setDragX(0)
    if (Math.abs(delta) >= DRAG_THRESHOLD) answerQuestion(delta > 0 ? lastRatedIndex : 0)
  }

  const onPointerCancel = (event) => {
    if (dragStartRef.current?.pointerId !== event.pointerId) return
    dragStartRef.current = null
    setDragX(0)
  }

  const canGoBack = !loading && !error && (
    (phase === 'questions' && questionIndex > 0) ||
    phase === 'info' || (phase === 'results' && !selectionBusy)
  )

  const goBack = () => {
    if (advisorOpen) {
      if (location.state?.fromOrientationResults) {
        navigate(-1)
      } else {
        const params = new URLSearchParams(location.search)
        params.delete('etape')
        resultsReturnScroll.current ??= 0
        navigate({ pathname: location.pathname, search: params.toString() }, { replace: true })
      }
      return
    }
    lastAnswerAt.current = -Infinity
    completedMicroStep.current = null
    focusStepRef.current = true
    if (phase === 'questions') {
      if (questionIndex > 0) {
        setMilestone(null)
        dragStartRef.current = null
        setDragX(0)
        setQuestionDirection('backward')
        setQuestionIndex((index) => index - 1)
      }
      return
    }
    if (phase === 'info') {
      if (infoIndex > 0) setInfoIndex((index) => index - 1)
      else {
        setQuestionDirection('backward')
        setQuestionIndex(Math.max(0, questions.length - 1))
        setPhase('questions')
      }
      return
    }
    if (phase === 'results') {
      forgetOrientationAttempt()
      submittedAnalysis.current = null
      sessionStorage.removeItem(RESULTS_SESSION_KEY)
      setQuestionDirection('backward')
      setQuestionIndex(Math.max(0, questions.length - 1))
      setPhase('questions')
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }

  const goToAuth = (path) => {
    localStorage.setItem('orientation_resume_after_auth', 'analysis')
    navigate(`${path}?after=orientation-analysis`)
  }

  const fetchTableCandidates = async (plans, pageSize = 8, intentValue = intent, searchContext = {}) => {
    const shouldSearchFormations = intentValue === 'formations' || intentValue === 'both'
    const nearHome = searchContext.studyLocation === 'near_home'
    const requestedDepartments = getDepartmentCodes(searchContext.profile?.study_department)
    const fallbackDepartment = nearHome ? getFormationSearchDepartment(searchContext.department || {}) : ''
    const formationDepartments = requestedDepartments.length
      ? requestedDepartments
      : getDepartmentCodes(fallbackDepartment)
    const formationDepartment = formationDepartments.join(',')
    const targetLevel = getTargetStudyLevel(searchContext.profile || searchContext)
    const requestCache = new Map()

    const getCachedRequest = (key, requestFactory) => {
      if (!requestCache.has(key)) {
        requestCache.set(key, requestFactory().catch((requestError) => {
          requestCache.delete(key)
          throw requestError
        }))
      }
      return requestCache.get(key)
    }

    const searchFormationQuery = async (formationQuery, requestedPageSize) => {
      const cacheKey = `formation|${formationQuery}|${requestedPageSize}|${formationDepartment}`
      const response = await retryAsync(() => getCachedRequest(cacheKey, () => orientationAPI.searchFormations({
          q: formationQuery,
          page_size: requestedPageSize,
          ...(formationDepartment ? { departement: formationDepartment } : {})
        })), {
        attempts: CATALOG_RETRY_ATTEMPTS,
        label: `Recherche formation "${formationQuery}"`,
        isValidResult: (result) => Array.isArray(result?.data?.items)
      })
      return (response.data?.items || []).map((item, index) => normalizeFormation(item, `${formationQuery}-${index}`))
    }

    const collectFormationCandidates = async (plan) => {
      const query = plan.query || plan.title || ''
      try {
        const maxQueryVariants = searchContext.maxFormationQueryVariants || MAX_FORMATION_QUERY_VARIANTS
        const queries = buildTargetedFormationQueries(query, targetLevel).slice(0, maxQueryVariants)
        const requestedPageSize = targetLevel >= 5 ? Math.max(pageSize, 16) : pageSize
        let formationCandidates = []
        const queryWaves = queries.length > 1
          ? [[queries[0]], queries.slice(1)]
          : [queries]

        for (const queryWave of queryWaves.filter((wave) => wave.length > 0)) {
          const waveResults = await Promise.all(queryWave.map((formationQuery) => searchFormationQuery(formationQuery, requestedPageSize)))
          formationCandidates = mergeUniqueCandidates(formationCandidates, ...waveResults)
          if (!targetLevel || filterCandidatesByTargetStudyLevel(formationCandidates, searchContext.profile || searchContext).length >= pageSize) break
        }

        return filterCandidatesByTargetStudyLevel(formationCandidates, searchContext.profile || searchContext)
      } catch (searchError) {
        console.warn('Formation candidate search failed', query, searchError)
        return []
      }
    }

    const searchTasks = []
    const maxFormationPlans = searchContext.maxFormationPlans || plans.length

    for (const plan of plans) {
      if (shouldSearchFormations && plan.kind !== 'metier') {
        searchTasks.push(() => collectFormationCandidates(plan))
      }
      if (searchTasks.length >= maxFormationPlans) break
    }

    const candidateGroups = await runWithConcurrency(searchTasks, CATALOG_SEARCH_CONCURRENCY, (searchTask) => searchTask())
    return diversifyCandidates(mergeUniqueCandidates(...candidateGroups))
  }

  const resolveCandidatesThroughCatalog = async (candidates, pageSize, intentValue, searchContext = {}) => {
    const plans = buildCatalogPlansFromCandidates(candidates)
      .filter((plan) => {
        if (intentValue === 'both') return true
        if (intentValue === 'metiers') return plan.kind === 'metier'
        return plan.kind === 'formation'
      })
    if (!plans.length) return []
    return fetchTableCandidates(plans, pageSize, intentValue, searchContext)
  }

  const buildDirectFormationSearchPlans = (profile, liked = [], count = FINAL_FORMATION_SEARCH_PLAN_COUNT) => {
    const likedFormations = liked.filter((candidate) => candidate?.type === 'formation')
    const anchorTerms = extractFormationAnchorTerms(likedFormations)
    const directPlans = buildCatalogPlansFromCandidates(likedFormations)
    const anchorPlans = likedFormations.length ? buildFormationAnchorPlans(likedFormations, count) : []
    const formationPreferencePlans = buildFormationPreferencePlans(profile)
    const strongSubjectPlans = buildStrongSubjectPlans(profile)
    const careerDomainPlans = buildCareerDomainPlans(profile)
    const analysisPlans = likedFormations.length
      ? []
      : buildAnalysisRecommendationPlans('formations', analysisData, flattenTextParts(profile).join(' '))
    const plans = uniquePlans([
      ...formationPreferencePlans,
      ...strongSubjectPlans,
      ...careerDomainPlans,
      ...directPlans,
      ...anchorPlans,
      ...analysisPlans
    ])
    const scopedPlans = likedFormations.length
      ? uniquePlans([
        ...formationPreferencePlans,
        ...strongSubjectPlans,
        ...careerDomainPlans,
        ...filterFormationPlansByAnchorTerms([...directPlans, ...anchorPlans, ...analysisPlans], anchorTerms)
      ])
      : plans
    return (scopedPlans.length ? scopedPlans : directPlans).slice(0, count)
  }

  const getNewNationalSuggestions = (candidates, exclusions) => {
    const remaining = withoutSeenFormations(candidates, exclusions)
    // Vary the titles and schools on ties, never postpone a higher score to the next click.
    const varied = new Set(diversifyCandidates(remaining))
    return remaining.sort((a, b) => b.matchScore - a.matchScore || Number(varied.has(b)) - Number(varied.has(a))).slice(0, 8)
  }

  const getFinalFormationSearchPlans = (profile, liked = [], count = AI_FORMATION_KEYWORD_COUNT) => {
    const plans = buildDirectFormationSearchPlans(profile, liked, count)
    if (!plans.length) throw new Error('Aucun mot-clé formation exploitable depuis le bilan et les swipes')
    return plans
  }

  // The server ranks all eligible programmes against the saved analysis before pagination.
  useEffect(() => {
    if (phase !== 'results' || !analysisData) return
    const controller = new AbortController()
    setDbFormationsLoading(true)
    setDbFormationsError('')
    setDbFormationsNotice('')
    ;(async () => {
      try {
        const result = await loadFormationSuggestions(1, controller.signal)
        if (controller.signal.aborted) return
        catalogInventory.current = result
        setDbFormations(getNewNationalSuggestions(result.candidates, seenFormationKeys.current))
        setDbFormationsNotice(result.notice)
        setFormationRefreshStatus(null)
      } catch (matchError) {
        if (controller.signal.aborted) return
        console.warn('Formation matching failed', matchError)
        setDbFormationsError(matchError.response?.data?.error || 'Impossible de rechercher les formations nationales. Réessaie dans un instant.')
      } finally {
        if (!controller.signal.aborted) {
          setDbFormationsLoading(false)
          setDbFormationsResolved(true)
        }
      }
    })()
    return () => controller.abort()
  }, [phase, analysisData, nationalRetryCount])

  const refreshFormationSuggestions = async () => {
    if (formationsBusy || refreshController.current || selectionInFlight.current || pendingLikes.current || formationRefreshStatus?.exhausted) return
    const controller = new AbortController()
    refreshController.current = controller
    setRefreshingFormations(true)
    setFormationRefreshStatus(null)
    const excluded = new Set([...seenFormationKeys.current, ...formationCandidates.flatMap(formationSuggestionKeys)])
    try {
      if (displayedFormations.length && !await recommendationsSaveQueue.current.then(() => true, () => false)) return
      if (controller.signal.aborted) return
      let inventory = catalogInventory.current
      let nationals = getNewNationalSuggestions(inventory.candidates, excluded)
      if (!nationals.length && inventory.nextPage) {
        inventory = await loadFormationSuggestions(inventory.nextPage, controller.signal)
        if (controller.signal.aborted) return
        catalogInventory.current = inventory
        nationals = getNewNationalSuggestions(inventory.candidates, excluded)
        setDbFormationsError('')
        setDbFormationsNotice(inventory.notice)
      }
      const partners = partnerInventory.current.filter((offer) => !formationSuggestionKeys(normalizePartnerFormation(offer))
        .some((key) => excluded.has(key)))
      const offers = selectPartnerSchoolResults(partners)
      if (nationals.length || offers.length) {
        seenFormationKeys.current = excluded
        setLikeFailure(null)
        setEarlierFormations(formationCandidates.filter(({ id }) => likedFormationIds.has(id)))
        setDbFormations(nationals)
        setPartnerFormations(partners)
        setFormationRefreshStatus({ newBatch: true, message: 'Voici de nouvelles pistes.' })
      } else {
        setFormationRefreshStatus(partnerFormationsError
          ? { error: true, message: 'La recherche est incomplète. Tu peux réessayer ci-dessus.' }
          : inventory.nextPage
          ? { message: 'Pas de nouvelle piste dans ce lot. Tu peux poursuivre la recherche.' }
          : { message: 'Aucune autre formation trouvée avec tes critères.', exhausted: true })
      }
    } catch (refreshError) {
      if (controller.signal.aborted) return
      console.error('Could not refresh orientation formations', refreshError)
      setFormationRefreshStatus({ error: true, message: 'Impossible de chercher de nouvelles formations. Réessaie.' })
    } finally {
      if (refreshController.current === controller) {
        refreshController.current = null
        setRefreshingFormations(false)
      }
    }
  }

  useEffect(() => {
    if (phase !== 'results' || formationsBusy || advisorOpen || !displayedFormations.length) return
    const attemptId = getStoredJson(RESULTS_SESSION_KEY, null, sessionStorage)?.attemptId
    const candidates = displayedFormations.map(({ formation, primaryPartnerOffer }) => {
      const { requestMoreInformation, sharingVersion, ...recommendation } = serializeFinalCandidate(formation, false)
      return formation.sourceTable === 'ecoles_partenaires' ? { ...recommendation, primaryPartnerOffer } : recommendation
    })
    const payloadKey = JSON.stringify([attemptId, candidates.map(({ id, primaryPartnerOffer }) => [id, primaryPartnerOffer])])
    let mounted = true
    setRecommendationsSaveError('')
    const save = async () => {
      if (savedRecommendationsPayload.current === payloadKey) return
      const { data } = await usersAPI.saveOrientationRecommendations(attemptId, candidates)
      if (data?.message !== 'Saved') throw new Error('Missing orientation recommendations confirmation')
      savedRecommendationsPayload.current = payloadKey
    }
    const request = recommendationsSaveQueue.current.then(save, save)
    recommendationsSaveQueue.current = request
    request.catch((saveError) => {
      console.error('Displayed recommendations save failed', saveError)
      if (mounted) setRecommendationsSaveError('Impossible d’enregistrer les recommandations pour le moment.')
    })
    return () => { mounted = false }
  }, [phase, formationsBusy, advisorOpen, displayedFormations, recommendationsRetryCount])

  const selectionSnapshot = (ids, dismissed, confirmed) => {
    const attemptId = getStoredJson(RESULTS_SESSION_KEY, null, sessionStorage)?.attemptId
    const formations = new Map(formationCandidates.map((candidate) => [candidate.id, candidate]))
    for (const [id, candidate] of dismissed) if (!formations.has(id)) formations.set(id, candidate)
    return [...formations.values(), ...jobRecommendations].map((candidate) => ({
      ...serializeFinalCandidate(candidate, ids.has(candidate.id)),
      ...(dismissed.has(candidate.id) && { recommendationDismissed: true }),
      ...(!confirmed && { confirmationPending: true, sharingVersion: null }),
      attemptId
    }))
  }

  const syncFormationLikes = (ids, dismissed) => {
    const candidates = selectionSnapshot(ids, dismissed, false)
    setSelectionSaveError('')
    setLikeFailure(null)
    setLikedFormationIds(ids)
    setDismissedFormations(dismissed)
    setSyncingLikes(true)
    // Serialize snapshots so a slow like cannot overwrite a subsequent unlike.
    const save = async () => {
      try {
        await saveFormationLikes(candidates, ids, dismissed)
        setConfirmedSelectionKey(null)
        savedVotes.current = { ids, dismissed }
        cacheFormationSelection(candidates)
      } catch (failure) {
        console.error('Orientation likes save failed', failure.response?.status || failure.name)
        if (pendingLikes.current?.request === request) {
          setLikedFormationIds(savedVotes.current.ids)
          setDismissedFormations(savedVotes.current.dismissed)
          setLikeFailure({ ids, dismissed, message: failure.response?.data?.error || 'La modification n’a pas pu être enregistrée.' })
        }
      } finally {
        if (pendingLikes.current?.request === request) {
          pendingLikes.current = null
          setSyncingLikes(false)
        }
      }
    }
    const request = (pendingLikes.current?.request || Promise.resolve()).then(save)
    pendingLikes.current = { ids, dismissed, request }
  }

  const toggleFormationLike = (candidateId) => {
    if (selectionInFlight.current || refreshController.current) return
    const dismissed = pendingLikes.current?.dismissed || dismissedFormations
    if (dismissed.has(candidateId)) return
    const ids = new Set(pendingLikes.current?.ids || likedFormationIds)
    const removing = ids.has(candidateId)
    trackOrientationEvent('orientation_formation_selection_changed', {
      orientation_step: 'formations',
      orientation_action: removing ? 'deselect' : 'select'
    })
    if (removing) ids.delete(candidateId)
    else ids.add(candidateId)
    syncFormationLikes(ids, dismissed)
  }

  const dismissFormation = (candidateId) => {
    if (selectionInFlight.current || refreshController.current) return
    const candidate = formationCandidates.find(({ id }) => id === candidateId)
    if (!candidate) return
    const ids = new Set(pendingLikes.current?.ids || likedFormationIds)
    const dismissed = new Map(pendingLikes.current?.dismissed || dismissedFormations)
    ids.delete(candidateId)
    dismissed.set(candidateId, candidate)
    trackOrientationEvent('orientation_formation_selection_changed', { orientation_step: 'formations', orientation_action: 'deselect' })
    syncFormationLikes(ids, dismissed)
  }

  const openFormationOffers = (offers) => {
    setOpenedOfferIds((ids) => offers.every(({ id }) => ids.has(id)) ? ids : new Set([...ids, ...offers.map(({ id }) => id)]))
  }

  const openAdvisor = () => {
    resultsReturnScroll.current ??= window.scrollY
    const params = new URLSearchParams(location.search)
    params.set('etape', 'conseiller')
    navigate({ pathname: location.pathname, search: params.toString() }, { state: { fromOrientationResults: true } })
  }

  const completeOrientation = () => {
    trackOrientationEvent('orientation_flow_completed', {
      orientation_step: 'persona',
      orientation_action: 'open_app'
    })
    navigate('/app')
  }

  const continueFromResults = () => {
    if (formationsBusy || refreshController.current || selectionInFlight.current || pendingLikes.current) return
    setLikeFailure(null)
    if (selectionConfirmed) {
      openAdvisor()
      return
    }
    return confirmFormationSelection()
  }

  const confirmFormationSelection = async () => {
    if (formationsBusy || refreshController.current || selectionConfirmed || selectionInFlight.current || pendingLikes.current) return
    selectionInFlight.current = true
    setSavingSelection(true)
    setSelectionSaveError('')
    const ids = new Set(selectedFormations.map((candidate) => candidate.id))
    const candidates = selectionSnapshot(ids, dismissedFormations, true)
    try {
      const { data } = await usersAPI.saveOrientationSelection(candidates)
      if (data?.message !== 'Saved') throw new Error('Missing orientation selection confirmation')
    } catch (saveError) {
      console.error('Orientation selection save failed', saveError.response?.status || saveError.name)
      setSelectionSaveError(saveError.response?.data?.error || 'Tes choix n’ont pas pu être enregistrés. Réessaie.')
      return
    } finally {
      selectionInFlight.current = false
      setSavingSelection(false)
    }
    cacheFormationSelection(candidates)
    savedVotes.current = { ids, dismissed: dismissedFormations }
    setLikedFormationIds(ids)
    setConfirmedSelectionKey(selectionKey(ids))
    trackOrientationEvent('orientation_step_completed', {
      orientation_step: 'formations',
      orientation_item_count: formationCandidates.length,
      orientation_selected_count: ids.size,
      orientation_action: ids.size ? 'confirm_formations' : 'skip_formations'
    })
    openAdvisor()
  }

  const advanceMicroStep = (nextProfile) => {
    const completedStep = activeMicroSteps[infoIndex]
    if (completedMicroStep.current === completedStep.id) return
    completedMicroStep.current = completedStep.id
    const selection = nextProfile[completedStep.id]
    const selectionCount = Array.isArray(selection) ? selection.length : selection ? 1 : 0
    let submittedProfile = completedStep?.id === 'formation_preferences'
      ? { ...nextProfile, formation_preferences: getVisibleFormationPreferences(nextProfile.formation_preferences) }
      : nextProfile
    if (completedStep.id === LOCATION_STEP_ID) {
      const studyLocation = submittedProfile.study_location === 'near_home' ? 'near_home' : 'both'
      submittedProfile = {
        ...submittedProfile,
        study_location: studyLocation,
        ...(studyLocation === 'near_home'
          ? { study_department: getDepartmentCodes(submittedProfile.study_department) }
          : { study_department: [] })
      }
    }
    if (completedStep.id === 'formation_preferences' || completedStep.id === LOCATION_STEP_ID) {
      setMicroProfile(submittedProfile)
      localStorage.setItem('orientation_micro_profile', JSON.stringify(submittedProfile))
    }
    trackOrientationEvent('orientation_micro_step_completed', {
      orientation_step: 'micro_profile',
      orientation_step_index: infoIndex + 1,
      orientation_total_steps: activeMicroSteps.length,
      orientation_micro_step: completedStep.id,
      orientation_selected_count: selectionCount,
      orientation_action: selectionCount ? 'answer' : 'skip'
    })
    focusStepRef.current = true
    if (infoIndex >= activeMicroSteps.length - 1) runInitialAnalysis(questions, submittedProfile)
    else setInfoIndex(infoIndex + 1)
  }

  const chooseMicroOption = (step, option) => {
    if (completedMicroStep.current === step.id || (infoIndex === 0 && performance.now() - lastAnswerAt.current < ANSWER_REPEAT_GUARD_MS)) return
    const currentValue = step.id === 'formation_preferences'
      ? getVisibleFormationPreferences(microProfile[step.id])
      : microProfile[step.id]
    if (step.multi && Array.isArray(currentValue) && currentValue.includes(option.value)) {
      const reduced = currentValue.filter((value) => value !== option.value)
      const nextProfile = { ...microProfile, [step.id]: reduced }
      setMicroProfile(nextProfile)
      localStorage.setItem('orientation_micro_profile', JSON.stringify(nextProfile))
      return
    }

    if (step.multi && Array.isArray(currentValue) && currentValue.length >= (step.maxSelections || Infinity)) {
      return
    }

    const nextValue = step.multi
      ? Array.from(new Set([...(Array.isArray(currentValue) ? currentValue : []), option.value]))
      : option.value
    const nextProfile = {
      ...microProfile,
      [step.id]: nextValue,
      ...(step.id === LOCATION_STEP_ID && nextValue !== 'near_home' ? { study_department: [] } : {})
    }
    setMicroProfile(nextProfile)
    localStorage.setItem('orientation_micro_profile', JSON.stringify(nextProfile))

    if (!step.multi && step.id !== LOCATION_STEP_ID) advanceMicroStep(nextProfile)
  }

  const saveMicroProfile = async (profile, departmentOverride = userDepartment) => {
    const entries = [
      { question_id: 'orientation_grade_confidence', question_text: 'Moyenne matières fortes', answer_text: profile.grade_confidence || '' },
      { question_id: 'orientation_school_level', question_text: 'Classe actuelle', answer_text: profile.school_level || '' },
      { question_id: 'orientation_study_location', question_text: 'Préférence géographique', answer_text: profile.study_location || '' },
      { question_id: STUDY_DEPARTMENT_QUESTION_ID, question_text: 'Départements souhaités pour les études', answer_text: JSON.stringify(getDepartmentCodes(profile.study_department)) },
      { question_id: 'orientation_department', question_text: 'Département', answer_text: departmentOverride?.code || '' },
      { question_id: 'orientation_department_name', question_text: 'Département nom', answer_text: departmentOverride?.name || '' },
      { question_id: 'orientation_strong_subjects', question_text: 'Matières fortes', answer_text: JSON.stringify(profile.strong_subjects || []) },
      { question_id: 'orientation_formation_preferences', question_text: 'Formats de formation à privilégier', answer_text: JSON.stringify(profile.formation_preferences || []) },
      { question_id: 'orientation_career_domains', question_text: 'Domaines professionnels attirants', answer_text: JSON.stringify(profile.career_domains || []) }
    ].filter((entry) => entry.question_id === STUDY_DEPARTMENT_QUESTION_ID || entry.answer_text)
    await usersAPI.saveExtraInfo(entries, { timeout: 10000 })
  }

  const renderAvatarFace = (className = 'message-avatar') => (
    <img src={ZELIA_MASCOT_SRC} alt="La mascotte Zélia" className={className} width="88" height="88" />
  )

  const renderQuestionCard = () => {
    if (!currentQuestion) return null
    const selectedIndex = getAnswerChoiceIndex(currentQuestion, answers[currentQuestion.id])
    return (
      <div className="orientation-stage question-stage" data-direction={questionDirection}>
        <div
          className="orientation-card zelia-card swipe-card question-card"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onLostPointerCapture={onPointerCancel}
          style={{ '--question-drag': `${dragX}px` }}
        >
          <div key={currentQuestion.id} className="question-content-enter">
            <h1 ref={stageHeadingRef} tabIndex={-1} id="orientation-question-title">{cleanQuestionText(currentQuestion.contenu)}</h1>
          </div>
        </div>
        <div className="orientation-actions answer-scale">
          <div className="scale-actions" role="group" aria-labelledby="orientation-question-title">
            {choices.map((choice) => (
              <button
                key={choice.answer}
                type="button"
                className={`scale-choice${choice.index === selectedIndex ? ' selected' : ''}`}
                onClick={() => answerQuestion(choice.index)}
                aria-pressed={choice.index === selectedIndex}
              >
                <span key={currentQuestion.id} className="scale-choice-label" style={{ '--choice-order': choice.index }}>{choice.label}</span>
                <PiCheckCircle className="scale-choice-check" size={19} aria-hidden="true" />
              </button>
            ))}
          </div>
          {questionIndex === 0 && (
            <p className="scale-hint">Tu peux aimer plusieurs activités. « Je ne sais pas » ne change pas ton profil.</p>
          )}
          <div role="status" aria-live="polite" aria-atomic="true" className="question-milestone-status">
            {milestone && <OrientationMilestoneReward key={milestone.step} milestone={milestone} />}
          </div>
        </div>
      </div>
    )
  }

  const renderBusy = () => (
    <div className="orientation-stage compact">
      <div className={`orientation-card message-card${loading ? '' : ' analysis-wait-card'}`}>
        <h1 ref={stageHeadingRef} tabIndex={-1}>{loading ? 'Ton test d’orientation' : 'Je prépare ton bilan'}</h1>
        <OrientationLoading label={loading ? 'Chargement des questions…' : busyMessage} illustrated={!loading} />
      </div>
    </div>
  )

  const renderIntro = () => (
    <div className="orientation-stage compact">
      <div className="orientation-card message-card accent-pink">
        {renderAvatarFace()}
        <span className="orientation-pill">Bienvenue</span>
        <h1>À toi de jouer</h1>
        <p>
          20 questions pour faire le point sur ce qui te plaît, puis quelques préférences pour trouver
          des formations et des métiers à explorer. Tu peux revenir sur tes réponses à tout moment.
        </p>
      </div>
      <button className="primary-action" onClick={() => {
        trackOrientationEvent('orientation_flow_started', {
          orientation_step: 'intro',
          orientation_action: 'start'
        })
        focusStepRef.current = true
        setPhase('questions')
      }}>C'est parti !</button>
    </div>
  )

  const renderFormationsPickerBlock = () => (
    <section className="zelia-card bilan-card formations-picker-card" id="bilan-formations" tabIndex={-1} aria-labelledby="bilan-formations-title">
      <div className="bilan-card-heading">
        <h2 className="bilan-section-title" id="bilan-formations-title">Nos recommandations de formations</h2>
        <PiGraduationCap className="bilan-section-icon" aria-hidden="true" />
      </div>

      {formationsBusy && (
        <OrientationLoading
          label={!dbFormationsResolved || dbFormationsLoading ? 'Recherche des formations adaptées à tes critères…' : 'Chargement des formations partenaires…'}
        />
      )}

      {formationResultsReady && partnerFormationsError && (
        <div className="ui-feedback ui-feedback--error formation-lead-empty" role="alert">
          <p>{partnerFormationsError}</p>
          <button type="button" className="secondary-action" disabled={selectionBusy || refreshingFormations} onClick={() => { setLikeFailure(null); setPartnerRetryCount((count) => count + 1) }}>
            Réessayer les formations partenaires
          </button>
        </div>
      )}
      {formationResultsReady && dbFormationsError && (
        <div className="ui-feedback ui-feedback--error formation-lead-empty" role="alert">
          <p>{dbFormationsError}</p>
          <button type="button" className="secondary-action" disabled={selectionBusy || refreshingFormations} onClick={() => { setLikeFailure(null); setNationalRetryCount((count) => count + 1) }}>
            Réessayer les formations nationales
          </button>
        </div>
      )}
      {formationResultsReady && !dbFormationsError && dbFormationsNotice && (
        <p className="formation-lead-empty-text">{dbFormationsNotice}</p>
      )}

      {recommendationsSaveError && (
        <div className="ui-feedback ui-feedback--error formation-lead-empty" role="alert">
          <p>{recommendationsSaveError}</p>
          <button type="button" className="secondary-action" onClick={() => setRecommendationsRetryCount((count) => count + 1)}>
            Réessayer l’enregistrement des recommandations
          </button>
        </div>
      )}

      {formationResultsReady && formationCandidates.length > 0 && (
        <>
          <FormationInterestHint />
          {retainedFormations.some(({ id }) => !dismissedFormations.has(id)) && (
            <section className="formation-retained" aria-labelledby="bilan-kept-formations-title">
              <h3 className="bilan-subheading" id="bilan-kept-formations-title">Tes choix précédents</h3>
              <OrientationFormationResults
                retained={retainedFormations}
                likedIds={likedFormationIds}
                dismissed={dismissedFormations}
                onToggleLike={toggleFormationLike}
                onDismiss={dismissFormation}
                disabled={savingSelection || formationsBusy || refreshingFormations}
                getTitle={(formation) => cleanDetailText(getCandidateFormationTitle(formation), 220)}
              />
            </section>
          )}
          {seenFormationKeys.current.size > 0 && <h3 className="bilan-subheading" ref={newFormationsHeadingRef} tabIndex={-1}>Autres formations à explorer</h3>}
          <div className="formation-current-offers">
            <OrientationFormationResults
              suggestions={suggestions}
              likedIds={likedFormationIds}
              dismissed={dismissedFormations}
              onToggleLike={toggleFormationLike}
              onDismiss={dismissFormation}
              onOpenOffers={openFormationOffers}
              disabled={savingSelection || formationsBusy || refreshingFormations}
              getTitle={(formation) => cleanDetailText(getCandidateFormationTitle(formation), 220)}
            />
          </div>
        </>
      )}

      {formationResultsReady && !dbFormationsError && !getNationalStudyLevels(microProfile).length && !getDepartmentCodes(microProfile.study_department).length && microProfile.study_location !== 'near_home' && dbFormations.length === 0 && formationRecommendations.length > 0 && (
        <div className="persona-portrait-grid">
          {formationRecommendations.map((formation) => (
            <div key={formation.id} className="persona-portrait-tile">
              <small>Formation</small>
              <i className="ph ph-graduation-cap persona-portrait-emoji" aria-hidden="true" />
              <strong>{formation.title}</strong>
              {formation.raw?.summary && <p>{formation.raw.summary}</p>}
            </div>
          ))}
        </div>
      )}

      {formationResultsReady && (
        <div className="formation-lead-empty is-followup">
          <p className={`formation-lead-empty-text${formationRefreshStatus?.error ? ' ui-feedback ui-feedback--error' : ''}`} role={formationRefreshStatus?.error ? 'alert' : 'status'}>
            {refreshingFormations
              ? 'Recherche de nouvelles pistes…'
              : formationRefreshStatus?.message || (formationCandidates.length
                ? 'Tu veux d’autres suggestions ? Tes choix restent visibles.'
                : dbFormationsError || partnerFormationsError
                  ? 'Tu peux relancer la recherche.'
                  : 'Aucune formation ne correspond exactement à ton profil pour le moment.')}
          </p>
          <button
            type="button"
            className="zelia-button zelia-button--secondary"
            onClick={refreshFormationSuggestions}
            disabled={formationsBusy || refreshingFormations || selectionBusy || formationRefreshStatus?.exhausted}
          >
            <PiArrowClockwise aria-hidden="true" />
            Proposer d’autres formations
          </button>
        </div>
      )}
    </section>
  )

  const renderResults = () => {
    return (
      <>
        {advisorOpen && (
          <div className="orientation-stage orientation-advisor-stage">
            <OrientationCallback headingRef={advisorHeadingRef} onContinue={completeOrientation} />
          </div>
        )}
        <div className="orientation-results-content" hidden={reviewHidden}>
          <header className="results-overview">
            <h1 ref={stageHeadingRef} tabIndex={-1}>Ton bilan Zélia</h1>
            <nav className="results-jump-links" aria-label="Dans ton bilan">
              <a href="#bilan-portrait">Profil</a>
              <a href="#bilan-formations">Formations</a>
              {(analysisBlock?.personalityAnalysis || analysisBlock?.skillsAssessment) && <a href="#bilan-analyse">Analyse</a>}
              <a href="#bilan-metiers">Métiers</a>
            </nav>
          </header>

          <section className="results-portrait" id="bilan-portrait" tabIndex={-1} aria-labelledby="bilan-portrait-title">
            <PersonaRevealCard
              persona={persona}
              avatarUrl={avatarUrl || analysisData?.avatarUrlBase}
              analysis={analysisBlock}
              headingId="bilan-portrait-title"
            />
          </section>

          {renderFormationsPickerBlock()}

          <OrientationPersonalityAnalysis
            id="bilan-analyse"
            headingId="bilan-analyse-title"
            analysis={analysisBlock?.personalityAnalysis}
            skills={analysisBlock?.skillsAssessment}
            showIcon
          />

          <section className="zelia-card bilan-card metier-reveal-card" id="bilan-metiers" tabIndex={-1} aria-labelledby="bilan-metiers-title">
            <div className="bilan-card-heading">
              <h2 className="bilan-section-title" id="bilan-metiers-title">Des métiers qui pourraient te plaire</h2>
              <PiBriefcase className="bilan-section-icon" aria-hidden="true" />
            </div>
            <p className="persona-tagline">
              {jobRecommendations.length
                ? 'Quelques idées à explorer à partir de tes réponses.'
                : "Pas de métier précis proposé pour le moment. Tu peux en explorer d’autres depuis ton espace."}
            </p>
            {jobRecommendations.length > 0 && (
              <section className="metier-reveal-section" aria-labelledby="metier-reveal-list-heading">
                <div className="metier-reveal-section-head">
                  <h3 id="metier-reveal-list-heading">
                    <PiBriefcase size={19} aria-hidden="true" focusable="false" />
                    Tes pistes
                  </h3>
                  <span className="metier-reveal-count">
                    {jobRecommendations.length} métier{jobRecommendations.length > 1 ? 's' : ''}
                  </span>
                </div>
                <ul className="metier-reveal-list">
                  {jobRecommendations.map((job) => (
                    <li key={job.id} className="metier-reveal-item">
                      <div className="metier-reveal-copy">
                        <strong>{job.title}</strong>
                        {job.matchReason && <p className="formation-lead-subtitle">En lien avec : {job.matchReason}</p>}
                        {job.matchReason && job.raw.training && <p className="formation-lead-subtitle">{job.subtitle}</p>}
                        {job.raw.skills.length > 0 && (
                          <p className="metier-reveal-skills">
                            <span>Compétences :</span> {job.raw.skills.slice(0, 2).join(' · ')}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </section>

          <OrientationResultsFeedback attemptId={
            getStoredJson(RESULTS_SESSION_KEY, null, sessionStorage)?.attemptId ||
            readOrientationAttempt()?.id ||
            null
          } />

          <section className="zelia-card bilan-card orientation-test-share" aria-labelledby="orientation-test-share-title">
            <h2 className="bilan-section-title" id="orientation-test-share-title">Partage le test d’orientation</h2>
            <p>Tu connais quelqu’un qui pourrait y voir plus clair ? Fais-lui découvrir Zélia.</p>
            <div className="orientation-test-share-actions">
              <button type="button" className="zelia-button zelia-button--lime" onClick={shareOrientationTest}>
                <PiShareNetwork aria-hidden="true" />
                Partager le test
              </button>
            </div>
            {testShareStatus && <p className="orientation-test-share-status" role="status">{testShareStatus}</p>}
          </section>
        </div>

        <footer className="orientation-results-actions" aria-label="Tes choix de formation" hidden={reviewHidden}>
          <ResultsScrollHint active={!reviewHidden && !selectionConfirmed} />
          <div className="orientation-results-actions-inner">
            {likeFailure && <div className="ui-feedback ui-feedback--error orientation-selection-error" role="alert">
              {likeFailure.message}{' '}
              <button type="button" className="secondary-action" disabled={formationsBusy || refreshingFormations} onClick={() => syncFormationLikes(likeFailure.ids, likeFailure.dismissed)}>Réessayer</button>
            </div>}
            {selectionSaveError && <p className="ui-feedback ui-feedback--error orientation-selection-error" role="alert">{selectionSaveError}</p>}
            <button
              type="button"
              className="zelia-button zelia-button--lime"
              disabled={formationsBusy || refreshingFormations || selectionBusy}
              onClick={continueFromResults}
              ref={continueResultsRef}
            >
              {selectionBusy ? 'Enregistrement…' : selectionSaveError ? 'Réessayer' : 'Continuer'} <PiArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
        </footer>
      </>
    )
  }

  const renderMicroInfo = () => {
    const step = activeMicroSteps[infoIndex]
    if (!step) return null
    const selected = step.id === 'formation_preferences'
      ? getVisibleFormationPreferences(microProfile[step.id])
      : microProfile[step.id]
    const isLocation = step.id === LOCATION_STEP_ID
    const isNearHomeLocation = isLocation && selected === 'near_home'
    const selectedStudyDepartments = getDepartmentCodes(microProfile.study_department)
    const domainRequired = step.id === 'career_domains' && !hasDeclaredInterest(questions, answers)
    const selectedCount = Array.isArray(selected) ? selected.length : 0
    return (
      <div className="orientation-stage info-stage">
        <div className="orientation-card choice-card">
          <div key={step.id} className="micro-step-enter">
            <h1 ref={stageHeadingRef} tabIndex={-1} id="orientation-preference-title">{step.title}</h1>
            {step.maxSelections && (
              <p className="choice-selection-hint">
                {domainRequired
                  ? `Choisis au moins un univers à explorer (${step.maxSelections} maximum).`
                  : `Choisis jusqu’à ${step.maxSelections} ${step.selectionNoun}.`}
                <strong>{selectedCount}/{step.maxSelections}</strong>
              </p>
            )}
            <div className={`choice-grid${step.maxSelections ? ' choice-grid--wide-options' : isLocation ? ' choice-grid--location' : ''}`} role="group" aria-labelledby="orientation-preference-title">
              {step.options.map((option) => {
                const active = step.multi ? Array.isArray(selected) && selected.includes(option.value) : selected === option.value
                const Icon = active ? PiCheckCircle : option.icon
                const descriptionId = option.description ? `orientation-preference-description-${option.value}` : undefined
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`choice-chip${option.description ? ' choice-chip--detailed' : ''}`}
                    aria-pressed={active}
                    aria-label={option.description ? option.label : undefined}
                    aria-describedby={descriptionId}
                    onClick={() => chooseMicroOption(step, option)}
                  >
                    <span className="choice-chip-label">
                      <Icon aria-hidden="true" focusable="false" />
                      <span>{option.label}</span>
                    </span>
                    {option.description && <small className="choice-chip-description" id={descriptionId}>{option.description}</small>}
                  </button>
                )
              })}
            </div>
            {isNearHomeLocation && (
              <StudyDepartmentPicker
                selectedCodes={selectedStudyDepartments}
                onChange={(codes) => {
                  const next = { ...microProfile, study_department: codes }
                  setMicroProfile(next)
                  localStorage.setItem('orientation_micro_profile', JSON.stringify(next))
                }}
              />
            )}
          </div>
        </div>
        {(step.multi || isLocation) && (
          <button type="button" className="primary-action" disabled={(domainRequired && !selectedCount) || (isNearHomeLocation && !selectedStudyDepartments.length)} onClick={() => advanceMicroStep({
            ...microProfile, ...(isLocation ? { study_location: selected || 'both' } : {})
          })}>Continuer</button>
        )}
      </div>
    )
  }

  const renderPhase = () => {
    if (loading) return renderBusy()
    if (error) {
      return (
        <div className="orientation-stage compact">
          <div className="orientation-card orientation-error-card">
            {renderAvatarFace()}
            <div className="orientation-error-message" role="alert">
              <h1 ref={stageHeadingRef} tabIndex={-1}>{error}</h1>
              {phase === 'analysis' && error !== ANALYSIS_ERROR_MESSAGES.get('ORIENTATION_ATTEMPT_SUPERSEDED') && <p className="analysis-retry-note">{submittedAnalysis.current
                ? 'Tes réponses sont déjà enregistrées. Tu peux relancer la préparation sans refaire le test.'
                : 'Pas besoin de refaire le test. Tu peux réessayer ici.'}</p>}
            </div>
            <button type="button" className="primary-action" onClick={() => {
              if (error === ANALYSIS_ERROR_MESSAGES.get('ORIENTATION_ATTEMPT_SUPERSEDED')) navigate('/app/results')
              else if (phase === 'analysis') runInitialAnalysis(questions, microProfile, true)
              else window.location.reload()
            }}>{error === ANALYSIS_ERROR_MESSAGES.get('ORIENTATION_ATTEMPT_SUPERSEDED') ? 'Voir mon bilan actuel' : 'Réessayer'}</button>
          </div>
        </div>
      )
    }
    if (phase === 'intro') return renderIntro()
    if (phase === 'questions') return renderQuestionCard()
    if (phase === 'analysis') return renderBusy()
    if (phase === 'info') return renderMicroInfo()
    if (phase === 'results') return renderResults()
    return null
  }

  return (
    <main className={`orientation-flow${phase === 'results' ? ' is-results' : ''}`}>
      <SEO
        title="Test d'orientation gratuit en ligne (5 min) - Zélia"
        description="Fais le test d'orientation gratuit Zélia en 20 questions rapides : découvre ton profil, les métiers et les formations post-bac qui te correspondent."
        url="https://zelia.io/orientation"
      />
      <header className="orientation-topbar">
        <div className="topbar-row">
          <div className="topbar-lead">
            {canGoBack && (
              <button
                type="button"
                className="back-button"
                onClick={goBack}
                aria-label={advisorOpen ? 'Retour au bilan' : 'Revenir en arrière'}
                title={advisorOpen ? 'Retour au bilan' : 'Revenir en arrière'}
              >
                <PiArrowLeft aria-hidden="true" />
              </button>
            )}
            <img src="/static/images/logo-dark.png" alt="Zélia" />
          </div>
          <span className="flow-step-label">{stepLabel}</span>
        </div>
        {!loading && ['intro', 'questions', 'info'].includes(phase) && (
          <div className="flow-progress" role="progressbar" aria-label="Progression du questionnaire" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            {Array.from({ length: QUESTION_SEGMENTS }, (_, index) => {
              const fill = Math.min(100, Math.max(0, progress * QUESTION_SEGMENTS - index * 100))
              return <span className="flow-progress-segment" key={index} aria-hidden="true">
                <span className={`flow-progress-fill${fill === 100 ? ' is-complete' : ''}`} style={{ width: `${fill}%` }} />
              </span>
            })}
          </div>
        )}
      </header>
      {renderPhase()}
    </main>
  )
}
