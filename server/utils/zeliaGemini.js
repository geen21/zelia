const DEFAULT_MODEL = 'gemini-2.5-flash'
const HYDROGEN = 'gemini-4-hydrogen'

export function zeliaGeminiModel() {
  const model = process.env.ZELIA_GEMINI_MODEL?.trim() || DEFAULT_MODEL
  if (![DEFAULT_MODEL, HYDROGEN].includes(model)) throw new Error('Unsupported ZELIA_GEMINI_MODEL')
  return model
}

export function requestZeliaGemini(apiKey, payload, { signal } = {}) {
  const model = zeliaGeminiModel()
  const body = model === HYDROGEN ? {
    ...payload,
    generationConfig: { ...payload.generationConfig, thinkingConfig: { thinkingLevel: 'low' } }
  } : payload
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal,
    body: JSON.stringify(body)
  })
}

export function zeliaGeminiText(payload, separator = '\n') {
  const candidate = payload?.candidates?.[0]
  if (candidate?.finishReason === 'MAX_TOKENS' || !Array.isArray(candidate?.content?.parts)) return ''
  return candidate.content.parts
    .filter((part) => part?.thought !== true && typeof part?.text === 'string')
    .map(({ text }) => text)
    .join(separator)
    .trim()
}
