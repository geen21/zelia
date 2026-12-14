export const CAREER_DOMAIN_LABELS = {
  sante_soin: 'Soigner et aider', construction_technique: 'Construire et réparer',
  creation_communication: 'Créer et communiquer', service_public: 'Protéger et accompagner',
  terrain_sport: 'Bouger et être dehors', science_numerique: 'Comprendre et innover',
  hotellerie_restauration: 'Cuisiner et accueillir', commerce_entrepreneuriat: 'Vendre et entreprendre'
}

// Expand diploma abbreviations, not the student's interests.
export const FORMATION_ACRONYMS = {
  sio: 'services informatiques organisations',
  ciel: 'cybersécurité informatique réseaux électronique',
  ndrc: 'négociation digitalisation relation client',
  mco: 'management commercial opérationnel',
  gpme: 'gestion PME',
  mmi: 'multimédia internet',
  gea: 'gestion entreprises administrations',
  geii: 'génie électrique informatique industrielle',
  gmp: 'génie mécanique productique',
  qhse: 'qualité hygiène sécurité environnement',
  sp3s: 'services prestations secteurs sanitaire social',
  esf: 'économie sociale familiale',
  ifsi: 'infirmier',
  deass: 'assistant service social',
  dees: 'éducateur spécialisé',
  mhr: 'management hôtellerie restauration',
  staps: 'sciences techniques activités physiques sportives',
  lea: 'langues étrangères appliquées',
  llcer: 'langues littératures civilisations étrangères régionales'
}

export function normalizeRelevanceText(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

// An access route is not a discipline. Keep official specialisations for the reviewer.
export function formationDegree(value) {
  return String(value ?? '')
    .replace(/[\s(/,;:-]+(?:mineure|poursuite|passerelle vers|option\s+sant[eé])(?!\p{L}).*/iu, '')
    .replace(/\b(?:option\s+)?(?:acc[eè]s(?:\s+[àa]\s+la)?[\s-]+sant[eé]|l\.?\s*a\.?\s*s\b\.?)/gi, ' ')
    .replace(/\(\s*\)/g, '').replace(/[\s/-]+$/, '').trim()
}

export function formationSubject(value) {
  return formationDegree(value).replace(/[\s(/,;:-]+options?\b.*/iu, '').trim()
}

export function orientationHeadline(id, label) {
  if (id === 'projet') return label.split(/\s+/).length > 24
    ? 'Tu as déjà un projet à explorer. Compare les formations qui peuvent t’y conduire.'
    : `Tu as cité une piste à explorer : ${label}.`
  return `Une de tes envies : ${label.toLowerCase()}.`
}
