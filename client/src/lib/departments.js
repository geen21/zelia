import { normalizeRelevanceText } from './formationRelevance.js'

export const DEPARTMENTS = [
  ['01', 'Ain'],
  ['02', 'Aisne'],
  ['03', 'Allier'],
  ['04', 'Alpes-de-Haute-Provence'],
  ['05', 'Hautes-Alpes'],
  ['06', 'Alpes-Maritimes'],
  ['07', 'Ardèche'],
  ['08', 'Ardennes'],
  ['09', 'Ariège'],
  ['10', 'Aube'],
  ['11', 'Aude'],
  ['12', 'Aveyron'],
  ['13', 'Bouches-du-Rhône'],
  ['14', 'Calvados'],
  ['15', 'Cantal'],
  ['16', 'Charente'],
  ['17', 'Charente-Maritime'],
  ['18', 'Cher'],
  ['19', 'Corrèze'],
  ['2A', 'Corse-du-Sud'],
  ['2B', 'Haute-Corse'],
  ['21', 'Côte-d’Or'],
  ['22', 'Côtes-d’Armor'],
  ['23', 'Creuse'],
  ['24', 'Dordogne'],
  ['25', 'Doubs'],
  ['26', 'Drôme'],
  ['27', 'Eure'],
  ['28', 'Eure-et-Loir'],
  ['29', 'Finistère'],
  ['30', 'Gard'],
  ['31', 'Haute-Garonne'],
  ['32', 'Gers'],
  ['33', 'Gironde'],
  ['34', 'Hérault'],
  ['35', 'Ille-et-Vilaine'],
  ['36', 'Indre'],
  ['37', 'Indre-et-Loire'],
  ['38', 'Isère'],
  ['39', 'Jura'],
  ['40', 'Landes'],
  ['41', 'Loir-et-Cher'],
  ['42', 'Loire'],
  ['43', 'Haute-Loire'],
  ['44', 'Loire-Atlantique'],
  ['45', 'Loiret'],
  ['46', 'Lot'],
  ['47', 'Lot-et-Garonne'],
  ['48', 'Lozère'],
  ['49', 'Maine-et-Loire'],
  ['50', 'Manche'],
  ['51', 'Marne'],
  ['52', 'Haute-Marne'],
  ['53', 'Mayenne'],
  ['54', 'Meurthe-et-Moselle'],
  ['55', 'Meuse'],
  ['56', 'Morbihan'],
  ['57', 'Moselle'],
  ['58', 'Nièvre'],
  ['59', 'Nord'],
  ['60', 'Oise'],
  ['61', 'Orne'],
  ['62', 'Pas-de-Calais'],
  ['63', 'Puy-de-Dôme'],
  ['64', 'Pyrénées-Atlantiques'],
  ['65', 'Hautes-Pyrénées'],
  ['66', 'Pyrénées-Orientales'],
  ['67', 'Bas-Rhin'],
  ['68', 'Haut-Rhin'],
  ['69', 'Rhône'],
  ['70', 'Haute-Saône'],
  ['71', 'Saône-et-Loire'],
  ['72', 'Sarthe'],
  ['73', 'Savoie'],
  ['74', 'Haute-Savoie'],
  ['75', 'Paris'],
  ['76', 'Seine-Maritime'],
  ['77', 'Seine-et-Marne'],
  ['78', 'Yvelines'],
  ['79', 'Deux-Sèvres'],
  ['80', 'Somme'],
  ['81', 'Tarn'],
  ['82', 'Tarn-et-Garonne'],
  ['83', 'Var'],
  ['84', 'Vaucluse'],
  ['85', 'Vendée'],
  ['86', 'Vienne'],
  ['87', 'Haute-Vienne'],
  ['88', 'Vosges'],
  ['89', 'Yonne'],
  ['90', 'Territoire de Belfort'],
  ['91', 'Essonne'],
  ['92', 'Hauts-de-Seine'],
  ['93', 'Seine-Saint-Denis'],
  ['94', 'Val-de-Marne'],
  ['95', 'Val-d’Oise'],
  ['971', 'Guadeloupe'],
  ['972', 'Martinique'],
  ['973', 'Guyane'],
  ['974', 'La Réunion'],
  ['976', 'Mayotte']
]

function normalizeDepartmentKey(value) {
  const text = String(value ?? '').trim()
  return normalizeRelevanceText(/^\d$/.test(text) ? text.padStart(2, '0') : text)
}

const departmentCodes = new Map(DEPARTMENTS.flatMap(([code, name]) => [
  [normalizeDepartmentKey(code), code],
  [normalizeDepartmentKey(name), code]
]))

export function parseDepartmentSelection(value = '') {
  let decoded = value
  let valid = true
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return { codes: [], valid: true }
    if (text.startsWith('[')) {
      try {
        decoded = JSON.parse(text)
        if (!Array.isArray(decoded)) valid = false
      } catch {
        return { codes: [], valid: false }
      }
    } else if (/[,;|]/.test(text)) {
      decoded = text.split(/[,;|]/)
    }
  }
  const values = Array.isArray(decoded)
    ? decoded.flatMap((item) => Array.isArray(item) ? item : [item])
    : typeof decoded === 'object' && decoded !== null
      ? [decoded.code, decoded.name, decoded.department, decoded.department_name]
      : [decoded]
  const codes = []
  for (const item of values) {
    if (item == null || String(item).trim() === '') continue
    const code = departmentCodes.get(normalizeDepartmentKey(item))
    if (!code) {
      valid = false
      continue
    }
    if (!codes.includes(code)) codes.push(code)
  }
  return { codes, valid }
}

export function getDepartmentCodes(department = {}) {
  return parseDepartmentSelection(department).codes
}

export function getDepartmentCode(department = {}) {
  return getDepartmentCodes(department)[0] || ''
}

export const STUDY_DEPARTMENT_QUESTION_ID = 'orientation_study_department'

export function getStudyDepartmentCodes(profile = {}, residence = profile.department) {
  const selected = getDepartmentCodes(profile.study_department)
  if (selected.length) return selected
  const fallback = profile.study_location === 'near_home' ? getDepartmentCodes(residence) : []
  return fallback
}

export function getStudyDepartmentCode(profile = {}, residence = profile.department) {
  return getStudyDepartmentCodes(profile, residence)[0] || ''
}
