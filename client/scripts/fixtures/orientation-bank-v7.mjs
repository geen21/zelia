import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AGREEMENT_LEVELS, UNKNOWN_ANSWER } from '../../src/lib/questionScale.js'

const sql = readFileSync(new URL('../../../server/database/migrate_questions_v7.sql', import.meta.url), 'utf8')
const statements = /^\s*\((8\d\d), '((?:[^']|'')+)',\s*'(\w+)', '(\w+)', '((?:[^']|'')+)', (?:'(\w+)', '((?:[^']|'')+)'|(NULL), NULL)\)/gm
export const questions = [...sql.matchAll(statements)].map(([, id, text, category, value, activity, alternative, oppositeActivity]) => ({
  id: Number(id), contenu: text.replaceAll("''", "'"), category,
  options: [
    ...AGREEMENT_LEVELS.map(({ label, level }) => ({
      label, level, value,
      alternative: alternative || null,
      activity: level >= 2
        ? activity.replaceAll("''", "'")
        : oppositeActivity?.replaceAll("''", "'") || null
    })),
    { label: UNKNOWN_ANSWER, level: null, value: null, alternative: null, activity: null }
  ]
}))
assert.equal(questions.length, 20, 'Expected the 20 requested v7 questions from the SQL migration')
