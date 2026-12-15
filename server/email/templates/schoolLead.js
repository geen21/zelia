import { emailButton, emailColors, emailLayout, escapeHtml } from '../../utils/emailTemplates.js'
import { automationSetting, contentSetting, interpolateContent } from './content.js'

function formationRows(formations) {
  return formations.map((item) => `<tr>
<td style="padding:12px 0;border-top:1px solid #e5e7eb;">
<div style="font-size:15px;line-height:21px;font-weight:750;color:${emailColors.ink};">${escapeHtml(item.title || 'Formation sélectionnée')}</div>
${item.city ? `<div style="margin-top:3px;font-size:13px;line-height:19px;color:${emailColors.muted};">${escapeHtml(item.city)}</div>` : ''}
</td>
</tr>`).join('')
}

export function schoolLeadEmail({
  automation,
  schoolName,
  formations,
  actionUrl,
  unsubscribeUrl
}) {
  const subject = automationSetting(automation, 'subject', 'Un futur étudiant s’intéresse à votre établissement')
  const preheader = automationSetting(automation, 'preheader', 'Un élève a sélectionné une formation de votre établissement sur Zélia.')
  const intro = automationSetting(automation, 'intro_text', 'Un élève a retenu une ou plusieurs formations de votre établissement sur Zélia. Ouvrez votre espace écoles pour suivre ce nouveau lead.')
  const cta = automationSetting(automation, 'cta_label', 'Créer mon espace écoles')
  const badge = contentSetting(automation, 'badge', 'Nouveau signal d’intérêt')
  const headline = interpolateContent(
    contentSetting(automation, 'headline', 'Un élève s’intéresse à {{schoolName}}'),
    { schoolName: schoolName || 'votre établissement' }
  )
  const privacyText = contentSetting(automation, 'privacyText', 'Pour protéger la confidentialité, les coordonnées du jeune ne sont pas incluses dans cet email. Elles sont accessibles uniquement depuis l’espace écoles après validation de votre accès.')
  const unsubscribeText = contentSetting(automation, 'unsubscribeText', 'Cet établissement ne souhaite plus recevoir ces notifications ?')
  const footerNote = contentSetting(automation, 'footerNote', 'Notification envoyée par Zélia au contact public de votre établissement.')
  const body = `
${badge ? `<span style="display:inline-block;padding:6px 12px;background:${emailColors.lime};border:2px solid ${emailColors.ink};border-radius:999px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:${emailColors.ink};">${escapeHtml(badge)}</span>` : ''}
<h1 style="margin:20px 0 12px;font-size:26px;line-height:32px;font-weight:800;color:${emailColors.ink};">${escapeHtml(headline)}</h1>
<p style="margin:0 0 18px;font-size:16px;line-height:24px;color:${emailColors.muted};">${escapeHtml(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 0;border-bottom:1px solid #e5e7eb;">
${formationRows(formations)}
</table>
${emailButton(actionUrl, cta)}
${privacyText ? `<p style="margin:0 0 8px;font-size:13px;line-height:20px;color:${emailColors.muted};">${escapeHtml(privacyText)}</p>` : ''}
<p style="margin:0;font-size:12px;line-height:18px;color:${emailColors.muted};">${escapeHtml(unsubscribeText)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:${emailColors.ink};font-weight:700;">Se désinscrire</a>.</p>`
  return {
    subject: `${subject} — ${schoolName || 'établissement'}`,
    html: emailLayout({
      preheader,
      body,
      footerNote
    }),
    text: [
      headline,
      intro,
      ...formations.map((item) => `- ${item.title}${item.city ? ` (${item.city})` : ''}`),
      actionUrl,
      `Se désinscrire : ${unsubscribeUrl}`
    ].join('\n')
  }
}
