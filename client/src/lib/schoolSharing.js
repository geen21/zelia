export const SCHOOL_SHARING_VERSION = 'orientation-dossier-v1'
export const SCHOOL_SHARING_NOTICE = 'Les écoles choisies reçoivent tes coordonnées et ton dossier (profil scolaire, réponses au questionnaire, bilan) pour te recontacter. Retrait via ton profil.'

export const SCHOOL_LEVEL_LABELS = {
  '3e': '3e',
  '3eme': '3e',
  '3ème': '3e',
  '2nde': '2nde',
  seconde: '2nde',
  '1ere': '1ère',
  '1ère': '1ère',
  premiere: '1ère',
  première: '1ère',
  terminale: 'Terminale',
  post_bac: 'Post-bac',
  'post-bac': 'Post-bac',
  'post bac': 'Post-bac'
}

export function formatSchoolLevel(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  return SCHOOL_LEVEL_LABELS[raw] || SCHOOL_LEVEL_LABELS[raw.toLowerCase()] || raw
}

