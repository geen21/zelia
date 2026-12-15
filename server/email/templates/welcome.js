import { emailButton, emailColors, emailLayout, escapeHtml } from '../../utils/emailTemplates.js'
import { automationSetting, contentSetting } from './content.js'

export function welcomeEmail({ automation, firstName, actionUrl, unsubscribeUrl }) {
  const greeting = firstName ? `Bonjour ${escapeHtml(firstName)},` : 'Bonjour,'
  const subject = automationSetting(automation, 'subject', 'Bienvenue sur Zélia 👋')
  const preheader = automationSetting(automation, 'preheader', 'Ton espace d’orientation Zélia est prêt.')
  const intro = automationSetting(automation, 'intro_text', 'Merci de nous avoir rejoint. Ton espace est prêt pour t’aider à transformer tes envies en pistes concrètes.')
  const cta = automationSetting(automation, 'cta_label', 'Découvrir mon espace Zélia')
  const badge = contentSetting(automation, 'badge', 'Mon espace Zélia')
  const headline = contentSetting(automation, 'headline', 'Bienvenue sur Zélia.')
  const cardText = contentSetting(automation, 'cardText', 'Tes réponses, ton bilan et tes formations sont regroupés dans le même espace. Tu peux avancer à ton rythme et revenir quand tu le souhaites.')
  const closingText = contentSetting(automation, 'closingText', '')
  const unsubscribeText = contentSetting(automation, 'unsubscribeText', 'Tu ne souhaites plus recevoir les emails automatiques Zélia ?')
  const footerNote = contentSetting(automation, 'footerNote', 'Vous recevez cet email suite à la création de votre espace Zélia.')
  const body = `
${badge ? `<span style="display:inline-block;padding:6px 12px;background:${emailColors.lime};border:2px solid ${emailColors.ink};border-radius:999px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:${emailColors.ink};">${escapeHtml(badge)}</span>` : ''}
<h1 style="margin:20px 0 12px;font-size:28px;line-height:34px;font-weight:800;color:${emailColors.ink};">${escapeHtml(headline)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:24px;color:${emailColors.ink};">${greeting}</p>
<p style="margin:0 0 12px;font-size:16px;line-height:24px;color:${emailColors.muted};">${escapeHtml(intro)}</p>
${cardText ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0;">
<tr><td style="padding:16px;border:1px solid ${emailColors.line};border-radius:14px;background:${emailColors.cream};font-size:14px;line-height:21px;color:${emailColors.muted};">
${escapeHtml(cardText)}
</td></tr>
</table>` : ''}
${emailButton(actionUrl, cta)}
${closingText ? `<p style="margin:0 0 12px;font-size:14px;line-height:21px;color:${emailColors.muted};">${escapeHtml(closingText)}</p>` : ''}
<p style="margin:0;font-size:12px;line-height:18px;color:${emailColors.muted};">${escapeHtml(unsubscribeText)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:${emailColors.ink};font-weight:700;">Me désinscrire</a>.</p>`
  return {
    subject,
    html: emailLayout({
      preheader,
      body,
      footerNote
    }),
    text: [headline, intro, cardText, closingText, actionUrl, `Se désinscrire : ${unsubscribeUrl}`].filter(Boolean).join('\n\n')
  }
}
