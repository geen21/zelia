import { editorialPosts } from './editorialPosts.js'

export const blogPosts = [
  ...editorialPosts,
  {
    slug: 'etude-salaire-bon-salaire-ados',
    title: 'Étude sur le salaire : ce qu’en disent 50 jeunes de 15 à 18 ans',
    description: 'Chiffres clés (moyenne, médiane, mode), valeurs extrêmes, et répartition par tranches avec graphiques simples.',
    category: 'Méthodologie',
    readingTime: '6 min',
    publishedAt: 'Décembre 2025',
    dateIso: '2025-12-10T10:00:00+01:00',    image: '/assets/images/logo-dark.png',    accent: '#f97316',
    accentSoft: '#ffedd5'
  },
  {
    slug: 'choisir-ses-etudes-sans-pression',
    title: 'Choisir ses études : comment décider sans pression',
    description: 'Questions simples pour choisir ta formation, droit à l’erreur, plan B, et comment Zelia peut t’aider (avec une FAQ).',
    category: 'Orientation',
    readingTime: '6 min',
    publishedAt: 'Décembre 2025',
    dateIso: '2025-12-05T10:00:00+01:00',    image: '/assets/images/logo-dark.png',    accent: '#7c3aed',
    accentSoft: '#e9dcff'
  },
  {
    slug: 'metier-bien-fait-pour-soi-mode-emploi',
    title: 'S’assurer qu’un métier est bien fait pour soi, mode d’emploi',
    description: 'Méthode simple pour savoir si un métier est fait pour toi : quotidien réel, valeurs, projection, parcours, et droit de changer d’avis (avec une FAQ).',
    category: 'Méthodologie',
    readingTime: '9 min',
    publishedAt: 'Décembre 2025',
    dateIso: '2025-12-01T10:00:00+01:00',    image: 'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?w=1200&h=630&fit=crop',    accent: '#7c3aed',
    accentSoft: '#e9dcff'
  },
  {
    slug: 'ia-remplacer-futur-metier',
    title: 'L’intelligence artificielle va-t-elle remplacer ton futur métier ?',
    description: 'L’IA inquiète, mais elle crée aussi des opportunités. Découvre quels métiers vont évoluer et comment te préparer à ce changement inévitable.',
    category: 'Futur du travail',
    readingTime: '6 min',
    publishedAt: 'Novembre 2025',
    dateIso: '2025-11-20T10:00:00+01:00',    image: 'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?w=1200&h=630&fit=crop',    accent: '#7c3aed',
    accentSoft: '#e9dcff'
  },
  {
    slug: 'pourquoi-ecole-ne-t-aide-pas',
    title: 'Pourquoi l’école ne t’aide pas à te connaître (et ce que le système te cache sur l’orientation)',
    description: 'L’école t’apprend à résoudre des équations, mais pas à savoir qui tu es. Découvre pourquoi le système actuel ne t’aide pas à trouver ta voie.',
    category: 'Orientation',
    readingTime: '5 min',
    publishedAt: 'Novembre 2025',
    dateIso: '2025-11-15T10:00:00+01:00',    image: 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?w=1200&h=630&fit=crop',    accent: '#7c3aed',
    accentSoft: '#e9dcff'
  },
  {
    slug: 'accompagner-parents',
    title: 'Accompagner ses parents dans le choix d\'orientation',
    description: 'Transformer la discussion familiale sur l\'orientation en moment constructif et apaisé.',
    category: 'Vie familiale',
    readingTime: '5 min',
    publishedAt: 'Août 2025',
    dateIso: '2025-08-01T10:00:00+01:00',
    image: '/assets/images/logo-dark.png',
    accent: '#f97316',
    accentSoft: '#ffedd5'
  }
]

export function findBlogPost(slug) {
  return blogPosts.find((post) => post.slug === slug)
}
