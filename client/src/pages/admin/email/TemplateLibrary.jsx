import React from 'react'
import { PiEnvelopeSimple, PiPencilSimple } from 'react-icons/pi'
import { RENDERERS } from './studioConfig'

export default function TemplateLibrary({ templates, onEdit }) {
  return <section className="bo-email-template-library">
    <div className="bo-email-template-intro">
      <div><h2>Mes modèles d’email</h2><p className="bo-muted">Un modèle peut être réutilisé par plusieurs flux. Modifie le mail ici, pas dans chaque automation.</p></div>
    </div>
    <div className="bo-email-template-grid">
      {templates.map((template) => <article className="bo-email-template-card" key={template.id}>
        <span className="bo-email-template-icon"><PiEnvelopeSimple aria-hidden="true" /></span>
        <div className="bo-email-template-meta"><span>{RENDERERS[template.renderer]?.label || template.renderer}</span><h3>{template.name}</h3><p>{template.description || 'Modèle Zélia éditable.'}</p><strong>{template.subject}</strong></div>
        <button className="bo-button" type="button" onClick={() => onEdit(template.id)}><PiPencilSimple aria-hidden="true" />Modifier le mail</button>
      </article>)}
      {!templates.length && <p className="bo-empty">Aucun modèle. Crée ton premier email.</p>}
    </div>
  </section>
}
