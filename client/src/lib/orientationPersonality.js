export const PERSONALITY_SECTION_TITLES = [
  'Ce qui te motive',
  'Ta façon d’apprendre',
  'Ton environnement de travail',
  'Des pistes à essayer'
]

export function readPersonalitySummary(value) {
  const lines = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\r?\n/) : []
  return lines.filter((line) => typeof line === 'string')
    .map((line) => line.trim().replace(/^(?:[-•]|\d+[.)])\s+/, ''))
    .filter(Boolean)
}

export function readPersonalitySections(value) {
  if (typeof value !== 'string' || !value.trim()) return []
  const parts = value.split(/^##[ \t]+([^\r\n]+)\r?$/m)
  if (parts[0].trim() || parts.length !== PERSONALITY_SECTION_TITLES.length * 2 + 1) return []
  const sections = PERSONALITY_SECTION_TITLES.map((title, index) => {
    const heading = parts[index * 2 + 1].trim()
    const paragraphs = parts[index * 2 + 2].trim().split(/\r?\n[ \t]*\r?\n/).map((text) => text.trim()).filter(Boolean)
    return heading === title && paragraphs.length ? { title, paragraphs } : null
  })
  return sections.every(Boolean) ? sections : []
}

export function splitPersonalityParagraphs(value) {
  if (typeof value !== 'string' || !value.trim()) return []
  const paragraphs = value.trim().split(/\r?\n[ \t]*\r?\n/).map((part) => part.trim()).filter(Boolean)
  if (paragraphs.length > 1) return paragraphs
  const sentences = value.trim().split(/(?<=[.!?])\s+(?=[A-ZÀ-ÖØ-Þ])/u)
  return Array.from({ length: Math.ceil(sentences.length / 3) }, (_, index) => sentences.slice(index * 3, index * 3 + 3).join(' '))
}
