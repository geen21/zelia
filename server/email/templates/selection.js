import { emailButton, emailColors, emailLayout, escapeHtml } from '../../utils/emailTemplates.js'
import { automationSetting, contentSetting } from './content.js'

function formationCard(item, partner = false, linkLabel = 'Voir la formation') {
  const school = [item.schoolName, item.city].filter(Boolean).join(' · ')
  return `<tr>
<td style="padding:14px 16px;border:1px solid ${emailColors.line};border-radius:14px;background:${partner ? '#fff7ff' : '#ffffff'};">
<div style="font-size:16px;line-height:22px;font-weight:800;color:${emailColors.ink};">${escapeHtml(item.title || 'Formation Zélia')}</div>
${school ? `<div style="margin-top:4px;font-size:13px;line-height:19px;color:${emailColors.muted};">${escapeHtml(school)}</div>` : ''}
${item.url && linkLabel ? `<a href="${escapeHtml(item.url)}" style="display:inline-block;margin-top:10px;font-size:13px;line-height:19px;font-weight:700;color:${emailColors.ink};text-decoration:underline;text-underline-offset:3px;">${escapeHtml(linkLabel)}</a>` : ''}
</td>
</tr><tr><td style="height:10px;font-size:0;line-height:10px;">&nbsp;</td></tr>`
}

function formationTable(items, partner = false, linkLabel = 'Voir la formation') {
  if (!items.length) return ''
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${items.map((item) => formationCard(item, partner, linkLabel)).join('')}</table>`
}

export function selectionRecapEmail({
  automation,
  firstName,
  selections,
  partners,
  actionUrl,
  unsubscribeUrl
}) {
  const greeting = firstName ? `Bonjour ${escapeHtml(firstName)},` : 'Bonjour,'
  const subject = automationSetting(automation, 'subject', 'Tes formations retenues sur Zélia')
  const preheader = automationSetting(automation, 'preheader', 'Retrouve tes formations et nos pistes partenaires.')
  const intro = automationSetting(automation, 'intro_text', 'Tu peux retrouver ici les formations qui t’intéressent, avec deux pistes partenaires adaptées à ton profil.')
  const cta = automationSetting(automation, 'cta_label', 'Revoir mes formations')
  const badge = contentSetting(automation, 'badge', 'Tes choix')
  const headline = contentSetting(automation, 'headline', 'Tes formations sont bien retenues.')
  const selectionsHeading = contentSetting(automation, 'selectionsHeading', 'Tes formations retenues')
  const partnersHeading = contentSetting(automation, 'partnersHeading', 'Deux pistes partenaires pour toi')
  const singlePartnerHeading = contentSetting(automation, 'singlePartnerHeading', 'Une autre piste partenaire')
  const linkLabel = contentSetting(automation, 'linkLabel', 'Voir la formation')
  const closingText = contentSetting(automation, 'closingText', 'Tu peux modifier tes choix dans ton espace.')
  const unsubscribeText = contentSetting(automation, 'unsubscribeText', 'Pour ne plus recevoir ces emails :')
  const footerNote = contentSetting(automation, 'footerNote', 'Vous recevez cet email suite à la confirmation de vos formations sur Zélia.')
  const partnerHeadingText = partners.length === 1 ? singlePartnerHeading : partnersHeading
  const partnerHeading = partners.length && partnerHeadingText
    ? `<h2 style="margin:24px 0 12px;font-size:20px;line-height:26px;font-weight:800;color:${emailColors.ink};">${escapeHtml(partnerHeadingText)}</h2>`
    : ''
  const body = `
${badge ? `<span style="display:inline-block;padding:6px 12px;background:${emailColors.pink};border:2px solid ${emailColors.ink};border-radius:999px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:${emailColors.ink};">${escapeHtml(badge)}</span>` : ''}
<h1 style="margin:20px 0 12px;font-size:28px;line-height:34px;font-weight:800;color:${emailColors.ink};">${escapeHtml(headline)}</h1>
<p style="margin:0 0 12px;font-size:16px;line-height:24px;color:${emailColors.ink};">${greeting}</p>
<p style="margin:0 0 20px;font-size:16px;line-height:24px;color:${emailColors.muted};">${escapeHtml(intro)}</p>
${selectionsHeading ? `<h2 style="margin:4px 0 12px;font-size:20px;line-height:26px;font-weight:800;color:${emailColors.ink};">${escapeHtml(selectionsHeading)}</h2>` : ''}
${formationTable(selections, false, linkLabel)}
${partnerHeading}
${formationTable(partners, true, linkLabel)}
${emailButton(actionUrl, cta)}
${closingText ? `<p style="margin:0 0 8px;font-size:14px;line-height:21px;color:${emailColors.muted};">${escapeHtml(closingText)}</p>` : ''}
<p style="margin:0;font-size:12px;line-height:18px;color:${emailColors.muted};">${escapeHtml(unsubscribeText)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:${emailColors.ink};font-weight:700;">Me désinscrire</a>.</p>`
  return {
    subject,
    html: emailLayout({
      preheader,
      body,
      footerNote
    }),
    text: [
      headline,
      intro,
      closingText,
      ...selections.map((item) => `- ${item.title}${item.schoolName ? ` — ${item.schoolName}` : ''}`),
      ...(partners.length ? ['Pistes partenaires :'] : []),
      ...partners.map((item) => `- ${item.title}${item.schoolName ? ` — ${item.schoolName}` : ''}`),
      actionUrl,
      `Se désinscrire : ${unsubscribeUrl}`
    ].join('\n')
  }
}
