const KEY = 'orientation_attempt'

export function readOrientationAttempt() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null } catch { return null }
}

export function forgetOrientationAttempt() {
  localStorage.removeItem(KEY)
}

export function beginOrientationAttempt(version) {
  const begin = () => {
    const stored = readOrientationAttempt()
    if (stored?.version === version && stored.id) return stored
    const attempt = { id: crypto.randomUUID(), version, status: 'draft' }
    localStorage.setItem(KEY, JSON.stringify(attempt))
    return attempt
  }
  return navigator.locks ? navigator.locks.request(KEY, begin) : begin()
}

export function updateOrientationAttempt(attempt, patch) {
  const latest = readOrientationAttempt()
  if (!latest || latest.id !== attempt.id || (latest.userId && patch.userId && latest.userId !== patch.userId)) {
    throw attemptError('ORIENTATION_ATTEMPT_SUPERSEDED')
  }
  const next = { ...latest, ...patch }
  // Another tab may already have confirmed the write while this request was in flight.
  if (latest.status === 'saved' || (latest.status === 'submitted' && next.status === 'submitting')) next.status = latest.status
  localStorage.setItem(KEY, JSON.stringify(next))
  return next
}

export function attemptError(code) {
  return Object.assign(new Error('Orientation attempt unavailable'), { code })
}

export function isSavedAnalysis(data) {
  return Boolean(typeof data?.personalityAnalysis === 'string' && data.personalityAnalysis.trim() &&
    typeof data.skillsAssessment === 'string' && data.skillsAssessment.trim() &&
    Array.isArray(data.jobRecommendations) && Array.isArray(data.studyRecommendations))
}

export async function readAttempt(api, id, first = null) {
  // A generation has a 45s provider budget and a 70s database lease, including
  // validation and persistence. Poll only while the server confirms ownership.
  const deadline = Date.now() + 75000
  let data = first
  while (true) {
    if (!data) {
      try { data = (await api.getResults({ attemptId: id, optional: true })).data } catch (error) {
        if ([401, 403].includes(error.response?.status)) throw error
        throw attemptError('ORIENTATION_STATUS_UNAVAILABLE')
      }
    }
    if (data?.attempt?.status === 'missing') return data
    if (data?.attempt?.id !== id) throw attemptError('ORIENTATION_STATUS_UNAVAILABLE')
    if (data.attempt.status !== 'generating') return data
    if (Date.now() >= deadline) throw attemptError('ORIENTATION_STATUS_UNAVAILABLE')
    await new Promise((resolve) => setTimeout(resolve, 900))
    data = null
  }
}

export async function generateAndConfirm(api, id, orientationProfile, expectedUserId, beforeIncompleteRetry) {
  let failure
  try {
    const { data } = await api.generateInitialAnalysis({ attemptId: id, orientationProfile, expectedUserId })
    if (data?.attempt?.id === id && data.attempt.status === 'saved' && isSavedAnalysis(data.analysis)) return data.analysis
  } catch (error) {
    if ([401, 403].includes(error.response?.status)) throw error
    failure = error
  }
  // Includes a lost POST acknowledgement, a concurrent request (202), or a
  // malformed response. An unrelated or legacy result is never a fallback.
  const data = await readAttempt(api, id)
  if (data.attempt.status === 'saved' && isSavedAnalysis(data.results?.inscriptionResults)) return data.results.inscriptionResults
  if (data.attempt.status === 'superseded') throw attemptError('ORIENTATION_ATTEMPT_SUPERSEDED')
  if (beforeIncompleteRetry && data.attempt.status === 'failed' && data.attempt.code === 'ORIENTATION_ANALYSIS_INCOMPLETE') {
    await beforeIncompleteRetry()
    console.warn('Retrying incomplete orientation analysis', { attemptId: id })
    return generateAndConfirm(api, id, orientationProfile, expectedUserId)
  }
  throw failure || attemptError(data.attempt.code || 'ORIENTATION_ANALYSIS_UNAVAILABLE')
}
