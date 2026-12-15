export function compatibleModels(templates, trigger) {
  const renderer = { user_registered: 'welcome', selection_confirmed: 'selection_recap', school_selection: 'school_lead_invite' }[trigger]
  return templates.filter(item => item.renderer === 'simple' || item.renderer === renderer)
}

export const TRIGGERS = {
  user_registered: {
    label: 'Inscription utilisateur',
    short: 'Inscription',
    description: 'Quand un nouvel élève crée son compte.'
  },
  selection_confirmed: {
    label: 'Sélection de formations',
    short: 'Formations confirmées',
    description: 'Quand l’élève confirme les formations retenues.'
  },
  school_selection: {
    label: 'Formation nationale sélectionnée',
    short: 'École intéressée',
    description: 'Quand une formation du catalogue national est retenue.'
  },
  manual: {
    label: 'Envoi manuel',
    short: 'Manuel',
    description: 'Quand tu crées explicitement un envoi depuis le studio.'
  }
}

export const RENDERERS = {
  welcome: { label: 'Bienvenue', description: 'Accueil personnalisé d’un utilisateur.' },
  selection_recap: { label: 'Récapitulatif formations', description: 'Liste les formations retenues et les partenaires.' },
  school_lead_invite: { label: 'Invitation école', description: 'Présente un signal d’intérêt sans exposer l’élève.' },
  simple: { label: 'Message simple', description: 'Email libre avec titre, texte et bouton.' }
}

export const triggerOf = (automation) => automation?.triggerType || ({
  welcome: 'user_registered',
  selection_recap: 'selection_confirmed',
  school_lead_invite: 'school_selection'
})[automation?.id] || 'manual'
