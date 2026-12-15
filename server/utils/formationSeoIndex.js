// Canonical deduplication index for `public.formation_france`.
//
// `formation_france` contains historical Parcoursup snapshots across several
// years as well as duplicate imports sharing the exact same
// `(etab_uai, gta)` official Parcoursup formation identifier.
//
// Exposing all 127k rows as self-canonicalized pages causes Google Search
// Console to flag tens of thousands of URLs as "Duplicate, Google chose
// different canonical than user" and "Crawled - currently not indexed".
//
// Keep the URL elected before the 2026 import for the latest session.
// Earlier years are separate pages under that same URL with ?rentree=YYYY.

import { canonicalFormationColumns, requireFormationCanonicals } from './formationCanonical.js'
import { buildFormationSlug } from './slug.js'
import { normalizeRelevanceText } from '../../client/src/lib/orientationEvidence.js'

const LAST_PUBLISHED_SESSION = 2025
const CACHE_TTL_MS = 60 * 60 * 1000 // 1 hour
const DB_PAGE_SIZE = 1000
const SCAN_WORKERS = 12
const yearOrder = new Intl.Collator('fr', { numeric: true })

export const PUBLIC_FORMATION_COLUMNS = `id, nm, nmc, fl, etab_nom, etab_uai,
  region, departement, commune, tc, tf, fiche, etab_url, annee, dataviz,
  gti, gta, code_formation, image, email, telephone, facebook, linkedin,
  youtube, app, "int", amg, aut`

const DIRECTORY_COLUMNS = 'id,nmc,nm,fl,app,code_departement,departement,etab_uai,etab_nom,commune,annee,tc,region,code_formation,gta'
const directoryLoads = new WeakMap()

function isStatementTimeout(error) {
  const message = error?.message || ''
  return error?.code === '57014' || message.includes('statement timeout') || message.includes('canceling statement')
}

export async function queryWithRetry(queryFn) {
  const first = await queryFn()
  if (first.error && isStatementTimeout(first.error)) {
    return queryFn()
  }
  return first
}

export function withLatestSession(anchor, latest) {
  if (buildFormationGroupKey(anchor) !== buildFormationGroupKey(latest)) {
    throw new Error(`Formation identity changed for ${anchor.id}`)
  }
  requireFormationCanonicals([anchor])
  const row = { ...latest, id: anchor.id, canonical_slug: buildFormationSlug(anchor) }
  // The ministry's yearly file doesn't include Zélia's school contacts.
  for (const field of ['image', 'email', 'telephone', 'facebook', 'linkedin', 'youtube']) {
    if (!row[field] && anchor[field]) row[field] = anchor[field]
  }
  return row
}

function archiveSession(anchor, session, year) {
  if (buildFormationGroupKey(anchor) !== buildFormationGroupKey(session) || String(session.annee) !== year) {
    throw new Error(`Formation session changed for ${anchor.id}, ${year}`)
  }
  requireFormationCanonicals([anchor])
  return { ...session, id: anchor.id, canonical_slug: buildFormationSlug(anchor), archive_year: year }
}

export async function fetchPublicFormation(db, seoIndex, id, year = '') {
  const read = (rowId) => queryWithRetry(() => db.from('formation_france')
    .select(canonicalFormationColumns(PUBLIC_FORMATION_COLUMNS))
    .eq('id', rowId)
    .single())
  const { data: requested, error } = await read(id)
  if (error?.code === 'PGRST116') return null
  if (error) throw error
  if (!requested) return null

  const snapshot = await seoIndex?.snapshotForRow(requested)
  const canonicalId = snapshot?.canonicalByRowId.get(String(requested.id)) ?? String(requested.id)
  const sessionYears = snapshot?.sessionYearsById.get(canonicalId)
  if (year && !sessionYears?.includes(year)) return null
  const readRequired = async (rowId) => {
    if (String(requested.id) === rowId) return requested
    const result = await read(rowId)
    if (result.error) throw result.error
    if (!result.data) throw new Error('Canonical formation unavailable')
    return result.data
  }
  const anchor = await readRequired(canonicalId)
  const latestId = snapshot?.latestByCanonical.get(canonicalId)
  let canonical = anchor
  if (year && year !== sessionYears[0]) {
    const sessionId = snapshot.sessionIdsByAnchor.get(canonicalId).get(year)
    canonical = archiveSession(anchor, await readRequired(sessionId), year)
  } else if (latestId) {
    canonical = withLatestSession(anchor, await readRequired(latestId))
  }
  return { requested: anchor === requested ? canonical : requested, canonical, sessionYears }
}

export async function fetchDirectorySessions(db, entries, columns = PUBLIC_FORMATION_COLUMNS) {
  const ids = [...new Set(entries.flatMap(({ id, anchorId }) => [id, anchorId]))]
  const rows = await fetchCanonicalFormationRows(db, ids, { columns })
  const byId = new Map(rows.map((row) => [String(row.id), row]))
  return entries.map(({ id, anchorId, archive_year }) => {
    const anchor = byId.get(anchorId)
    const session = byId.get(id)
    if (archive_year) return archiveSession(anchor, session, archive_year)
    return id === anchorId ? anchor : withLatestSession(anchor, session)
  })
}

export async function fetchCanonicalFormationRows(db, ids, { columns = PUBLIC_FORMATION_COLUMNS, signal, snapshot } = {}) {
  const latestIds = ids.map((id) => snapshot?.latestByCanonical?.get(String(id))).filter(Boolean)
  const readIds = ids.concat(latestIds)
  const batches = []
  for (let i = 0; i < readIds.length; i += 500) batches.push(readIds.slice(i, i + 500))
  const results = await Promise.all(batches.map(async (batch) => {
    const { data, error } = await queryWithRetry(() => {
      const query = db.from('formation_france')
        .select(canonicalFormationColumns(columns))
        .in('id', batch)
        .order('id', { ascending: true })
      return signal ? query.abortSignal(signal) : query
    })
    if (error) throw error
    return data
  }))

  const byId = new Map(results.flat().map((row) => [String(row.id), row]))
  function required(id) {
    const row = byId.get(String(id))
    if (!row) throw new Error(`Incomplete canonical formation page: missing ${id}`)
    return row
  }
  return ids.map((id) => {
    const anchor = required(id)
    const latestId = snapshot?.latestByCanonical?.get(String(id))
    return latestId ? withLatestSession(anchor, required(latestId)) : anchor
  })
}

// Share the public projection already loaded for orientation, never a user's search or ranking.
export function getFormationDirectoryRows(db, snapshot) {
  if (!directoryLoads.has(snapshot)) {
    const load = async () => {
      const rows = []
      for (let start = 0; start < snapshot.directoryIds.length; start += 2000) {
        const ids = snapshot.directoryIds.slice(start, start + 2000)
        rows.push(...await fetchCanonicalFormationRows(db, ids, {
          columns: DIRECTORY_COLUMNS, signal: AbortSignal.timeout(10000), snapshot
        }))
      }
      return rows
    }
    directoryLoads.set(snapshot, load().catch((error) => {
      directoryLoads.delete(snapshot)
      throw error
    }))
  }
  return directoryLoads.get(snapshot)
}

export function buildFormationGroupKey(row) {
  const uai = String(row?.etab_uai || '').trim().toUpperCase()
  const gta = String(row?.gta || '').trim()
  if (uai && gta) return `u:${uai}|${gta}`

  const school = String(row?.etab_nom || '').trim().toLowerCase()
  const city = String(row?.commune || '').trim().toLowerCase()
  const label = String(
    (Array.isArray(row?.nm) && row.nm.find(Boolean)) ||
    (Array.isArray(row?.fl) && row.fl.find(Boolean)) ||
    row?.nmc ||
    ''
  ).trim().toLowerCase()
  if (school || label) return `f:${school}|${city}|${label}`
  return `i:${row?.id}`
}

export function compareCanonicalFormationRows(a, b) {
  const yearA = String(a?.annee || '').trim()
  const yearB = String(b?.annee || '').trim()
  if (yearA !== yearB) {
    if (!yearA) return 1
    if (!yearB) return -1
    const cmp = Number(yearB) - Number(yearA) || yearOrder.compare(yearB, yearA)
    if (cmp !== 0) return cmp
  }
  return compareIds(String(a.id), String(b.id))
}

function compareIds(a, b) {
  // Positive decimal IDs can be larger than Number.MAX_SAFE_INTEGER.
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
}

export function deduplicateFormationRows(rows = []) {
  const winners = new Map()
  for (const row of rows) {
    if (!row || row.id == null) continue
    const key = buildFormationGroupKey(row)
    const current = winners.get(key)
    if (!current || compareCanonicalFormationRows(row, current) < 0) {
      winners.set(key, row)
    }
  }
  const selectedIds = new Set([...winners.values()].map((row) => String(row.id)))
  return rows.filter((row) => row && selectedIds.has(String(row.id)))
}

// The legacy catalogue elected the newest session through 2025. For new
// offers, the first published year owns the URL across subsequent imports.
function preferUrlAnchor(candidate, current) {
  const year = Number(candidate.annee)
  const currentYear = Number(current.annee)
  if (year > LAST_PUBLISHED_SESSION || currentYear > LAST_PUBLISHED_SESSION) {
    if (year !== currentYear && year && currentYear) return year < currentYear
  }
  return compareCanonicalFormationRows(candidate, current) < 0
}

function sessionSearchFields(row) {
  return {
    school: row.etab_nom,
    region: normalizeRelevanceText(row.region),
    department: normalizeRelevanceText(row.departement),
    departmentCode: row.code_departement,
    type: normalizeRelevanceText(row.tc),
    text: normalizeRelevanceText([
      row.nmc, row.nm, row.fl, row.code_formation, row.gta, row.etab_nom,
      row.commune, row.departement, row.region, row.tc
    ].join(' '))
  }
}

export function buildCanonicalIndexFromRows(rows = []) {
  const winnersByGroup = new Map()
  const groupByRowId = new Map()

  for (const row of rows) {
    if (!row || row.id == null) continue
    const id = String(row.id)
    const key = buildFormationGroupKey(row)
    groupByRowId.set(id, key)
    let group = winnersByGroup.get(key)
    if (!group) {
      group = { anchor: row, latest: row, years: new Map() }
      winnersByGroup.set(key, group)
    } else {
      if (compareCanonicalFormationRows(row, group.latest) < 0) group.latest = row
      if (preferUrlAnchor(row, group.anchor)) group.anchor = row
    }
    const year = String(row.annee || '')
    const previous = group.years.get(year)
    if (!previous || compareCanonicalFormationRows(row, previous) < 0) group.years.set(year, row)
  }

  const canonicalByRowId = new Map()
  for (const [id, key] of groupByRowId) {
    canonicalByRowId.set(id, String(winnersByGroup.get(key).anchor.id))
  }

  const sessionYearsById = new Map()
  const sessionIdsByAnchor = new Map()
  const latestByCanonical = new Map()
  const sessions = []
  const availableYears = new Set()
  const directory = []
  for (const { anchor, latest, years } of winnersByGroup.values()) {
    const id = String(anchor.id)
    if (anchor !== latest) latestByCanonical.set(id, String(latest.id))
    directory.push({ id, annee: latest.annee })
    const sessionIds = new Map()
    for (const [year, row] of years) {
      if (!year && years.size > 1) continue
      if (year) availableYears.add(year)
      sessionIds.set(year, String(row.id))
      sessions.push({
        id: String(row.id), anchorId: id, annee: year,
        archive_year: row === latest ? null : year,
        search: row.search ?? sessionSearchFields(row)
      })
    }
    sessionIdsByAnchor.set(id, sessionIds)
    sessionYearsById.set(id, [...sessionIds.keys()].filter(Boolean).sort().reverse())
  }

  // The orientation catalogue and related cards still expose one offer per campus.
  const directoryIds = directory.sort(compareCanonicalFormationRows).map((row) => row.id)
  sessions.sort(compareCanonicalFormationRows)
  const canonicalIds = [...directoryIds].sort(compareIds)
  // Append archives after the established URLs, preserving existing sitemap partitions.
  const sitemapEntries = canonicalIds.map((anchorId) => ({ anchorId }))
  for (const anchorId of canonicalIds) {
    for (const year of sessionYearsById.get(anchorId).slice(1)) {
      sitemapEntries.push({ anchorId, archive_year: year })
    }
  }

  return {
    canonicalIds,
    directoryIds,
    sessions,
    sitemapEntries,
    sessionCount: sessions.length,
    availableYears: [...availableYears].sort().reverse(),
    sessionIdsByAnchor,
    sessionYearsById,
    latestByCanonical,
    canonicalIdSet: new Set(canonicalIds),
    canonicalByRowId
  }
}

export function createFormationSeoIndex({ db, now = Date.now }) {
  let cache = null
  let inflight = null

  async function scanBand(minId, maxId) {
    const collected = []
    let cursor = null
    while (true) {
      const { data, error } = await queryWithRetry(() => {
        let q = db
          .from('formation_france')
          .select(DIRECTORY_COLUMNS)
          .lte('id', maxId)
          .order('id', { ascending: true })
          .limit(DB_PAGE_SIZE)
        if (cursor != null) q = q.gt('id', cursor)
        else q = q.gte('id', minId)
        return q
      })
      if (error) throw error
      const page = data || []
      // Normalize each batch between reads instead of blocking all requests
      // on a full-catalogue text pass at cache refresh.
      for (const row of page) {
        const { id, annee, etab_uai, gta } = row
        collected.push({ id, annee, etab_uai, gta, search: sessionSearchFields(row) })
      }
      if (page.length < DB_PAGE_SIZE) break
      cursor = String(page[page.length - 1].id)
    }
    return collected
  }

  async function loadAllLightweightRows() {
    const [minRes, maxRes] = await Promise.all([
      queryWithRetry(() => db.from('formation_france').select('id').order('id', { ascending: true }).limit(1)),
      queryWithRetry(() => db.from('formation_france').select('id').order('id', { ascending: false }).limit(1))
    ])
    if (minRes.error) throw minRes.error
    if (maxRes.error) throw maxRes.error
    if (!minRes.data?.length || !maxRes.data?.length) return []

    const minId = BigInt(String(minRes.data[0].id))
    const maxId = BigInt(String(maxRes.data[0].id))
    if (maxId <= minId + BigInt(DB_PAGE_SIZE)) {
      return scanBand(String(minId), String(maxId))
    }

    const totalSpan = maxId - minId + 1n
    const bandSize = (totalSpan + BigInt(SCAN_WORKERS) - 1n) / BigInt(SCAN_WORKERS)
    const bands = []
    for (let i = 0n; i < BigInt(SCAN_WORKERS); i += 1n) {
      const start = minId + i * bandSize
      if (start > maxId) break
      const end = start + bandSize - 1n > maxId ? maxId : start + bandSize - 1n
      bands.push([String(start), String(end)])
    }

    const parts = await Promise.all(bands.map(([start, end]) => scanBand(start, end)))
    return parts.flat()
  }

  function triggerLoad() {
    if (!inflight) {
      inflight = (async () => {
        const rows = await loadAllLightweightRows()
        const built = buildCanonicalIndexFromRows(rows)
        cache = { ...built, at: now() }
        return cache
      })().finally(() => {
        inflight = null
      })
    }
    return inflight
  }

  async function getSnapshot() {
    if (cache && now() - cache.at < CACHE_TTL_MS) {
      return cache
    }
    if (cache) {
      // Stale-while-revalidate so user/bot requests never block after initial warm-up.
      triggerLoad().catch((err) => console.error('Formation SEO index refresh error:', err?.message || err))
      return cache
    }
    return triggerLoad()
  }

  function peekSnapshot() {
    if (cache && now() - cache.at < CACHE_TTL_MS) return cache
    if (cache) {
      triggerLoad().catch(() => {})
      return cache
    }
    triggerLoad().catch(() => {})
    return null
  }

  async function snapshotForRow(row) {
    const idStr = String(row.id)
    const warm = peekSnapshot()
    if (warm?.canonicalByRowId.has(idStr)) return warm

    if (row.etab_uai && row.gta) {
      const { data, error } = await queryWithRetry(() => db
        .from('formation_france')
        .select('id, annee, etab_uai, gta')
        .eq('etab_uai', row.etab_uai)
        .eq('gta', row.gta)
        .order('annee', { ascending: false, nullsFirst: false })
        .order('id', { ascending: true })
        .limit(DB_PAGE_SIZE)
      )
      if (error) throw error
      if (!data?.length || data.length === DB_PAGE_SIZE || !data.some((entry) => String(entry.id) === idStr)) {
        throw new Error('Canonical formation group unavailable')
      }
      return buildCanonicalIndexFromRows(data)
    }
    return buildCanonicalIndexFromRows([row])
  }

  return {
    getSnapshot,
    peekSnapshot,
    snapshotForRow,
    warmUp() {
      return triggerLoad().catch((err) => {
        console.error('Formation SEO index warm-up warning:', err?.message || err)
        return null
      })
    }
  }
}
