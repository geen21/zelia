// Email-safe HTML: tables + inline styles only (Gmail/Outlook strip <style> and modern CSS).
const colors = { ink: '#15151b', muted: '#505663', cream: '#fffbf7', lime: '#c1ff72', pink: '#f68fff', line: '#25252c' }

export const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

export function emailLayout({ preheader, body, footerNote }) {
  const footer = footerNote === undefined || footerNote === null
    ? 'Vous recevez cet email car un accès à l’espace écoles Zélia a été créé pour cette adresse.'
    : String(footerNote)
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>Zélia</title>
</head>
<body style="margin:0;padding:0;background:${colors.cream};font-family:Arial,Helvetica,sans-serif;color:${colors.ink};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${colors.cream};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 0 20px 4px;font-size:28px;font-weight:800;letter-spacing:-0.5px;color:${colors.ink};">
Zélia<span style="color:${colors.pink};">.</span>
</td></tr>
<tr><td style="background:#ffffff;border:2px solid ${colors.line};border-radius:20px;box-shadow:6px 6px 0 ${colors.ink};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="height:10px;line-height:10px;font-size:0;background:${colors.lime};border-radius:18px 18px 0 0;">&nbsp;</td></tr>
<tr><td style="padding:32px 32px 28px 32px;">${body}</td></tr>
</table>
</td></tr>
<tr><td style="padding:24px 8px 0 8px;font-size:12px;line-height:18px;color:${colors.muted};text-align:center;">
Zélia, l’orientation qui te ressemble.<br>
${escapeHtml(footer)}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
}

export function emailButton(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0;">
<tr><td style="background:${colors.lime};border:2px solid ${colors.ink};border-radius:999px;">
<a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:700;color:${colors.ink};text-decoration:none;">${escapeHtml(label)}</a>
</td></tr>
</table>`
}

export const emailColors = colors

export function schoolInvitationEmail({ actionLink, schoolName, role, validityDays = 7 }) {
  const school = schoolName ? `<strong>${escapeHtml(schoolName)}</strong>` : 'votre établissement'
  const intro = role === 'member'
    ? `Vous avez été invité·e à rejoindre l’espace de ${school} sur Zélia.`
    : `L’espace de ${school} sur Zélia est prêt.`
  const validityNotice = validityDays == null
    ? `Ce lien est <strong style="color:${colors.ink};">personnel et temporaire</strong> : ne le transférez pas.`
    : `Ce lien est <strong style="color:${colors.ink};">personnel</strong> et reste valable ${Number(validityDays)} jours, jusqu’à l’activation de votre compte : ne le transférez pas.`
  const body = `
<span style="display:inline-block;padding:6px 12px;background:${colors.pink};border:2px solid ${colors.ink};border-radius:999px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:${colors.ink};">Espace écoles</span>
<h1 style="margin:20px 0 12px 0;font-size:26px;line-height:32px;font-weight:800;color:${colors.ink};">Bienvenue sur Zélia 👋</h1>
<p style="margin:0 0 12px 0;font-size:16px;line-height:24px;color:${colors.ink};">${intro}</p>
<p style="margin:0;font-size:16px;line-height:24px;color:${colors.muted};">Vous pourrez y suivre les élèves intéressés par vos formations, gérer vos demandes et inviter votre équipe.</p>
${emailButton(actionLink, 'Activer mon accès')}
<p style="margin:0 0 8px 0;font-size:14px;line-height:21px;color:${colors.muted};">Vous choisirez votre mot de passe à l’étape suivante. ${validityNotice}</p>
<p style="margin:20px 0 0 0;padding-top:16px;border-top:1px solid #e5e7eb;font-size:12px;line-height:18px;color:${colors.muted};">Le lien a expiré ? Demandez un nouvel email depuis la page de connexion de l’espace écoles (« Recevoir un nouveau lien »).</p>`
  return {
    subject: 'Votre accès à l’espace écoles Zélia',
    html: emailLayout({ preheader: 'Activez votre accès à l’espace écoles Zélia.', body })
  }
}

export function parentKitEmail({ firstName, downloadUrl }) {
  const greeting = firstName ? `Bonjour ${escapeHtml(firstName)},` : 'Bonjour,'
  const body = `
<span style="display:inline-block;padding:6px 12px;background:${colors.lime};border:2px solid ${colors.ink};border-radius:999px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:${colors.ink};">Kit gratuit · Parents</span>
<h1 style="margin:20px 0 12px 0;font-size:26px;line-height:32px;font-weight:800;color:${colors.ink};">Votre kit de l’allié orientation est prêt</h1>
<p style="margin:0 0 12px 0;font-size:16px;line-height:24px;color:${colors.ink};">${greeting}</p>
<p style="margin:0 0 12px 0;font-size:16px;line-height:24px;color:${colors.muted};">Merci pour votre demande ! Retrouvez ci-dessous vos 7 fiches pratiques, les 8 dates clés Parcoursup 2027 et les 3 prompts IA prêts à copier pour accompagner votre ado sans conflit.</p>
${emailButton(downloadUrl, 'Télécharger le kit (PDF)')}
<p style="margin:0;font-size:14px;line-height:21px;color:${colors.muted};">Besoin d’aller plus loin avec une session d’une heure en direct ? Répondez simplement à cet email ou écrivez à <a href="mailto:nicolas.wiegele@zelia.io" style="color:${colors.ink};font-weight:700;">nicolas.wiegele@zelia.io</a>.</p>`
  return {
    subject: 'Votre kit gratuit Zélia — Le kit de l’allié orientation (PDF)',
    html: emailLayout({
      preheader: 'Téléchargez votre PDF : 7 fiches pratiques, 8 dates Parcoursup 2027 et 3 prompts IA.',
      body,
      footerNote: 'Vous recevez cet email suite à votre demande du kit parents sur zelia.io. Pour vous désinscrire, répondez simplement « STOP ».'
    })
  }
}

export function schoolDemoRequestEmail({ schoolName, firstName, lastName, email, phone, message }) {
  const fullName = [firstName, lastName].filter(Boolean).join(' ')
  const rows = [
    ['Établissement', schoolName],
    ['Contact', fullName],
    ['Email professionnel', email],
    ...(phone ? [['Téléphone', phone]] : []),
    ...(message ? [['Message', message]] : [])
  ]
  const detailsHtml = rows.map(([label, value]) => `
<tr>
  <td style="padding:8px 12px 8px 0;font-size:13px;font-weight:700;color:${colors.muted};vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>
  <td style="padding:8px 0;font-size:14px;color:${colors.ink};vertical-align:top;">${escapeHtml(value)}</td>
</tr>`).join('')
  const body = `
<span style="display:inline-block;padding:6px 12px;background:${colors.pink};border:2px solid ${colors.ink};border-radius:999px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:${colors.ink};">Demande de démo école</span>
<h1 style="margin:20px 0 12px 0;font-size:24px;line-height:30px;font-weight:800;color:${colors.ink};">Nouvelle demande de démo — ${escapeHtml(schoolName)}</h1>
<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:${colors.muted};">Un établissement vient de demander une démonstration depuis la page Écoles de Zélia.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 20px 0;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;">
${detailsHtml}
</table>
<p style="margin:0;font-size:13px;line-height:20px;color:${colors.muted};">Vous pouvez répondre directement à cet email pour contacter ${escapeHtml(fullName || email)}.</p>`
  return {
    subject: `[Zélia Écoles] Demande de démo — ${schoolName}`,
    html: emailLayout({
      preheader: `${fullName || email} (${schoolName}) souhaite une démo de l'espace écoles Zélia.`,
      body,
      footerNote: 'Notification automatique envoyée depuis la page Écoles sur zelia.io.'
    })
  }
}
