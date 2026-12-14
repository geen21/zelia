import { getDepartmentCode } from '../../client/src/lib/departments.js'
import {
  buildFormationExplorationProfile, prepareFormationRelevance, scorePreparedFormation
} from '../../client/src/lib/formationRelevance.js'
import {
  buildNationalRelevanceProfile, getNationalFormationTitle, getNationalStudyLevels,
  matchesNationalStudy, nationalSearchNotice, prepareNationalStudy
} from '../../client/src/lib/nationalFormationMatching.js'
import { requireFormationCanonicals } from './formationCanonical.js'
import { fetchCanonicalFormationRows } from './formationSeoIndex.js'

const INDEX_COLUMNS = 'id,nmc,nm,fl,app,code_departement,departement,etab_uai,etab_nom,commune,annee'
const RESULT_COLUMNS = `${INDEX_COLUMNS},gta,tc,tf,fiche,etab_url,region,email`
const programmeKey = (row) => JSON.stringify([row.nmc, row.nm, row.fl, row.app])
const departmentOf = (row) => getDepartmentCode(row.code_departement || row.departement)

async function loadProgrammes(db, { directoryIds }) {
  // directoryIds is newest first, with one canonical id per establishment and Parcoursup offer.
  const programmes = new Map()
  const newest = new Map()
  for (let start = 0; start < directoryIds.length; start += 2000) {
    const ids = directoryIds.slice(start, start + 2000)
    const rows = await fetchCanonicalFormationRows(db, ids, INDEX_COLUMNS, AbortSignal.timeout(10000))
    for (const [index, row] of rows.entries()) {
      if ((row.etab_uai || row.etab_nom) && row.nmc) {
        const campus = JSON.stringify([row.etab_uai || row.etab_nom, row.commune, row.nmc])
        if (newest.has(campus) && newest.get(campus) !== row.annee) continue
        newest.set(campus, row.annee)
      }
      const key = programmeKey(row)
      if (!programmes.has(key)) {
        programmes.set(key, {
          study: prepareNationalStudy(row),
          subject: prepareFormationRelevance({ raw: row, title: getNationalFormationTitle(row) }),
          offers: []
        })
      }
      programmes.get(key).offers.push({ id: row.id, order: start + index, department: departmentOf(row) })
    }
  }
  return programmes
}

export function createOrientationFormationIndex({ db, seoIndex }) {
  // Only public catalogue data is shared. A refreshed canonical snapshot gets a fresh index.
  const loads = new WeakMap()
  function getProgrammes(snapshot) {
    if (!loads.has(snapshot)) {
      loads.set(snapshot, loadProgrammes(db, snapshot).catch((error) => {
        loads.delete(snapshot)
        throw error
      }))
    }
    return loads.get(snapshot)
  }

  async function search({ analysis, profile, departments }, { from, pageSize }) {
    const snapshot = await seoIndex.getSnapshot()
    const programmes = await getProgrammes(snapshot)
    const relevance = buildNationalRelevanceProfile({ analysis, profile })
    const explorationProfile = buildFormationExplorationProfile(relevance, profile)
    const levels = getNationalStudyLevels(profile)
    const ranked = []
    let hasDoctorate = false
    for (const [key, { study, subject, offers }] of programmes) {
      if (!matchesNationalStudy(study, profile, levels)) continue
      const eligible = departments.length ? offers.filter((offer) => departments.includes(offer.department)) : offers
      if (!eligible.length) continue
      const match = scorePreparedFormation(subject, relevance, { levelMatches: levels.includes(study.level), explorationProfile })
      if (!match.relevant) continue
      if (study.level === 8) hasDoctorate = true
      for (const [campus, offer] of eligible.entries()) ranked.push({ key, offer, campus, match })
    }
    // At equal scores, prefer a different programme before repeating its other campuses.
    ranked.sort((a, b) => b.match.score - a.match.score || a.campus - b.campus || a.offer.order - b.offer.order)
    const page = ranked.slice(from, from + pageSize)
    const rows = await fetchCanonicalFormationRows(db, page.map(({ offer }) => offer.id), RESULT_COLUMNS, AbortSignal.timeout(2500))
    requireFormationCanonicals(rows)
    const items = rows.map((row, index) => {
      const { key, offer, match } = page[index]
      if (programmeKey(row) !== key || departmentOf(row) !== offer.department) {
        loads.delete(snapshot)
        throw new Error('Formation catalogue changed during ranking')
      }
      return { ...row, match_score: match.score, match_reason: match.reason }
    })
    return {
      items, total: ranked.length, has_more: from + pageSize < ranked.length, page_size: pageSize,
      notice: hasDoctorate ? '' : nationalSearchNotice(profile)
    }
  }

  return { search, warmUp: async () => getProgrammes(await seoIndex.getSnapshot()) }
}
