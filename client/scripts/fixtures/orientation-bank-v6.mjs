import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { AGREEMENT_LEVELS } from '../../src/lib/questionScale.js'

// Use the shipped French copy in browser layout tests without a live API/database.
const sql = readFileSync(new URL('../../../server/database/migrate_questions_v6.sql', import.meta.url), 'utf8')
const decisions = /^\s*\((7\d\d), '((?:[^']|'')+)',\s*'(\w+)', '(\w+)', '(\w+)', '((?:[^']|'')+)', '((?:[^']|'')+)'\)/gm
export const questions = [...sql.matchAll(decisions)].map(([, id, text, category, value, alternative, activity, other]) => ({
  id: Number(id), contenu: text.replaceAll("''", "'"), category,
  options: AGREEMENT_LEVELS.map(({ label, level }) => ({
    label, level, value, alternative, activity: (level >= 2 ? activity : other).replaceAll("''", "'")
  }))
}))
assert.equal(questions.length, 20, 'Expected the 20 v6 decisions from the SQL migration')
