import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindConfig from '../tailwind.config.js'

const here = dirname(fileURLToPath(import.meta.url))
const sourceRoot = resolve(here, '../src')
const sourceExtensions = new Set(['.css', '.js', '.jsx', '.ts', '.tsx'])
const legacyColors = [
  '#c1ff72', '#b3ff5d', '#b8f566', '#f68fff', '#8cd3ff', '#f8c572',
  '#111827', '#1f2937', '#4b5563', '#6b7280', '#9ca3af', '#d1d5db',
  '#e5e7eb', '#f3f4f6', '#f9fafb', '#0ea5e9', '#0369a1', '#6366f1',
  '#be185d', '#e0f2fe', '#fce7f3', '#6a3a87'
]

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = await Promise.all(entries.map(async (entry) => {
    const path = resolve(directory, entry.name)
    return entry.isDirectory() ? sourceFiles(path) : (sourceExtensions.has(extname(entry.name)) ? [path] : [])
  }))
  return files.flat()
}

const colors = tailwindConfig.theme.extend.colors
assert.equal(tailwindConfig.theme.extend.fontFamily.sans[0], 'Bricolage Grotesque')
assert.equal(colors.ink, '#141414')
assert.equal(colors.cream, '#fbf8f3')
assert.equal(colors.lilac, '#e9dcff')
assert.equal(colors.lime.DEFAULT, '#d6fb8c')
assert.equal(colors.pink.DEFAULT, '#f7c6ee')
assert.equal(colors.violet.DEFAULT, '#7c3aed')
assert.equal(colors.black, colors.ink)
assert.equal(colors.gray[50], colors.cream)
assert.equal(colors.gray[100], colors.soft)
assert.equal(colors.gray[500], '#6b6660')
assert.equal(colors.gray[900], colors.ink)

const problems = []
for (const path of await sourceFiles(sourceRoot)) {
  const source = await readFile(path, 'utf8')
  if (source.includes('Nunito')) problems.push(`${path}: legacy font`)
  for (const color of legacyColors) {
    if (source.toLowerCase().includes(color)) problems.push(`${path}: ${color}`)
  }
  if (/(?:bg|text|border|ring|from|to|via)-\[#(?:[0-9a-f]{3,8})\]/iu.test(source)) {
    problems.push(`${path}: arbitrary Tailwind color`)
  }
}

assert.deepEqual(problems, [], 'Legacy colors must come from the landing palette tokens')
console.log('Unified palette verified: landing tokens are the only brand, neutral and Tailwind accent source.')
