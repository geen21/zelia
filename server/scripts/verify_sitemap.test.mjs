import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { createSitemapRouter } from '../routes/sitemap.js'
import { buildCanonicalIndexFromRows, createFormationSeoIndex } from '../utils/formationSeoIndex.js'
import { createFormationSsrRouter } from '../utils/formationSsr.js'
import { buildFormationSlug } from '../utils/slug.js'
import { getFormationSlug } from '../../client/src/lib/formationDisplay.js'
import { formationPath } from '../../client/src/lib/formationSeo.js'

const columns = 'id, nm, nmc, fl, etab_nom, commune'
const rows = Array.from({ length: 125017 }, (_, index) => ({
  id: String(9007199254740993n + BigInt(index) * 3n),
  nm: index % 3 === 0 ? ['Formation & recherche'] : [],
  nmc: 'L1-Informatique',
  fl: index % 3 === 1 ? ['Parcours sciences'] : [],
  etab_nom: 'Ecole nationale',
  commune: 'Paris'
}))

function createDatabase(source = rows) {
  const calls = []
  return {
    calls,
    failure: null,
    beforeQuery: null,
    count: source.length,
    from(table) {
      assert.equal(table, 'formation_france')
      const db = this
      const call = { fields: null, options: null, cursor: null, offset: 0, limit: null }
      return {
        select(fields, options) {
          assert.ok(fields === 'id' || fields === columns || fields === columns.replace(/^id\b/, 'id,canonical_slug'))
          call.fields = fields
          call.options = options
          return this
        },
        order(field, options) {
          assert.equal(field, 'id')
          assert.deepEqual(options, { ascending: true })
          return this
        },
        range(from, to) {
          assert.equal(call.fields, 'id', 'Wide sitemap reads must not use OFFSET')
          assert.equal(to, from, 'The anchor must select exactly one id')
          call.offset = from
          call.limit = 1
          return this
        },
        limit(limit) {
          assert.ok(call.fields === columns || call.fields === columns.replace(/^id\b/, 'id,canonical_slug'))
          assert.ok(limit > 0 && limit <= 1000)
          call.limit = limit
          return this
        },
        gt(field, cursor) {
          assert.equal(field, 'id')
          assert.equal(typeof cursor, 'string', 'Do not coerce bigint cursors to numbers')
          call.cursor = cursor
          return this
        },
        async then(resolve, reject) {
          try {
            calls.push(call)
            if (db.beforeQuery) await db.beforeQuery(call)
            const error = db.failure?.(call)
            if (error) return resolve({ data: null, count: null, error })
            if (call.options?.head) {
              assert.deepEqual(call.options, { count: 'exact', head: true })
              return resolve({ data: null, count: db.count, error: null })
            }
            assert.notEqual(call.limit, null)
            let start = call.offset
            if (call.cursor != null) {
              let low = 0
              let high = source.length
              while (low < high) {
                const middle = Math.floor((low + high) / 2)
                if (BigInt(source[middle].id) <= BigInt(call.cursor)) low = middle + 1
                else high = middle
              }
              start = low
            }
            const page = source.slice(start, start + Math.min(call.limit, 1000))
            resolve({
              data: call.fields === 'id' ? page.map(({ id }) => ({ id })) : page,
              error: null
            })
          } catch (error) {
            reject(error)
          }
        }
      }
    }
  }
}

async function startServer(t, db, now) {
  const app = express()
  let received = 0
  const waiters = []
  app.use((req, res, next) => {
    received += 1
    for (const waiter of waiters) {
      if (received >= waiter.count) waiter.resolve()
    }
    next()
  })
  app.use('/api', createSitemapRouter({ db, now }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
    server.closeAllConnections()
  }))
  const base = `http://127.0.0.1:${server.address().port}/api`
  return {
    request: (path) => fetch(`${base}/${path}`),
    waitForRequests(count) {
      if (received >= count) return Promise.resolve()
      return new Promise((resolve) => { waiters.push({ count, resolve }) })
    }
  }
}

async function readXml(response) {
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^application\/xml; charset=utf-8$/i)
  assert.equal(response.headers.get('cache-control'), 'public, max-age=3600')
  const xml = await response.text()
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'))
  return xml
}

function assertChunk(xml, expected) {
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/)
  const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1])
  assert.deepEqual(locations, expected.map((row) => `https://zelia.io/formations/${buildFormationSlug(row)}`))
  assert.equal(new Set(locations).size, expected.length)
  assert.equal((xml.match(/<changefreq>monthly<\/changefreq>/g) || []).length, expected.length)
  assert.equal((xml.match(/<priority>0\.6<\/priority>/g) || []).length, expected.length)
}

test('deep chunks preserve all URLs, cursor boundaries, row caps and cache expiry', async (t) => {
  const db = createDatabase()
  let time = Date.UTC(2026, 9, 6)
  const { request } = await startServer(t, db, () => time)
  const index = await readXml(await request('sitemap-index.xml'))
  assert.equal((index.match(/<sitemap>/g) || []).length, 26)
  assert.ok(index.includes('<loc>https://zelia.io/sitemap-formations-26.xml</loc>'))
  assert.ok(!index.includes('<lastmod>'), 'Do not report the crawl date as the last modification')

  for (const chunk of [26, 25, 1]) {
    const start = (chunk - 1) * 5000
    const before = db.calls.length
    assertChunk(await readXml(await request(`sitemap-formations-${chunk}.xml`)), rows.slice(start, start + 5000))
    const calls = db.calls.slice(before)
    if (chunk > 1) {
      assert.equal(calls[0].fields, 'id')
      assert.equal(calls[0].offset, start - 1)
      assert.equal(calls[0].limit, 1)
    }
    const pages = calls.filter((call) => call.fields === columns)
    assert.equal(pages.length, Math.ceil(Math.min(5000, rows.length - start) / 1000))
    pages.forEach((call, page) => {
      assert.equal(call.offset, 0)
      assert.equal(call.limit, 1000)
      assert.equal(call.cursor, start + page * 1000 === 0 ? null : rows[start + page * 1000 - 1].id)
    })
  }

  const beforeCache = db.calls.length
  await readXml(await request('sitemap-index.xml'))
  assertChunk(await readXml(await request('sitemap-formations-25.xml')), rows.slice(120000, 125000))
  assert.equal(db.calls.length, beforeCache)
  time += 60 * 60 * 1000
  await readXml(await request('sitemap-index.xml'))
  assertChunk(await readXml(await request('sitemap-formations-26.xml')), rows.slice(125000))
  assert.equal(db.calls.length, beforeCache + 3)
  assert.equal((await request('sitemap-formations-27.xml')).status, 404)
  const beforeInvalid = db.calls.length
  for (const chunk of ['0', '-1', 'abc']) {
    assert.equal((await request(`sitemap-formations-${chunk}.xml`)).status, 404)
  }
  assert.equal(db.calls.length, beforeInvalid)
})

test('concurrent requests share count and chunk work', async (t) => {
  const db = createDatabase(rows.slice(0, 6003))
  let release
  const gate = new Promise((resolve) => { release = resolve })
  t.after(() => release())
  db.beforeQuery = () => gate
  const { request, waitForRequests } = await startServer(t, db)
  const requests = [
    ...Array.from({ length: 3 }, () => request('sitemap-index.xml')),
    ...Array.from({ length: 3 }, () => request('sitemap-formations-2.xml'))
  ]
  await waitForRequests(6)
  assert.equal(db.calls.length, 2)
  release()
  const xml = await Promise.all((await Promise.all(requests)).map(readXml))
  assert.equal(xml[0], xml[1])
  assert.equal(xml[1], xml[2])
  xml.slice(3).forEach((chunk) => assertChunk(chunk, rows.slice(5000, 6003)))
  assert.equal(db.calls.filter((call) => call.options?.head).length, 1)
  assert.equal(db.calls.filter((call) => call.fields === 'id' && !call.options?.head).length, 1)
  assert.equal(db.calls.filter((call) => call.fields === columns).length, 2)
})

test('activated sitemap uses frozen historical URLs, not enriched titles', async (t) => {
  const previous = process.env.FORMATION_CANONICAL_URLS_ENABLED
  process.env.FORMATION_CANONICAL_URLS_ENABLED = 'true'
  t.after(() => {
    if (previous === undefined) delete process.env.FORMATION_CANONICAL_URLS_ENABLED
    else process.env.FORMATION_CANONICAL_URLS_ENABLED = previous
  })
  const pinned = [{
    id: '12', canonical_slug: 'ancienne-formation-12',
    nm: ['Libellé enrichi et entièrement différent'], etab_nom: 'École', commune: 'Paris'
  }]
  const db = createDatabase(pinned)
  const { request } = await startServer(t, db)
  const xml = await readXml(await request('sitemap-formations-1.xml'))
  assert.ok(xml.includes('<loc>https://zelia.io/formations/ancienne-formation-12</loc>'))
  assert.ok(!xml.includes('libelle-enrichi'))
  assert.ok(db.calls.some((call) => call.fields.includes('canonical_slug')))
})

test('a transient page timeout retries the same cursor without missing URLs', async (t) => {
  const db = createDatabase(rows.slice(0, 7000))
  let failed = false
  db.failure = (call) => {
    if (call.fields === columns && call.cursor === rows[5999].id && !failed) {
      failed = true
      return { code: '57014', message: 'canceling statement due to statement timeout' }
    }
    return null
  }
  const { request } = await startServer(t, db)
  assertChunk(await readXml(await request('sitemap-formations-2.xml')), rows.slice(5000, 7000))
  assert.equal(failed, true)
  assert.equal(db.calls.filter((call) => call.cursor === rows[5999].id).length, 2)
})

for (const stage of ['count', 'anchor', 'page']) {
  test(`persistent ${stage} errors are logged, not cached, and can recover`, async (t) => {
    const db = createDatabase(rows.slice(0, 10000))
    const errors = []
    t.mock.method(console, 'error', (...args) => errors.push(args))
    const isTarget = (call) => stage === 'count'
      ? call.options?.head
      : stage === 'anchor' ? call.fields === 'id' : call.fields === columns && call.cursor === rows[5999].id
    const path = stage === 'count' ? 'sitemap-index.xml' : 'sitemap-formations-2.xml'
    const { request } = await startServer(t, db)
    for (const code of ['57014', '42P01']) {
      const before = db.calls.length
      db.failure = (call) => isTarget(call) ? { code, message: 'Fixture database error' } : null
      const response = await request(path)
      assert.equal(response.status, 500)
      assert.equal(await response.text(), 'Sitemap generation error')
      assert.equal(response.headers.get('cache-control'), null)
      assert.equal(db.calls.slice(before).filter(isTarget).length, code === '57014' ? 2 : 1)
      assert.equal(errors[errors.length - 1][1].code, code)
    }
    db.failure = null
    const xml = await readXml(await request(path))
    if (stage === 'count') assert.equal((xml.match(/<sitemap>/g) || []).length, 2)
    else assertChunk(xml, rows.slice(5000, 10000))
    assert.equal(errors.length, 2)
  })
}

test('empty tables keep existing index behavior; missing counts fail explicitly', async (t) => {
  const db = createDatabase([])
  const errors = []
  t.mock.method(console, 'error', (...args) => errors.push(args))
  let time = 0
  const { request } = await startServer(t, db, () => time)
  const index = await readXml(await request('sitemap-index.xml'))
  assert.equal((index.match(/<sitemap>/g) || []).length, 1)
  assert.equal((await request('sitemap-formations-1.xml')).status, 404)
  db.count = null
  time += 60 * 60 * 1000
  assert.equal((await request('sitemap-index.xml')).status, 500)
  assert.equal(errors[0][1].message, 'Invalid formation count')
  db.count = 0
  await readXml(await request('sitemap-index.xml'))
})

test('sitemap exposes one canonical URL per campus, offer and year, not per import', async (t) => {
  const dataset = [
    { id: '13504', etab_uai: '0511572G', gta: '23221', annee: '2025', nm: ['D.E Infirmier'], etab_nom: 'IFSI Reims', commune: 'Reims' },
    { id: '34848', etab_uai: '0511572G', gta: '23221', annee: '2023', nm: ['D.E Infirmier'], etab_nom: 'IFSI Reims', commune: 'Reims' },
    { id: '90668', etab_uai: '0763117A', gta: '30478', annee: '2020', nm: ['BTS Maintenance'], etab_nom: 'UFA Schuman', commune: 'Le Havre' },
    { id: '103815', etab_uai: '0511572G', gta: '23221', annee: '2020', nm: ['D.E Infirmier'], etab_nom: 'IFSI Reims', commune: 'Reims' },
    { id: '111921', etab_uai: '0763117A', gta: '30478', annee: '2020', nm: ['BTS Maintenance'], etab_nom: 'UFA Schuman', commune: 'Le Havre' }
  ]
  const snapshot = buildCanonicalIndexFromRows(dataset)
  assert.deepEqual(snapshot.canonicalIds, ['13504', '90668'])
  assert.equal(snapshot.canonicalByRowId.get('111921'), '90668')
  assert.equal(snapshot.canonicalByRowId.get('103815'), '13504')

  let incomplete = true
  const db = {
    from(table) {
      assert.equal(table, 'formation_france')
      let selectedIds = []
      return {
        select() { return this },
        in(field, ids) { assert.equal(field, 'id'); selectedIds = ids.map(String); return this },
        order() {
          return Promise.resolve({
            data: dataset.filter((row) => selectedIds.includes(row.id) && (!incomplete || row.id !== '90668')),
            error: null
          })
        }
      }
    }
  }

  const app = express()
  app.use('/api', createSitemapRouter({ db, seoIndex: { getSnapshot: async () => snapshot } }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}/api`

  const errors = t.mock.method(console, 'error', () => {})
  const partial = await fetch(`${base}/sitemap-formations-1.xml`)
  assert.equal(partial.status, 500, 'Never publish a truncated set of canonical URLs')
  assert.match(errors.mock.calls[0].arguments[1].message, /missing 90668/)
  incomplete = false
  const xml = await readXml(await fetch(`${base}/sitemap-formations-1.xml`))
  const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])
  assert.deepEqual(locations, [
    `https://zelia.io/formations/${buildFormationSlug(dataset[0])}`,
    `https://zelia.io/formations/${buildFormationSlug(dataset[2])}`,
    `https://zelia.io/formations/${buildFormationSlug(dataset[0])}?rentree=2023`,
    `https://zelia.io/formations/${buildFormationSlug(dataset[0])}?rentree=2020`
  ])
})

test('directory filters and paginates distinct annual sessions while keeping the original slug', async (t) => {
  const env = {
    SUPABASE_URL: 'http://127.0.0.1:1',
    SUPABASE_ANON_KEY: 'fixture',
    SUPABASE_SERVICE_ROLE_KEY: '',
    FORMATION_CANONICAL_URLS_ENABLED: 'false'
  }
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
  }
  const { supabase } = await import('../config/supabase.js')
  const { default: router, setFormationsSeoIndex } = await import('../routes/formations.js')
  const dataset = [
    { id: 1, etab_uai: 'A', gta: '10', annee: '2020', region: 'Île-de-France', nm: ['Ancienne session'] },
    { id: 2, etab_uai: 'B', gta: '20', annee: '2023', region: 'Île-de-France', nm: ['Licence'] },
    { id: 3, etab_uai: 'A', gta: '10', annee: '2025', region: 'Île-de-France', nm: ['BTS enrichi'] },
    { id: 4, etab_uai: 'C', gta: '30', annee: '2020', region: 'Bretagne', nm: ['Master'] },
    { id: 5, etab_uai: 'A', gta: '10', annee: '2020', region: 'Île-de-France', nm: ['Ancienne session'] }
  ]
  const snapshot = buildCanonicalIndexFromRows(dataset)
  setFormationsSeoIndex({
    getSnapshot: async () => snapshot,
    peekSnapshot: () => snapshot,
    snapshotForRow: async () => snapshot
  })
  t.after(() => setFormationsSeoIndex(null))
  t.mock.method(supabase, 'from', () => ({
    select(fields) {
      const source = fields.includes('canonical_slug')
        ? dataset.map((row) => ({ ...row, canonical_slug: `historique-${row.id}` }))
        : dataset
      return {
        eq: (_, id) => ({ single: async () => ({ data: source.find((row) => String(row.id) === String(id)) }) }),
        in: (_, ids) => ({
          order: () => ({
            data: source.filter((row) => ids.includes(String(row.id))),
            abortSignal() { return this }
          })
        })
      }
    }
  }))
  const server = express().use('/api/formations', router).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}/api/formations`
  const first = await (await fetch(`${base}?limit=2`)).json()
  const last = await (await fetch(`${base}?limit=2&offset=2`)).json()
  assert.equal(first.total, 4)
  assert.equal(first.offerCount, 3)
  assert.deepEqual(first.availableYears, ['2025', '2023', '2020'])
  assert.equal(first.sessionCount, 4, 'Count different sessions but not repeated imports')
  assert.deepEqual([...first.formations, ...last.formations].map((row) => [row.id, row.annee]), [
    [3, '2025'], [2, '2023'], [3, '2020'], [4, '2020']
  ])
  for (const [offset, expectedIds] of [[0, [3]], [1, [2]], [2, [3]], [3, []]]) {
    const result = await (await fetch(`${base}?region=France&limit=1&offset=${offset}`)).json()
    assert.equal(result.total, 3)
    assert.deepEqual(result.formations.map((row) => row.id), expectedIds)
  }
  const archived = await (await fetch(`${base}?q=Ancienne&rentree=2020&region=France`)).json()
  assert.equal(archived.total, 1)
  assert.equal(formationPath(archived.formations[0]), '/formations/bts-enrichi-3?rentree=2020')
  assert.equal((await (await fetch(`${base}?q=Ancienne&rentree=2025`)).json()).total, 0)
  assert.equal((await fetch(`${base}?rentree=2020&rentree=2025`)).status, 400)
  assert.equal((await (await fetch(`${base}?q=enrichi&region=ile-de-france`)).json()).total, 1)

  for (const [enabled, slug] of [['false', 'bts-enrichi-3'], ['true', 'historique-3']]) {
    process.env.FORMATION_CANONICAL_URLS_ENABLED = enabled
    const { formation } = await (await fetch(`${base}/1`)).json()
    assert.equal(formation.id, 1)
    assert.equal(formation.canonical_id, '3')
    assert.deepEqual(formation.session_years, ['2025', '2020'])
    assert.equal(getFormationSlug(formation), slug)
    assert.throws(() => getFormationSlug({ ...formation, canonical_id: '4' }), /Invalid persisted/)
  }

  dataset.push({ ...dataset[2], id: 6, annee: '2026', nm: ['BTS renommé'], region: 'Bretagne' })
  const renewed = buildCanonicalIndexFromRows(dataset)
  setFormationsSeoIndex({ getSnapshot: async () => renewed, snapshotForRow: async () => renewed })
  const refreshed = await (await fetch(`${base}?q=renomme&region=bretagne`)).json()
  assert.equal(refreshed.total, 1)
  assert.equal(refreshed.formations[0].slug, 'historique-3')
  assert.equal(refreshed.formations[0].annee, '2026')
  assert.equal((await (await fetch(`${base}?q=enrichi`)).json()).total, 1)
  const old = await (await fetch(`${base}/3?rentree=2025`)).json()
  assert.equal(old.formation.title, 'BTS enrichi')
  assert.equal(formationPath(old.formation), '/formations/historique-3?rentree=2025')
  assert.equal((await fetch(`${base}/3?rentree=2024`)).status, 404)
  const { formation } = await (await fetch(`${base}/3`)).json()
  assert.equal(formation.title, 'BTS renommé')
  assert.equal(formation.canonical_id, '3')
  assert.deepEqual(formation.session_years, ['2026', '2025', '2020'])
})

test('a new intake updates the published URL in place, including on a cold lookup', async (t) => {
  const published = { id: 3, etab_uai: 'U', gta: '10', annee: '2025', nm: ['Ancien nom'], etab_nom: 'École', commune: 'Lyon', telephone: '0123456789' }
  const latest = { ...published, id: 81, annee: '2026', nm: ['Nouveau nom'], commune: 'Bron', telephone: null }
  const fresh = { ...latest, id: 82, etab_uai: 'V', nm: ['Autre campus'] }
  const rows = [latest, { ...published, annee: '2023', id: 1 }, fresh, published]
  const db = {
    from() {
      let selected = rows
      return {
        select() { return this },
        eq(k, value) { selected = selected.filter(r => String(r[k]) === String(value)); return this },
        in(k, ids) { selected = selected.filter(r => ids.includes(String(r[k]))); return this },
        lte(k, value) { selected = selected.filter(r => r[k] <= Number(value)); return this },
        gte(k, value) { selected = selected.filter(r => r[k] >= Number(value)); return this },
        order(k, { ascending }) {
          selected = [...selected].sort((a, b) => (a[k] - b[k]) * (ascending ? 1 : -1))
          return this
        },
        limit(n) { selected = selected.slice(0, n); return this },
        single() { return { data: selected[0] } },
        then(done) { done({ data: selected }) }
      }
    }
  }
  const index = createFormationSeoIndex({ db })
  const app = express()
  app.use(createFormationSsrRouter({
    db, seoIndex: index,
    templateHtml: '<html><head><title>Default</title></head><body><div id="root"></div></body></html>'
  }))
  app.use(createSitemapRouter({ db, seoIndex: index }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const origin = `http://127.0.0.1:${server.address().port}`
  const path = `/formations/${buildFormationSlug(published)}`
  const detail = await fetch(origin + path, { redirect: 'manual' })
  assert.equal(detail.status, 200)
  const html = await detail.text()
  assert.ok(html.includes(`rel="canonical" href="https://zelia.io${path}"`))
  assert.match(html, /<h1>Nouveau nom<\/h1>/)
  assert.match(html, /Rentrée 2026/)
  assert.match(html, /tel:0123456789/)
  assert.ok(html.includes(`href="${path}?rentree=2025"`))
  for (const year of ['2025', '2023']) {
    const annualPath = `${path}?rentree=${year}`
    const response = await fetch(origin + annualPath, { redirect: 'manual' })
    assert.equal(response.status, 200)
    const archive = await response.text()
    assert.ok(archive.includes(`<h1>Ancien nom — rentrée ${year}</h1>`))
    assert.ok(archive.includes(`rel="canonical" href="https://zelia.io${annualPath}"`))
    assert.ok(archive.includes(`property="og:url" content="https://zelia.io${annualPath}"`))
    assert.ok(archive.includes(`href="${path}"`))
    assert.doesNotMatch(archive, /noindex|request-info/)
    const graph = JSON.parse(archive.match(/type="application\/ld\+json"[^>]*>(.+?)<\/script>/)[1])['@graph']
    assert.equal(graph[0].url, `https://zelia.io${annualPath}`)
    assert.equal(graph[1].itemListElement.at(-1).item, graph[0].url)
  }
  assert.match(await (await fetch(origin + path)).text(), /<h1>Nouveau nom<\/h1>/)
  for (const invalid of ['2024', '2025oops', '2023&rentree=2025', '']) {
    assert.equal((await fetch(`${origin}${path}?rentree=${invalid}`)).status, 404)
  }
  const latestAlias = await fetch(`${origin}${path}?rentree=2026`, { redirect: 'manual' })
  assert.equal(latestAlias.status, 301)
  assert.equal(latestAlias.headers.get('location'), `https://zelia.io${path}`)
  const redirect = await fetch(`${origin}/formations/${buildFormationSlug(latest)}`, { redirect: 'manual' })
  assert.equal(redirect.status, 301)
  assert.equal(redirect.headers.get('location'), `https://zelia.io${path}`)
  const directory = await (await fetch(`${origin}/formations`)).text()
  assert.ok(directory.includes(`href="${path}"`))
  assert.ok(directory.includes(`href="/formations/${buildFormationSlug(fresh)}"`))
  assert.match(directory, />Nouveau nom<\/h3>/)
  const xml = await readXml(await fetch(`${origin}/sitemap-formations-1.xml`))
  assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), [
    `https://zelia.io${path}`, `https://zelia.io/formations/${buildFormationSlug(fresh)}`,
    `https://zelia.io${path}?rentree=2025`, `https://zelia.io${path}?rentree=2023`
  ])
})

test('the HTML directory links to every canonical offer without JavaScript, including later pages', async (t) => {
  const rows = Array.from({ length: 50 }, (_, i) => ({
    id: i + 1, etab_uai: `Campus${i}`, gta: String(i + 1), annee: '2025',
    nm: ['BTS Gestion'], etab_nom: 'Lycée A & B', commune: `Ville ${i}`
  }))
  rows.push({ ...rows[0], id: 99, annee: '2023' })
  const snapshot = buildCanonicalIndexFromRows(rows)
  const db = { from: () => ({ select: () => ({ in: (_, ids) => ({
    order: () => ({ data: rows.filter((r) => ids.includes(String(r.id))).reverse() })
  }) }) }) }
  const router = createFormationSsrRouter({
    db, seoIndex: { getSnapshot: async () => snapshot },
    templateHtml: '<html><head><title>Default</title></head><body><div id="root"></div></body></html>'
  })
  const server = express().use(router).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}/formations`
  const links = []
  for (const suffix of ['', '?page=2', '?page=3']) {
    const response = await fetch(`${base}${suffix}`, { redirect: 'manual' })
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.ok(html.includes(`rel="canonical" href="https://zelia.io/formations${suffix}"`))
    assert.doesNotMatch(html, /noindex/)
    assert.match(html, /Lycée A &amp; B/)
    if (suffix !== '?page=3') assert.ok(html.includes(`href="/formations?page=${suffix ? 3 : 2}"`))
    const hrefs = [...html.matchAll(/href="\/formations\/([^"]+)"/g)].map((m) => m[1])
    const bootstrap = JSON.parse(html.match(/id="zelia-directory-data">(.+?)<\/script>/)[1])
    assert.deepEqual(bootstrap.formations.map((row) => formationPath(row).slice('/formations/'.length)), hrefs)
    links.push(...hrefs)
  }
  assert.deepEqual(links, [...rows.slice(0, 50).map(buildFormationSlug), `${buildFormationSlug(rows[0])}?rentree=2023`])
  const alias = await fetch(`${base}?page=1`, { redirect: 'manual' })
  assert.equal(alias.status, 301)
  assert.equal(alias.headers.get('location'), 'https://zelia.io/formations')
  for (const page of ['0', '2abc', '4', '2&page=3']) {
    assert.equal((await fetch(`${base}?page=${page}`)).status, 404)
  }
  rows.pop()
  t.mock.method(console, 'error', () => {})
  const incomplete = await fetch(`${base}?page=3`)
  assert.equal(incomplete.status, 503)
  assert.equal(incomplete.headers.get('retry-after'), '60')
  assert.doesNotMatch(await incomplete.text(), /noindex/)
})

test('formation SSR serves canonical HTML, 301-redirects duplicates/old slugs, returns 404 on missing and 503 on DB outages', async (t) => {
  const dataset = [
    { id: 90668, etab_uai: '0763117A', gta: '30478', annee: '2020', nm: ['BTS Maintenance'], etab_nom: 'UFA Schuman', commune: 'Le Havre', departement: 'Seine-Maritime', etab_url: 'http:/ifsi.ch-roubaix.fr' },
    { id: 111921, etab_uai: '0763117A', gta: '30478', annee: '2020', nm: ['BTS Maintenance'], etab_nom: 'UFA Schuman', commune: 'Le Havre', departement: 'Seine-Maritime', etab_url: 'http:/ifsi.ch-roubaix.fr' },
    { id: 12, etab_uai: '0121440A', gta: '2515', annee: '2025', nm: ['BTS Maintenance'], etab_nom: 'UFA Schuman', commune: 'Rodez', amg: ['Enseignement en présentiel'] }
  ]
  const snapshot = buildCanonicalIndexFromRows(dataset)
  let simulateOutage = false
  let missingWinner = false
  const db = {
    from() {
      let targetId = null
      let targetSchool = null
      return {
        select() { return this },
        eq(field, value) {
          if (field === 'id') targetId = String(value)
          if (field === 'etab_nom') targetSchool = value
          return this
        },
        order() { return this },
        limit() {
          const matches = dataset.filter((r) => r.etab_nom === targetSchool)
          return Promise.resolve({ data: matches, error: null })
        },
        single() {
          if (simulateOutage) return Promise.resolve({ data: null, error: { code: '57P01', message: 'connection terminated' } })
          const found = dataset.find((r) => String(r.id) === targetId && !(missingWinner && r.id === 90668))
          if (!found) return Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'No rows' } })
          return Promise.resolve({ data: found, error: null })
        }
      }
    }
  }

  const app = express()
  app.use('/', createFormationSsrRouter({
    db,
    seoIndex: {
      peekSnapshot: () => snapshot,
      snapshotForRow: async () => snapshot
    },
    templateHtml: '<!doctype html><html lang="fr"><head><title>Default</title></head><body><div id="root"></div></body></html>'
  }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}`
  const canonicalSlug = buildFormationSlug(dataset[0])

  // 1. Canonical URL returns 200 with full SSR HTML, canonical tag, repaired outbound URL, and bootstrap JSON
  const okRes = await fetch(`${base}/formations/${canonicalSlug}`)
  assert.equal(okRes.status, 200)
  const html = await okRes.text()
  assert.ok(html.includes(`<link rel="canonical" href="https://zelia.io/formations/${canonicalSlug}"`))
  assert.ok(html.includes('<h1>BTS Maintenance</h1>'))
  assert.ok(html.includes('Présentation de la formation'))
  assert.ok(html.includes('class="zelia-ui zelia-ui--public" data-ui-surface="public"'))
  assert.equal((html.match(/class="public-header"/g) || []).length, 1)
  assert.equal((html.match(/class="public-footer"/g) || []).length, 1)
  assert.ok(html.includes('href="http://ifsi.ch-roubaix.fr/?utm_source=zelia&amp;utm_medium=referral"'))
  assert.ok(!html.includes('noindex'))
  assert.ok(html.includes('id="zelia-formation-data"'))
  assert.match(html, /<form[^>]+method="post" action="\/api\/formations\/\d+\/request-info"/)
  assert.match(html, /name="email" type="email" required/)

  const other = await fetch(`${base}/formations/${buildFormationSlug(dataset[2])}`, { redirect: 'manual' })
  assert.equal(other.status, 200, 'A different campus is not a historical session')
  const otherHtml = await other.text()
  assert.match(html, /<title>[^<]*Le Havre/)
  assert.match(otherHtml, /<title>[^<]*Rodez/)
  assert.match(otherHtml, /<meta name="description" content="[^"]*Rodez/)
  assert.match(otherHtml, /Enseignement en présentiel/)
  assert.match(otherHtml, /fiche Parcoursup n° 2515/)
  const [course] = JSON.parse(otherHtml.match(/type="application\/ld\+json"[^>]*>(.+?)<\/script>/)[1])['@graph']
  assert.equal(course.identifier.value, '2515')
  assert.equal(course.provider.identifier.value, '0121440A')
  assert.equal(course.provider.address.addressLocality, 'Rodez')

  // 2. Duplicate ID (111921) 301-redirects to canonical (90668)
  const errors = t.mock.method(console, 'error', () => {})
  missingWinner = true
  const stale = await fetch(`${base}/formations/${buildFormationSlug(dataset[1])}`, { redirect: 'manual' })
  assert.equal(stale.status, 503, 'A missing winner must not publish the old session under its own URL')
  assert.equal(stale.headers.get('cache-control'), 'no-store')
  assert.equal(errors.mock.calls[0].arguments[1].code, 'PGRST116')
  missingWinner = false
  const dupRes = await fetch(`${base}/formations/${buildFormationSlug(dataset[1])}`, { redirect: 'manual' })
  assert.equal(dupRes.status, 301)
  assert.equal(dupRes.headers.get('location'), `https://zelia.io/formations/${canonicalSlug}`)
  const trailing = await fetch(`${base}/formations/ancien-111921/`, { redirect: 'manual' })
  assert.equal(trailing.status, 301)
  assert.equal(trailing.headers.get('location'), dupRes.headers.get('location'))

  // 3. Old/non-canonical slug for 90668 301-redirects to canonical slug
  const aliasRes = await fetch(`${base}/formations/ancien-slug-90668`, { redirect: 'manual' })
  assert.equal(aliasRes.status, 301)
  assert.equal(aliasRes.headers.get('location'), `https://zelia.io/formations/${canonicalSlug}`)

  // 4. Non-existent formation returns real HTTP 404
  const missingRes = await fetch(`${base}/formations/inconnue-999999`)
  assert.equal(missingRes.status, 404)
  const missingHtml = await missingRes.text()
  assert.ok(missingHtml.includes('noindex'))
  assert.ok(missingHtml.includes('data-ui-surface="public"'))

  // 5. Transient DB outage returns HTTP 503 + Retry-After (NEVER 200+noindex and NEVER 404)
  simulateOutage = true
  const outageRes = await fetch(`${base}/formations/autre-888888`)
  assert.equal(outageRes.status, 503)
  assert.equal(outageRes.headers.get('retry-after'), '60')
  assert.ok(!(await outageRes.text()).includes('noindex'))
})
