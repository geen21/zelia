import { emailButton, emailColors, emailLayout, escapeHtml } from '../../utils/emailTemplates.js'
import { automationSetting, contentSetting } from './content.js'

export function simpleEmail({ automation, firstName, body: bodyOverride, actionUrl, unsubscribeUrl }) {
  const greeting = firstName ? `Bonjour ${escapeHtml(firstName)},` : 'Bonjour,'
  const subject = automationSetting(automation, 'subject', 'Message de Zélia')
  const preheader = automationSetting(automation, 'preheader', 'Une information de l’équipe Zélia.')
  const intro = automationSetting(automation, 'intro_text', '')
  const cta = automationSetting(automation, 'cta_label', 'Découvrir Zélia')
  const badge = contentSetting(automation, 'badge', 'Message Zélia')
  const headline = contentSetting(automation, 'headline', 'Un message pour toi')
  const bodyText = String(bodyOverride || contentSetting(automation, 'body', '')).trim()
  const closingText = contentSetting(automation, 'closingText', '')
  const unsubscribeText = contentSetting(automation, 'unsubscribeText', 'Tu ne souhaites plus recevoir ces emails ?')
  const footerNote = contentSetting(automation, 'footerNote', 'Message envoyé par Zélia.')
  const body = `
${badge ? `<span style="display:inline-block;padding:6px 12px;background:${emailColors.lime};border:2px solid ${emailColors.ink};border-radius:999px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:${emailColors.ink};">${escapeHtml(badge)}</span>` : ''}
<h1 style="margin:20px 0 12px;font-size:28px;line-height:34px;font-weight:800;color:${emailColors.ink};">${escapeHtml(headline)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:24px;color:${emailColors.ink};">${greeting}</p>
${intro ? `<p style="margin:0 0 14px;font-size:16px;line-height:24px;color:${emailColors.muted};">${escapeHtml(intro)}</p>` : ''}
${bodyText ? `<div style="white-space:pre-line;margin:0 0 14px;font-size:16px;line-height:24px;color:${emailColors.ink};">${escapeHtml(bodyText)}</div>` : ''}
${actionUrl && cta ? emailButton(actionUrl, cta) : ''}
${closingText ? `<p style="margin:0 0 12px;font-size:14px;line-height:21px;color:${emailColors.muted};">${escapeHtml(closingText)}</p>` : ''}
<p style="margin:0;font-size:12px;line-height:18px;color:${emailColors.muted};">${escapeHtml(unsubscribeText)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:${emailColors.ink};font-weight:700;">Me désinscrire</a>.</p>`
  return {
    subject,
    html: emailLayout({ preheader, body, footerNote }),
    text: [headline, intro, bodyText, closingText, actionUrl, `Se désinscrire : ${unsubscribeUrl}`].filter(Boolean).join('\n\n')
  }
}
