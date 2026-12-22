// API client utilities for the Zelia application
import axios from 'axios'
import { supabase } from './supabase'
import { SCHOOL_SHARING_VERSION } from './schoolSharing'
import { buildToolModeResponse, isStandaloneToolRoute } from './toolMode'
import { ORIENTATION_BANK_TYPE, ORIENTATION_QUESTION_LIMIT } from './orientationBank.js'

const DEFAULT_API_BASE = typeof window !== 'undefined' && window.location?.origin
  ? `${window.location.origin.replace(/\/$/, '')}/api`
  : 'http://localhost:3001/api'

function resolveApiBaseUrl() {
  const raw = (import.meta.env.VITE_API_URL || '').trim()
  if (!raw) return DEFAULT_API_BASE
  try {
    const parsed = new URL(raw)
    const normalized = parsed.toString().replace(/\/$/, '')
    return normalized
  } catch (error) {
    console.warn(`[api] Invalid VITE_API_URL "${raw}" – falling back to ${DEFAULT_API_BASE}.`, error)
    return DEFAULT_API_BASE
  }
}

export const API_BASE_URL = resolveApiBaseUrl()

// Create axios instance with default configuration
const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
})

// Add auth token to requests if available
apiClient.interceptors.request.use(
  async (config) => {
    // Always try to use the freshest Supabase access token
    try {
      const { data } = await supabase.auth.getSession()
      const liveToken = data?.session?.access_token
      const fallbackToken = localStorage.getItem('supabase_auth_token') || localStorage.getItem('token')
      const token = liveToken || fallbackToken
      if (token) {
        config.headers = config.headers || {}
        if (!config.headers.Authorization) {
          config.headers.Authorization = `Bearer ${token}`
        }
      }
    } catch {
      // ignore and fall back to any stored token
      const token = localStorage.getItem('supabase_auth_token') || localStorage.getItem('token')
      if (token) {
        config.headers = config.headers || {}
        if (!config.headers.Authorization) {
          config.headers.Authorization = `Bearer ${token}`
        }
      }
    }
    return config
  },
  (error) => Promise.reject(error)
)

// Handle response errors globally
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Clear auth token on unauthorized
      localStorage.removeItem('supabase_auth_token')
      // Redirect to login or refresh token
    }
    return Promise.reject(error)
  }
)

// Auth API
export const authAPI = {
  register: (userData) => apiClient.post('/auth/register', userData),
  login: (credentials) => apiClient.post('/auth/login', credentials),
  logout: () => apiClient.post('/auth/logout'),
  resetPassword: (email) => apiClient.post('/auth/reset-password', { email }),
  refreshToken: (refreshToken) => apiClient.post('/auth/refresh', { refreshToken }),
}

export const orientationCallbackAPI = {
  get: (options) => apiClient.get('/orientation/callback', options),
  book: (slotId, phone) => apiClient.post('/orientation/callback', { slotId, phone }),
  calendar: (id) => apiClient.get(`/orientation/callback/${id}/calendar.ics`, { responseType: 'blob' })
}

// Users API
export const usersAPI = {
  getSchoolSharing: () => apiClient.get('/users/school-sharing'),
  setSchoolSharing: (payload) => apiClient.post('/users/school-sharing', payload),
  setSchoolBlock: (companyId, blocked) => apiClient.post(`/users/school-sharing/${companyId}`, { blocked }),
  getProfile: (config) => apiClient.get('/users/profile', config),
  updateProfile: (profileData, config) => apiClient.put('/users/profile', profileData, config),
  getCurrentUser: () => apiClient.get('/users/me'),
  // NOTE: always persisted for real (even on standalone /app/outils/* routes) —
  // the dashboard progress checklist (ConversationalHome) reads these entries
  // back via getExtraInfo() to know which tools are completed, so silently
  // no-op'ing this on tool routes made the progress bar never move.
  saveExtraInfo: (entries, config) => apiClient.post('/users/profile/extra-info', { entries }, config),
  saveOrientationRecommendations: (attemptId, candidates) => apiClient.put('/users/orientation-recommendations', { attemptId, candidates }),
  saveOrientationLikes: (candidates) => apiClient.put('/users/orientation-selection', { candidates }, { timeout: 15000 }),
  saveOrientationSelection: (candidates) => apiClient.post('/users/orientation-selection', { candidates }),
  getExtraInfo: (config) => apiClient.get('/users/profile/extra-info', config),
  saveNotes: (notes) => isStandaloneToolRoute()
    ? buildToolModeResponse({ notes: Array.isArray(notes) ? notes : [] })
    : apiClient.post('/users/profile/notes', { notes }),
  getNotes: () => apiClient.get('/users/profile/notes'),
  saveFields: (fields) => isStandaloneToolRoute()
    ? buildToolModeResponse({ fields: Array.isArray(fields) ? fields : [] })
    : apiClient.post('/users/profile/fields', { fields }),
  getFields: () => apiClient.get('/users/profile/fields'),
  saveSchools: (schools, contactAccepted) => isStandaloneToolRoute()
    ? buildToolModeResponse({ schools: Array.isArray(schools) ? schools : [], contactAccepted })
    : apiClient.post('/users/profile/schools', { schools, contactAccepted }),
  getSchools: () => apiClient.get('/users/profile/schools'),
}

// Activities API
export const activitiesAPI = {
  getAll: (params = {}) => apiClient.get('/activities', { params }),
  getById: (id) => apiClient.get(`/activities/${id}`),
  create: (activityData) => apiClient.post('/activities', activityData),
  update: (id, activityData) => apiClient.put(`/activities/${id}`, activityData),
  delete: (id) => apiClient.delete(`/activities/${id}`),
}

// Jobs API
export const jobsAPI = {
  getAll: (params = {}) => apiClient.get('/jobs', { params }),
  getById: (id) => apiClient.get(`/jobs/${id}`),
  create: (jobData) => apiClient.post('/jobs', jobData),
  update: (id, jobData) => apiClient.put(`/jobs/${id}`, jobData),
  delete: (id) => apiClient.delete(`/jobs/${id}`),
}

// Formations API
export const formationsAPI = {
  getAll: (params = {}) => apiClient.get('/formations', { params }),
  getById: (id) => apiClient.get(`/formations/${id}`),
  create: (formationData) => apiClient.post('/formations', formationData),
  update: (id, formationData) => apiClient.put(`/formations/${id}`, formationData),
  delete: (id) => apiClient.delete(`/formations/${id}`),
  infoRecipient: (id, options) => apiClient.get(`/formations/${id}/request-info`, options),
  requestInfo: (id, payload = {}) => apiClient.post(`/formations/${id}/request-info`, payload),
}

// Questionnaires API
export const questionnairesAPI = {
  getById: (id) => apiClient.get(`/questionnaires/${id}`),
  submitResponse: (id, responses) => apiClient.post(`/questionnaires/${id}/responses`, { responses }),
  getUserResponses: (id) => apiClient.get(`/questionnaires/${id}/responses`),
  getAllUserResponses: (params = {}) => apiClient.get('/questionnaires/user/responses', { params }),
}

// Analysis API
export const analysisAPI = {
  getMyResults: () => apiClient.get('/analysis/my-results'),
  evaluateJob: ({ job, context }) => apiClient.post('/analysis/level7/evaluate-job', { job, context }),
  getLevel10Bilan: () => apiClient.get('/analysis/level10/bilan'),
  saveShareImage: ({ dataUrl, questionnaireType = 'mbti', metadata }) =>
    apiClient.post('/analysis/share-image', {
      image: dataUrl,
      questionnaireType,
      metadata
    }),
  saveSharePdf: ({ dataUrl, documentType = 'cv', metadata }) =>
    apiClient.post('/analysis/share-pdf', {
      pdf: dataUrl,
      documentType,
      metadata
    })
}

export const orientationAPI = {
  getInitialQuestions: (limit = ORIENTATION_QUESTION_LIMIT) => apiClient.get('/questionnaire/questions', {
    params: { type: ORIENTATION_BANK_TYPE, limit }
  }),
  submitInitialAnswers: (answers, attemptId, expectedUserId) => apiClient.post('/questionnaire/submit', {
    answers,
    attemptId,
    expectedUserId,
    questionnaireType: 'inscription'
  }, { timeout: 15000 }),
  generateInitialAnalysis: (payload = {}) => apiClient.post('/analysis/generate-analysis', payload, { timeout: 65000 }),
  getResults: (params = {}) => apiClient.get('/analysis/my-results', {
    headers: { 'Cache-Control': 'no-cache' },
    timeout: 10000,
    params: { _: Date.now(), ...params }
  }),
  searchFormations: (params = {}, { signal } = {}) => apiClient.get('/catalog/formations/search', { params, signal }),
  searchMetiers: (params = {}) => apiClient.get('/catalog/metiers/search', { params }),
  getMatchedSchools: () => apiClient.get('/ecoles/matched'),
  getPartnerSchools: () => apiClient.get('/ecoles/partenaires'),
  getCurrentUser: () => apiClient.get('/users/me', { timeout: 10000 })
}

export default apiClient

// Chat API
export const chatAPI = {
  getMessages: (params = {}) => apiClient.get('/chat/messages', { params }),
  getMessageById: (id) => apiClient.get(`/chat/messages/${id}`),
  sendMessage: (content) => apiClient.post('/chat/message', { content }),
  clearMyMessages: () => apiClient.delete('/chat/messages/me'),
  getPersonaQuota: (persona) => apiClient.get('/chat/ai/quota', { params: { persona } }),
  aiChat: (payload = {}, config = {}) => apiClient.post('/chat/ai', payload, config)
}

// Letter API
export const letterAPI = {
  suggest: ({ q, type }) => apiClient.get('/letter/suggest', { params: { q, type } }),
  generate: ({ selection, style, emploi_selection, formation_selection }) => apiClient.post('/letter/generate', { selection, style, emploi_selection, formation_selection })
}

export const progressionAPI = {
  get: async () => {
    const { data: sessionData } = await supabase.auth.getUser()
    const userId = sessionData?.user?.id
    if (!userId) throw new Error('No user')
    return apiClient.get(`/progression/${userId}`)
  },
  update: async ({ level, xp, quests, perks }) => {
    if (isStandaloneToolRoute()) {
      return buildToolModeResponse({ level, xp, quests, perks })
    }
    const { data: sessionData } = await supabase.auth.getUser()
    const userId = sessionData?.user?.id
    if (!userId) throw new Error('No user')
    return apiClient.post(`/progression/${userId}`, { level, xp, quests, perks })
  }
}

export const paymentsAPI = {
  getConfig: () => apiClient.get('/payments/config'),
  createCheckout: (payload = {}) => apiClient.post('/payments/checkout', payload),
  verifySession: (sessionId) => apiClient.post('/payments/verify', { sessionId })
}

export const parentTrainingAPI = {
  getConfig: () => apiClient.get('/payments/parent-training/config'),
  checkout: (payload = {}) => apiClient.post('/payments/parent-training/checkout', payload),
  verifySession: (sessionId) => apiClient.post('/payments/parent-training/verify', { sessionId })
}

export const parentKitAPI = {
  submitLead: (payload = {}) => apiClient.post('/parents/kit/leads', payload)
}

export const shareAPI = {
  sendResults: (payload = {}) => apiClient.post('/share/results', payload)
}

export const supportAPI = {
  reportBug: ({ title, description, location, userAgent, email }) =>
    apiClient.post('/support/bug', { title, description, location, userAgent, email })
}

export const waitlistAPI = {
  join: (payload = {}) => apiClient.post('/waitlist', payload),
  getMyEntry: () => apiClient.get('/waitlist/me')
}

export const ecolesAPI = {
  partenaires: () => apiClient.get('/ecoles/partenaires'),
  directory: () => apiClient.get('/ecoles/liste-partenaires'),
  formation: (id) => apiClient.get(`/ecoles/partenaires/${id}`),
  infoRecipient: (id, options) => apiClient.get(`/ecoles/partenaires/${id}/request-info`, options),
  requestInfo: (id, payload) => apiClient.post(`/ecoles/partenaires/${id}/request-info`, payload),
  matched: (config) => apiClient.get('/ecoles/matched', config),
  submit: (formationId) => apiClient.post('/ecoles/submit', { formation_id: formationId, sharingVersion: SCHOOL_SHARING_VERSION }),
  mySubmissions: () => apiClient.get('/ecoles/my-submissions')
}
