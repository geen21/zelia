export const EMAIL_CONTENT_FIELDS = {
  welcome: [
    { key: 'badge', label: 'Badge', maxLength: 60 },
    { key: 'headline', label: 'Titre principal', maxLength: 180 },
    { key: 'cardText', label: 'Texte dans l’encadré', maxLength: 1200, multiline: true },
    { key: 'closingText', label: 'Texte de fin', maxLength: 600, multiline: true },
    { key: 'unsubscribeText', label: 'Texte avant le lien de désinscription', maxLength: 240 },
    { key: 'footerNote', label: 'Note de pied d’email', maxLength: 320, multiline: true }
  ],
  selection_recap: [
    { key: 'badge', label: 'Badge', maxLength: 60 },
    { key: 'headline', label: 'Titre principal', maxLength: 180 },
    { key: 'selectionsHeading', label: 'Titre du bloc formations', maxLength: 120 },
    { key: 'partnersHeading', label: 'Titre avec deux partenaires', maxLength: 120 },
    { key: 'singlePartnerHeading', label: 'Titre avec un seul partenaire', maxLength: 120 },
    { key: 'linkLabel', label: 'Libellé des liens formations', maxLength: 80 },
    { key: 'closingText', label: 'Texte de fin', maxLength: 600, multiline: true },
    { key: 'unsubscribeText', label: 'Texte avant le lien de désinscription', maxLength: 240 },
    { key: 'footerNote', label: 'Note de pied d’email', maxLength: 320, multiline: true }
  ],
  school_lead_invite: [
    { key: 'badge', label: 'Badge', maxLength: 60 },
    { key: 'headline', label: 'Titre principal', maxLength: 180, help: 'Utilisez {{schoolName}} pour afficher le nom de l’établissement.' },
    { key: 'privacyText', label: 'Texte de confidentialité', maxLength: 800, multiline: true },
    { key: 'unsubscribeText', label: 'Texte avant le lien de désinscription', maxLength: 240 },
    { key: 'footerNote', label: 'Note de pied d’email', maxLength: 320, multiline: true }
  ],
  simple: [
    { key: 'badge', label: 'Badge', maxLength: 60 },
    { key: 'headline', label: 'Titre principal', maxLength: 180 },
    { key: 'body', label: 'Corps du mail', maxLength: 4000, multiline: true },
    { key: 'closingText', label: 'Texte de fin', maxLength: 600, multiline: true },
    { key: 'unsubscribeText', label: 'Texte avant le lien de désinscription', maxLength: 240 },
    { key: 'footerNote', label: 'Note de pied d’email', maxLength: 320, multiline: true }
  ]
}

export const EMAIL_CONTENT_DEFAULTS = {
  welcome: {
    badge: 'Mon espace Zélia',
    headline: 'Bienvenue sur Zélia.',
    cardText: 'Tes réponses, ton bilan et tes formations sont regroupés dans le même espace. Tu peux avancer à ton rythme et revenir quand tu le souhaites.',
    closingText: '',
    unsubscribeText: 'Tu ne souhaites plus recevoir les emails automatiques Zélia ?',
    footerNote: 'Vous recevez cet email suite à la création de votre espace Zélia.'
  },
  selection_recap: {
    badge: 'Tes choix',
    headline: 'Tes formations sont bien retenues.',
    selectionsHeading: 'Tes formations retenues',
    partnersHeading: 'Deux pistes partenaires pour toi',
    singlePartnerHeading: 'Une autre piste partenaire',
    linkLabel: 'Voir la formation',
    closingText: 'Tu peux modifier tes choix dans ton espace.',
    unsubscribeText: 'Pour ne plus recevoir ces emails :',
    footerNote: 'Vous recevez cet email suite à la confirmation de vos formations sur Zélia.'
  },
  school_lead_invite: {
    badge: 'Nouveau signal d’intérêt',
    headline: 'Un élève s’intéresse à {{schoolName}}',
    privacyText: 'Pour protéger la confidentialité, les coordonnées du jeune ne sont pas incluses dans cet email. Elles sont accessibles uniquement depuis l’espace écoles après validation de votre accès.',
    unsubscribeText: 'Cet établissement ne souhaite plus recevoir ces notifications ?',
    footerNote: 'Notification envoyée par Zélia au contact public de votre établissement.'
  },
  simple: {
    badge: 'Message Zélia',
    headline: 'Un message pour toi',
    body: 'Écris ici le contenu principal de ton email.',
    closingText: 'À très vite sur Zélia.',
    unsubscribeText: 'Tu ne souhaites plus recevoir ces emails ?',
    footerNote: 'Message envoyé par Zélia.'
  }
}

export function mergeEmailContent(automationId, value = {}) {
  const fields = EMAIL_CONTENT_FIELDS[automationId] || []
  const defaults = EMAIL_CONTENT_DEFAULTS[automationId] || {}
  return Object.fromEntries(fields.map(({ key }) => [
    key,
    typeof value?.[key] === 'string' ? value[key] : defaults[key] || ''
  ]))
}
