import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import apiClient, { usersAPI } from '../../lib/api'
import { buildAvatarFromProfile } from '../../lib/avatar'
import { XP_PER_LEVEL, levelUp } from '../../lib/progression'
import { supabase } from '../../lib/supabase'
import { FaScaleBalanced, FaTrophy } from 'react-icons/fa6'

function useTypewriter(message, durationMs) {
  const [text, setText] = useState('')
  const [done, setDone] = useState(false)
  const intervalRef = useRef(null)
  const timeoutRef = useRef(null)

  useEffect(() => {
    const full = message || ''
    setText('')
    setDone(false)
    let i = 0
    const step = Math.max(15, Math.floor((durationMs || 1500) / Math.max(1, full.length)))
    intervalRef.current = setInterval(() => {
      i += 1
      setText(full.slice(0, i))
      if (i >= full.length) clearInterval(intervalRef.current)
    }, step)
    timeoutRef.current = setTimeout(() => {
      clearInterval(intervalRef.current)
      setText(full)
      setDone(true)
    }, Math.max(durationMs || 1500, (full.length + 1) * step))

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
      if (timeoutRef.current) clearTimeout(timeoutRef.current)
    }
  }, [message, durationMs])

  const skip = () => {
    if (intervalRef.current) clearInterval(intervalRef.current)
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    setText(message || '')
    setDone(true)
  }

  return { text, done, skip }
}

function sanitizeText(raw) {
  if (!raw) return ''
  return String(raw)
    .replace(/```(?:\w+)?\s*([\s\S]*?)```/g, '$1')
    .replace(/\*\*/g, '')
    .trim()
}

function parsePoints(raw) {
  const cleaned = sanitizeText(raw)
    .replace(/\r/g, '')
    .replace(/(?:points\s+)?n[ée]gatifs?\s*[:：-]?/gi, '\nNEGATIFS:\n')
    .replace(/(?:points\s+)?positifs?\s*[:：-]?/gi, '\nPOSITIFS:\n')
    .replace(/\s+[•*]\s+/g, '\n- ')
    .replace(/\s+-\s+/g, '\n- ')
    .replace(/\s+(\d+[.)])\s+/g, '\n$1 ')
  const lines = cleaned
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)

  const neg = []
  const pos = []
  let section = ''

  const pushItem = (target, value) => {
    const item = String(value || '')
      .replace(/^[-•*\d.)\s]+/, '')
      .replace(/^[:：-]+\s*/, '')
      .trim()
    if (item && !/^(negatifs?|n[ée]gatifs?|positifs?)\s*:?$/i.test(item)) {
      target.push(item)
    }
  }

  for (const line of lines) {
    const lower = line.toLowerCase()
    if (lower.includes('negatif') || lower.includes('négatif')) {
      section = 'neg'
      const inline = line.replace(/.*(?:negatif|négatif)s?\s*[:：-]?/i, '').trim()
      if (inline) pushItem(neg, inline)
      continue
    }
    if (lower.includes('positif') || lower.includes('positive') || lower.includes('positifs') || lower.includes('positives')) {
      section = 'pos'
      const inline = line.replace(/.*positif(?:s|ves|ve)?\s*[:：-]?/i, '').trim()
      if (inline) pushItem(pos, inline)
      continue
    }
    if (section === 'neg') pushItem(neg, line)
    else if (section === 'pos') pushItem(pos, line)
  }

  if (neg.length >= 3 && pos.length >= 3) {
    return { negatives: neg.slice(0, 3), positives: pos.slice(0, 3) }
  }

  const bulletItems = lines
    .filter(line => /^[-•*\d.)\s]+/.test(line))
    .map(line => line.replace(/^[-•*\d.)\s]+/, '').trim())
    .filter(Boolean)

  if (bulletItems.length >= 6) {
    return { negatives: bulletItems.slice(0, 3), positives: bulletItems.slice(3, 6) }
  }

  const fallback = lines.filter(l => !/negatif|négatif|positif|positifs|positive|positives/i.test(l))
  return {
    negatives: fallback.slice(0, 3),
    positives: fallback.slice(3, 6)
  }
}

function buildFallbackPoints(jobTitle) {
  const title = String(jobTitle || 'ce métier').trim() || 'ce métier'
  return {
    negatives: [
      `Des périodes de pression quand les demandes autour de ${title} s'accumulent.`,
      'Des tâches répétitives ou administratives peuvent prendre de la place.',
      'Il faut accepter de continuer à apprendre quand le métier évolue.'
    ],
    positives: [
      `Un quotidien concret où tu vois mieux l'impact de ton travail en ${title}.`,
      'Des compétences transférables qui peuvent ouvrir plusieurs portes.',
      'Une progression possible avec l’expérience, les projets et les spécialisations.'
    ]
  }
}

function completePoints(parsed, jobTitle) {
  const fallback = buildFallbackPoints(jobTitle)
  const fill = (items, fallbackItems) => {
    const values = Array.isArray(items) ? items.filter(Boolean) : []
    for (const item of fallbackItems) {
      if (values.length >= 3) break
      values.push(item)
    }
    return values.slice(0, 3)
  }

  return {
    negatives: fill(parsed?.negatives, fallback.negatives),
    positives: fill(parsed?.positives, fallback.positives)
  }
}

function normalizeJobSuggestions(profile, rawRecommendations) {
  const homePreference = (profile?.home_preference || '').trim()
  const isQuestionnaire = homePreference.toLowerCase() === 'questionnaire'

  if (!isQuestionnaire && homePreference) {
    return [homePreference]
  }

  let list = rawRecommendations
  if (typeof list === 'string') {
    try { list = JSON.parse(list) } catch { list = [] }
  }

  if (!Array.isArray(list)) return []

  return [...new Set(
    list
      .map((item) => {
        if (typeof item === 'string') return item.trim()
        return (item?.title || item?.intitule || '').trim()
      })
      .filter(Boolean)
  )].slice(0, 6)
}

export default function Niveau15() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [profile, setProfile] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState('')
  const [jobFromResults, setJobFromResults] = useState('')
  const [jobSuggestions, setJobSuggestions] = useState([])

  const [step, setStep] = useState(0)
  const [jobInput, setJobInput] = useState('')

  const [negatives, setNegatives] = useState([])
  const [positives, setPositives] = useState([])
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState('')
  const [showSuccess, setShowSuccess] = useState(false)
  const [finishing, setFinishing] = useState(false)

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) {
          navigate('/login')
          return
        }

        const pRes = await usersAPI.getProfile().catch(() => null)
        if (!mounted) return
        const prof = pRes?.data?.profile || pRes?.data || null
        setProfile(prof)
        setAvatarUrl(buildAvatarFromProfile(prof, user.id))

        // Fetch job_recommendations from user_results
        // For users with home_preference = 'questionnaire', use inscription results
        try {
          const homePreference = prof?.home_preference || ''
          const isQuestionnaire = homePreference.toLowerCase() === 'questionnaire'
          
          let query = supabase
            .from('user_results')
            .select('job_recommendations, questionnaire_type')
            .eq('user_id', user.id)
          
          if (isQuestionnaire) {
            query = query.eq('questionnaire_type', 'inscription')
          }
          
          const { data: userResultsData } = await query
            .order('created_at', { ascending: false })
            .limit(1)
            .single()
          
          if (userResultsData?.job_recommendations) {
            let list = userResultsData.job_recommendations
            if (typeof list === 'string') {
              try { list = JSON.parse(list) } catch {}
            }
            if (Array.isArray(list) && list.length > 0) {
              const title = list[0]?.title || list[0]?.intitule || (typeof list[0] === 'string' ? list[0] : '')
              setJobFromResults(title || '')
            }
            setJobSuggestions(normalizeJobSuggestions(prof, userResultsData?.job_recommendations))
          }
        } catch (e) {
          console.warn('Failed to fetch job_recommendations from user_results', e)
        }
      } catch (e) {
        console.error('Niveau15 load error', e)
        if (!mounted) return
        setError('Erreur de chargement')
      } finally {
        if (mounted) setLoading(false)
      }
    })()
    return () => { mounted = false }
  }, [navigate])

  const suggestedJob = useMemo(() => {
    const pref = (profile?.home_preference || '').trim()
    if (pref && pref.toLowerCase() !== 'questionnaire') return pref
    return (jobFromResults || '').trim()
  }, [profile, jobFromResults])

  const dialogue = useMemo(() => ([
    { type: 'text', text: "Ça n'est jamais tout blanc ou tout noir, il y a des points positifs et négatifs dans chaque métier", durationMs: 2600 },
    { type: 'text', text: "Tu as parfois tendance à retenir seulement le positif, alors je te propose de voir ensemble les bons et les mauvais côtés d’un métier donné", durationMs: 3000 },
    { type: 'text', text: "Je vais te lister les 3 points les plus négatifs et les 3 points les plus positifs pour chaque métier", durationMs: 2600 },
    { type: 'text', text: "Choisis un métier et je t'affiche les points !", durationMs: 1500 }
  ]), [])

  const current = dialogue[Math.min(step, dialogue.length - 1)]
  const { text: typed, done: typedDone, skip } = useTypewriter(current?.text || '', current?.durationMs || 1500)
  const isLastDialogueStep = step >= dialogue.length - 1

  const onNext = () => {
    if (!typedDone) {
      skip()
      return
    }
    setStep((prev) => Math.min(prev + 1, dialogue.length - 1))
  }

  const effectiveJob = jobInput.trim()

  const generatePoints = async () => {
    const jobTitle = effectiveJob
    if (!jobTitle) return
    setGenerating(true)
    setGenerateError('')
    setNegatives([])
    setPositives([])
    try {
      const message =
        `Pour le métier suivant : "${jobTitle}", donne uniquement :\n` +
        `NEGATIFS:\n- ... (3 points négatifs, courts)\n` +
        `POSITIFS:\n- ... (3 points positifs, courts)\n` +
        `Contraintes STRICTES :\n` +
        `- Réponds uniquement avec ces deux sections et des listes à puces.\n` +
        `- 3 points maximum par section.\n` +
        `- Aucune phrase d'introduction ou conclusion.`

      const requestPoints = async (extraInstruction = '') => {
        const fullMessage = extraInstruction ? `${message}\n${extraInstruction}` : message
        const resp = await apiClient.post('/chat/ai', {
          mode: 'advisor',
          advisorType: 'points-metier',
          message: fullMessage,
          history: []
        })
        return sanitizeText(resp?.data?.reply || '')
      }

      let reply = await requestPoints()
      if (!reply) throw new Error('Réponse IA vide')
      let parsed = parsePoints(reply)
      if ((parsed.negatives || []).length < 3 || (parsed.positives || []).length < 3) {
        try {
          reply = await requestPoints('Réponse ultra courte obligatoire: exactement 6 puces au total, 3 sous NEGATIFS puis 3 sous POSITIFS. Chaque puce doit faire moins de 12 mots.')
          const retryParsed = parsePoints(reply)
          if ((retryParsed.negatives || []).length > 0 || (retryParsed.positives || []).length > 0) {
            parsed = retryParsed
          }
        } catch (retryError) {
          console.warn('Niveau15 retry generation failed', retryError)
        }
      }
      const completed = completePoints(parsed, jobTitle)
      setNegatives(completed.negatives)
      setPositives(completed.positives)
    } catch (e) {
      console.error('Niveau15 generation error', e)
      const fallback = buildFallbackPoints(jobTitle)
      setNegatives(fallback.negatives)
      setPositives(fallback.positives)
    } finally {
      setGenerating(false)
    }
  }

  const finishLevel = async () => {
    if (finishing) return
    setFinishing(true)
    try {
      // Sauvegarder les points positifs et négatifs
      if (positives.length > 0 || negatives.length > 0) {
        await usersAPI.saveExtraInfo([
          {
            question_id: 'niveau15_positives',
            question_text: 'Points positifs identifiés',
            answer_text: positives.slice(0, 5).join(' | ') || 'Aucun'
          },
          {
            question_id: 'niveau15_negatives',
            question_text: 'Points à améliorer identifiés',
            answer_text: negatives.slice(0, 5).join(' | ') || 'Aucun'
          }
        ])
      }
      await levelUp({ minLevel: 5, xpReward: XP_PER_LEVEL }) // New level 4 → advances to 5
      setShowSuccess(true)
    } catch (e) {
      console.warn('Progression update failed (non-blocking):', e)
    } finally {
      setFinishing(false)
    }
  }

  if (loading) {
    return (
      <div className="p-6 text-center">
        <div className="inline-block w-6 h-6 border-2 border-black border-t-transparent rounded-full animate-spin" />
        <p className="mt-2 text-text-secondary">Chargement…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-6">
        <div className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-lg">{error}</div>
      </div>
    )
  }

  return (
    <div className="p-2 md:p-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Left: Avatar + Dialogue */}
        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-card">
          <div className="flex flex-col md:flex-row items-center md:items-start gap-6">
            <img
              src={avatarUrl}
              alt="Avatar"
              className="w-28 h-28 sm:w-36 sm:h-36 md:w-44 md:h-44 lg:w-52 lg:h-52 rounded-2xl border border-gray-100 shadow-sm object-contain bg-white mx-auto md:mx-0"
            />
            <div className="flex-1 w-full">
              <div className="relative bg-black text-white rounded-2xl p-4 md:p-5 w-full">
                <div className="text-base md:text-lg leading-relaxed whitespace-pre-wrap min-h-[3.5rem]">
                  {typed}
                </div>
                <div className="absolute -left-2 top-6 w-0 h-0 border-t-8 border-b-8 border-r-8 border-t-transparent border-b-transparent border-r-black" />
              </div>

              {!isLastDialogueStep && (
                <button
                  type="button"
                  onClick={onNext}
                  className="mt-4 px-4 py-2 rounded-lg bg-[#c1ff72] text-black border border-gray-200"
                >
                  {typedDone ? 'Suivant' : 'Passer'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Results */}
        <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-card">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 bg-black rounded-full flex items-center justify-center text-white"><FaScaleBalanced className="w-5 h-5" /></div>
            <h2 className="text-xl font-bold">Points positifs / négatifs</h2>
          </div>

          <div className="mb-4">
            <div className="space-y-2">
              <label className="text-sm text-text-secondary">Métier souhaité</label>

              {jobSuggestions.length > 0 && !jobInput.trim() && (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Suggestions basées sur ton profil
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {jobSuggestions.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => {
                          setJobInput(suggestion)
                          setNegatives([])
                          setPositives([])
                          setGenerateError('')
                        }}
                        disabled={generating}
                        className="rounded-full border border-gray-200 bg-white px-3 py-1 text-sm font-medium text-gray-700 transition hover:border-black hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <input
                type="text"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 outline-none"
                placeholder="Ex: Développeur web"
                value={jobInput}
                onChange={(e) => setJobInput(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 items-center mb-4">
            <button
              type="button"
              onClick={generatePoints}
              disabled={generating || !effectiveJob}
              className="px-4 py-2 rounded-lg bg-[#c1ff72] text-black border border-gray-200 disabled:opacity-50"
            >
              {generating ? 'Génération...' : 'Afficher les points'}
            </button>
            {negatives.length > 0 && positives.length > 0 && (
              <button
                type="button"
                onClick={finishLevel}
                disabled={finishing}
                className="px-4 py-2 rounded-lg bg-black text-white border border-black disabled:opacity-50"
              >
                {finishing ? 'Validation...' : 'Continuer'}
              </button>
            )}
          </div>

          {generateError && (
            <div className="mb-4 bg-red-50 border border-red-200 text-red-800 p-3 rounded-lg">{generateError}</div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-red-50 border border-red-200 rounded-xl p-4">
              <div className="font-semibold text-red-800 mb-2">Points négatifs</div>
              {negatives.length ? (
                <ul className="list-disc pl-5 space-y-1 text-sm text-red-900">
                  {negatives.map((item, idx) => (
                    <li key={`neg-${idx}`}>{item}</li>
                  ))}
                </ul>
              ) : (
                <div className="text-sm text-red-700">Aucun point négatif affiché.</div>
              )}
            </div>
            <div className="bg-green-50 border border-green-200 rounded-xl p-4">
              <div className="font-semibold text-green-800 mb-2">Points positifs</div>
              {positives.length ? (
                <ul className="list-disc pl-5 space-y-1 text-sm text-green-900">
                  {positives.map((item, idx) => (
                    <li key={`pos-${idx}`}>{item}</li>
                  ))}
                </ul>
              ) : (
                <div className="text-sm text-green-700">Aucun point positif affiché.</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {showSuccess && !pathname.includes('/outils') && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="relative bg-white border border-gray-200 rounded-2xl p-8 shadow-2xl text-center max-w-md w-11/12">
            <div className="absolute -top-5 left-1/2 -translate-x-1/2 w-10 h-10 bg-[#c1ff72] rounded-full flex items-center justify-center shadow-md animate-bounce"><FaTrophy className="w-5 h-5 text-yellow-600" /></div>
            <h3 className="text-2xl font-extrabold mb-2">Module terminé !</h3>
            <p className="text-text-secondary mb-4">Tu as identifié les bons et mauvais côtés du métier.</p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button onClick={() => navigate('/app/activites')} className="px-4 py-2 rounded-lg bg-white text-gray-900 border border-gray-200">Retour aux activités</button>
              <button onClick={() => navigate('/app/niveau/5')} className="px-4 py-2 rounded-lg bg-[#c1ff72] text-black border border-gray-200">Continuer</button>
            </div>
            {/* Subtle confetti dots */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute w-2 h-2 bg-pink-400 rounded-full left-6 top-8 animate-ping" />
              <div className="absolute w-2 h-2 bg-yellow-400 rounded-full right-8 top-10 animate-ping" />
              <div className="absolute w-2 h-2 bg-blue-400 rounded-full left-10 bottom-8 animate-ping" />
              <div className="absolute w-2 h-2 bg-green-400 rounded-full right-6 bottom-10 animate-ping" />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}