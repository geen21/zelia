import { schoolLeadEmail } from './schoolLead.js'
import { selectionRecapEmail } from './selection.js'
import { simpleEmail } from './simple.js'
import { welcomeEmail } from './welcome.js'

export const EMAIL_AUTOMATION_IDS = ['welcome', 'selection_recap', 'school_lead_invite', 'simple']

export function renderAutomationEmail(automationId, context) {
  if (automationId === 'welcome') return welcomeEmail(context)
  if (automationId === 'selection_recap') return selectionRecapEmail(context)
  if (automationId === 'school_lead_invite') return schoolLeadEmail(context)
  if (automationId === 'simple') return simpleEmail(context)
  throw Object.assign(new Error('Automation email inconnue.'), { code: 'UNKNOWN_EMAIL_AUTOMATION' })
}

export function renderAutomationPreview(automation) {
  const origin = process.env.CLIENT_URL || 'https://zelia.io'
  const renderer = automation.renderer || automation.id
  const sampleLinks = {
    actionUrl: `${origin}/app`,
    unsubscribeUrl: `${origin}/email/unsubscribe/preview`
  }
  if (renderer === 'welcome') {
    return welcomeEmail({
      automation,
      firstName: 'Camille',
      ...sampleLinks
    })
  }
  if (renderer === 'selection_recap') {
    return selectionRecapEmail({
      automation,
      firstName: 'Camille',
      selections: [
        {
          title: 'BTS Services informatiques aux organisations',
          schoolName: 'Lycée Exemple',
          city: 'Lyon',
          url: `${origin}/formations/1`
        },
        {
          title: 'BUT Métiers du multimédia et de l’Internet',
          schoolName: 'IUT Exemple',
          city: 'Grenoble',
          url: `${origin}/formations/2`
        }
      ],
      partners: [
        {
          title: 'Bachelor Développement web',
          schoolName: 'École partenaire',
          city: 'Lyon',
          url: `${origin}/app/ecoles-partenaires/preview-a`
        },
        {
          title: 'Bachelor Design numérique',
          schoolName: 'École partenaire 2',
          city: 'Annecy',
          url: `${origin}/app/ecoles-partenaires/preview-b`
        }
      ],
      ...sampleLinks
    })
  }
  if (renderer === 'school_lead_invite') return schoolLeadEmail({
    automation,
    schoolName: 'Lycée Exemple',
    formations: [
      { title: 'BTS Services informatiques aux organisations', city: 'Lyon' },
      { title: 'BTS Cybersécurité, informatique et réseaux', city: 'Lyon' }
    ],
    actionUrl: `${origin}/espace-ecoles/inscription`,
    unsubscribeUrl: sampleLinks.unsubscribeUrl
  })
  return simpleEmail({
    automation,
    firstName: 'Camille',
    ...sampleLinks
  })
}
