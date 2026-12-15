import { getFormationSlug, getFormationTitle } from './formationDisplay.js'
import { normalizeExternalHttpUrl } from './outboundUrl.js'

const ORIGIN = 'https://zelia.io'
export const DIRECTORY_PAGE_SIZE = 24

export function requestedIntake(search) {
  const years = new URLSearchParams(search).getAll('rentree')
  if (!years.length) return ''
  return years.length === 1 && /^\d{4}$/.test(years[0]) ? years[0] : null
}

export function formationPath(formation, year = formation.archive_year) {
  const path = `/formations/${getFormationSlug(formation)}`
  return year ? `${path}?rentree=${year}` : path
}

export function intakeLinks(formation) {
  const years = formation.session_years || []
  return years.map((year, i) => ({
    year, current: year === String(formation.annee), path: formationPath(formation, i === 0 ? '' : year)
  }))
}

export function formationHeading(formation) {
  const title = getFormationTitle(formation)
  return formation.archive_year ? `${title} — rentrée ${formation.archive_year}` : title
}

export function directoryPage(search) {
  const pages = new URLSearchParams(search).getAll('page')
  if (!pages.length) return 1
  const page = Number(pages[0])
  return pages.length === 1 && /^[1-9]\d*$/.test(pages[0]) && Number.isSafeInteger(page) ? page : null
}

export function directoryPath(page) {
  return page === 1 ? '/formations' : `/formations?page=${page}`
}

export function directoryPages(page, total) {
  const last = Math.ceil(total / DIRECTORY_PAGE_SIZE)
  if (last <= 1) return []
  // The two midpoint links keep even the middle of a large directory reachable in a few hops.
  const pages = [1, Math.ceil(page / 2), page - 1, page, page + 1, Math.ceil((page + last) / 2), last]
  return [...new Set(pages.filter((n) => n > 0 && n <= last))]
}

export function directoryCountLabel(total) {
  if (total == null) return 'Des fiches de formation'
  return `${total.toLocaleString('fr-FR')} fiche${total === 1 ? '' : 's'} de formation`
}

export function directorySessionLabel(offerCount) {
  return `${offerCount.toLocaleString('fr-FR')} formation${offerCount === 1 ? '' : 's'} distincte${offerCount === 1 ? '' : 's'} dans les établissements, avec une fiche par rentrée Parcoursup.`
}

export function directorySeo(page) {
  return {
    title: `Formations post-bac en France${page > 1 ? ` - Page ${page}` : ''} | Zélia`,
    description: `Explore les BTS, BUT, licences, prépas et écoles en France. Retrouve les établissements, les modalités et les fiches Parcoursup.${page > 1 ? ` Page ${page}.` : ''}`,
    url: `${ORIGIN}${directoryPath(page)}`
  }
}

export function formationSeo(formation) {
  const name = getFormationTitle(formation)
  const url = `${ORIGIN}${formationPath(formation)}`
  const school = formation.etab_nom
  const city = formation.commune
  const label = name.replace(/^BTS - (Services|Production) - /i, 'BTS ').replace(/ - en apprentissage$/i, ' en apprentissage')
  const place = [...new Set([city, formation.departement].filter(Boolean))].join(', ')
  const campus = school?.replace(/\s*\((?:([^()]+?) - )?(?:\d{2,3}|2[AB])\)\s*$/i,
    (suffix, town) => town && town !== city ? suffix : '')
  const heading = label.length > 55 ? [city, label] : [label, city]
  const title = [formation.archive_year && `Rentrée ${formation.archive_year}`, ...heading, campus || 'Zélia'].filter(Boolean).join(' | ')
  const text = [place, [label, campus].filter(Boolean).join(' — ')].filter(Boolean).join(' : ')
  const reference = ['Parcoursup', formation.annee, formation.gta ? `n° ${formation.gta}` : ''].filter(Boolean).join(' ')
  const budget = 155 - reference.length - 3
  const summary = text.length <= budget ? text : `${text.slice(0, budget - 1).replace(/\s+\S*$/, '')}…`
  const description = `${summary} · ${reference}`
  const schoolUrl = normalizeExternalHttpUrl(formation.etab_url)
  return {
    title,
    description,
    url,
    type: 'article',
    schema: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Course',
          name, description, url,
          ...(formation.gta ? { identifier: { '@type': 'PropertyValue', propertyID: 'Parcoursup', value: formation.gta } } : {}),
          provider: {
            '@type': 'EducationalOrganization',
            name: school || 'Établissement',
            ...(formation.etab_uai ? { identifier: { '@type': 'PropertyValue', propertyID: 'UAI', value: formation.etab_uai } } : {}),
            ...(city ? { address: { '@type': 'PostalAddress', addressLocality: city, addressRegion: formation.region } } : {}),
            ...(schoolUrl ? { sameAs: schoolUrl } : {})
          }
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${ORIGIN}/` },
            { '@type': 'ListItem', position: 2, name: 'Formations', item: `${ORIGIN}/formations` },
            { '@type': 'ListItem', position: 3, name: formationHeading(formation), item: url }
          ]
        }
      ]
    }
  }
}
