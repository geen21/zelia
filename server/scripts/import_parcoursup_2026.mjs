import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { getDepartmentCode } from '../../client/src/lib/departments.js'
import { normalizeExternalHttpUrl } from '../../client/src/lib/outboundUrl.js'
import { buildCanonicalIndexFromRows, buildFormationGroupKey } from '../utils/formationSeoIndex.js'

const YEAR = '2026'
const TEXT = ['etab_uai', 'gta', 'gti', 'etab_nom', 'tc', 'nmc', 'fiche', 'code_formation', 'rnd']
const OPTIONAL = ['commune', 'departement', 'region', 'dataviz', 'etablissement_id_paysage', 'composante_id_paysage']
const checksum = (bytes) => createHash('sha256').update(bytes).digest('hex')

export function sessionRow(record) {
  assert.equal(record.annee, YEAR, 'Unexpected Parcoursup session')
  const row = { annee: YEAR }
  for (const key of TEXT) {
    assert.ok(typeof record[key] === 'string' && record[key].trim(), `Missing ${key}`)
    row[key] = record[key].trim()
  }
  assert.match(row.etab_uai, /^[A-Z0-9]{8}$/)
  assert.match(row.gta, /^\d+$/)
  const url = new URL(row.fiche)
  assert.equal(url.origin, 'https://dossierappel.parcoursup.fr')
  assert.equal(url.searchParams.get('g_ta_cod'), row.gta, 'Parcoursup URL does not match GTA')
  for (const key of OPTIONAL) {
    assert.ok(record[key] == null || typeof record[key] === 'string', `Invalid ${key}`)
    row[key] = record[key]?.trim() || null
  }
  if (row.dataviz) assert.equal(new URL(row.dataviz).origin, 'https://data.enseignementsup-recherche.gouv.fr')
  for (const key of ['nm', 'fl', 'tf', 'amg', 'app', 'int', 'aut']) {
    const values = record[key]
    const legacyText = ['app', 'int', 'aut'].includes(key)
    if (legacyText && values == null) {
      row[key] = null
      continue
    }
    assert.ok(Array.isArray(values) && values.length && values.every((v) => typeof v === 'string' && v.trim()), `Invalid ${key}`)
    row[key] = legacyText ? `{${values.map((v) => JSON.stringify(v)).join(',')}}` : values
  }
  const { lon, lat } = record.etab_gps
  assert.ok(Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90, 'Invalid coordinates')
  row.geom = `SRID=4326;POINT(${lon} ${lat})`
  row.etab_url = normalizeExternalHttpUrl(record.etab_url) || null
  const department = getDepartmentCode(row.departement)
  row.code_departement = department || ({ 'Polynésie française': '987', 'Saint-Martin': '978' })[row.departement] || null
  return row
}

export function prepareSessions(source, backup) {
  assert.equal(backup.table, 'formation_france')
  assert.ok(backup.complete && backup.rows.length === backup.total_rows && backup.rows.length, 'Incomplete backup')
  assert.ok(backup.rows.every((r) => r.annee < YEAR), 'Use the pre-import backup, including for a retry')
  const snapshot = buildCanonicalIndexFromRows(backup.rows)
  assert.equal(snapshot.canonicalByRowId.size, backup.total_rows, 'Duplicate or missing ID in backup')
  // Legacy imports supplied IDs explicitly and did not advance the identity sequence.
  // Reserve the same range on every retry; plain INSERT rejects any competing write.
  const lastId = backup.rows.reduce((max, row) => Math.max(max, Number(row.id)), 0)
  assert.ok(Number.isSafeInteger(lastId + source.length), 'Unsafe ID range')
  const known = new Set(backup.rows.map(buildFormationGroupKey))
  const staged = new Map()
  let added = 0
  for (const record of source) {
    const row = sessionRow(record)
    const key = buildFormationGroupKey(row)
    assert.ok(!staged.has(key), `Ambiguous session ${key}`)
    staged.set(key, row)
    if (!known.has(key)) added++
  }
  for (const [offset, key] of [...staged.keys()].sort().entries()) {
    staged.get(key).id = lastId + 1 + offset
  }
  return {
    staged,
    counts: {
      newOffers: added, renewed: staged.size - added, offers: known.size + added,
      sessions: snapshot.sessionCount + staged.size,
      invalidSchoolLinks: [...staged.values()].filter((r) => !r.etab_url).length
    }
  }
}

export function verifySession(row, expected) {
  assert.ok(expected, `Unexpected Parcoursup session ${row.id}`)
  for (const [key, value] of Object.entries(expected)) {
    if (key === 'geom') {
      const [lon, lat] = row.geom.coordinates
      assert.equal(`SRID=4326;POINT(${lon} ${lat})`, value, `Coordinates changed for ${row.id}`)
    } else {
      assert.deepEqual(row[key], value, `Unexpected ${key} for ${row.id}`)
    }
  }
}

async function publish(db, staged, backup, journal) {
  const pending = new Map(staged)
  let cursor = 0
  for (;;) {
    const { data, error } = await db.from('formation_france').select('*').eq('annee', YEAR)
      .gt('id', cursor).order('id').limit(1000).abortSignal(AbortSignal.timeout(30000))
    if (error) throw new Error(error.message)
    for (const row of data) {
      const key = buildFormationGroupKey(row)
      verifySession(row, pending.get(key))
      pending.delete(key)
    }
    if (data.length < 1000) break
    cursor = data.at(-1).id
  }
  const before = await db.from('formation_france').select('id', { count: 'exact', head: true })
  if (before.error) throw new Error(before.error.message)
  assert.equal(before.count, backup.total_rows + staged.size - pending.size, 'Catalogue changed outside import')
  const rows = [...pending.values()]
  for (let start = 0; start < rows.length; start += 200) {
    const batch = rows.slice(start, start + 200)
    const keys = new Set(batch.map(buildFormationGroupKey))
    await appendFile(journal, `${JSON.stringify({ start, keys: [...keys] })}\n`)
    const { data, error } = await db.from('formation_france').insert(batch).select('*')
      .abortSignal(AbortSignal.timeout(45000))
    if (error) throw new Error(`Insert at ${start}: ${error.message}`)
    await appendFile(journal, `${JSON.stringify({ start, ids: data.map((r) => r.id) })}\n`)
    for (const row of data) {
      const key = buildFormationGroupKey(row)
      assert.ok(keys.delete(key), `Duplicate or unexpected inserted row ${row.id}`)
      verifySession(row, staged.get(key))
    }
    assert.equal(keys.size, 0, 'Incomplete insert response')
    if ((start + batch.length) % 5000 === 0) console.log(`Verified ${start + batch.length} inserts`)
  }
  console.log(JSON.stringify({ inserted: rows.length, previouslyVerified: staged.size - rows.length }))
}

async function main() {
  const { values } = parseArgs({ options: {
    source: { type: 'string' }, backup: { type: 'string' }, journal: { type: 'string' },
    apply: { type: 'boolean' }, 'expected-sha256': { type: 'string' }, verify: { type: 'string' }
  } })
  assert.ok(values.source && values.backup && !(values.verify && values.apply), 'Provide --source and --backup; --apply and --verify are mutually exclusive')
  const source = await readFile(values.source)
  const bytes = await readFile(values.backup)
  const backup = JSON.parse(bytes)
  const { staged, counts } = prepareSessions(JSON.parse(source), backup)
  const manifest = { sourceSha256: checksum(source), backupSha256: checksum(bytes), ...counts }
  console.log(JSON.stringify(manifest))
  if (values.verify) {
    const after = JSON.parse(await readFile(values.verify))
    assert.ok(after.complete && after.rows.length === after.total_rows, 'Incomplete post-import export')
    const original = new Map(backup.rows.map((row) => [row.id, row]))
    for (const row of after.rows) {
      if (original.has(row.id)) {
        assert.deepEqual(row, original.get(row.id), `Original record ${row.id} modified`)
        original.delete(row.id)
      } else {
        const key = buildFormationGroupKey(row)
        verifySession(row, staged.get(key))
        staged.delete(key)
      }
    }
    assert.equal(original.size + staged.size, 0, 'Missing records after publication')
    const snapshot = buildCanonicalIndexFromRows(after.rows)
    assert.equal(snapshot.canonicalIds.length, counts.offers)
    assert.equal(snapshot.sessionCount, counts.sessions)
    assert.ok(buildCanonicalIndexFromRows(backup.rows).canonicalIds.every((id) => snapshot.canonicalIdSet.has(id)), 'Existing URL displaced')
    console.log(`Verified ${after.total_rows} rows and all existing URL identifiers`)
    return
  }
  if (!values.apply) return
  assert.equal(staged.size, 25793, 'Unexpected 2026 export size; review the official source before publishing')
  assert.equal(manifest.sourceSha256, values['expected-sha256'], 'Review and provide --expected-sha256')
  assert.ok(values.journal, 'Provide a new --journal path')
  const { supabaseAdmin } = await import('../config/supabase.js')
  assert.ok(supabaseAdmin, 'A service-role client is required')
  await writeFile(values.journal, `${JSON.stringify(manifest)}\n`, { flag: 'wx' })
  await publish(supabaseAdmin, staged, backup, values.journal)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error('Parcoursup import stopped:', error.message); process.exitCode = 1 })
}
