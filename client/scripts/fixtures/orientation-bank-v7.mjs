import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AGREEMENT_LEVELS, UNKNOWN_ANSWER } from '../../src/lib/questionScale.js'

const sql = readFileSync(new URL('../../../server/database/migrate_questions_v7.sql', import.meta.url), 'utf8')
const statements = /^\s*\((8\d\d), '((?:[^']|'')+)',\s*'(\w+)', '(\w+)', '((?:[^']|'')+)', (?:'(\w+)', '((?:[^']|'')+)'|(NULL), NULL)\)/gm
const displayedLevels = [
  AGREEMENT_LEVELS.find(({ level }) => level === 3),
  AGREEMENT_LEVELS.find(({ level }) => level === 2),
  null,
  AGREEMENT_LEVELS.find(({ level }) => level === 1),
  AGREEMENT_LEVELS.find(({ level }) => level === 0)
]
export const questions = [...sql.matchAll(statements)].map(([, id, text, category, value, activity, alternative, oppositeActivity]) => ({
  id: Number(id), contenu: text.replaceAll("''", "'"), category,
  options: displayedLevels.map((item) => item ? ({
      label: item.label,
      level: item.level,
      value,
      alternative: alternative || null,
      activity: item.level >= 2
        ? activity.replaceAll("''", "'")
        : oppositeActivity?.replaceAll("''", "'") || null
    }) : {
      label: UNKNOWN_ANSWER, level: null, value: null, alternative: null, activity: null
    })
}))
assert.equal(questions.length, 20, 'Expected the 20 requested v7 questions from the SQL migration')
