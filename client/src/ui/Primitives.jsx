import React from 'react'

function joinClassNames(...names) {
  return names.filter(Boolean).join(' ')
}

export function Container({ as: Component = 'div', size = 'wide', className = '', ...props }) {
  return (
    <Component
      className={joinClassNames('ui-container', size !== 'wide' && `ui-container--${size}`, className)}
      {...props}
    />
  )
}

export function Button({ as: Component = 'button', variant = 'primary', className = '', type, ...props }) {
  return (
    <Component
      className={joinClassNames('zelia-button', variant === 'lime' && 'zelia-button--lime', variant === 'secondary' && 'zelia-button--secondary', className)}
      {...(Component === 'button' ? { type: type || 'button' } : {})}
      {...props}
    />
  )
}

export function Card({ as: Component = 'section', tone = '', quiet = false, className = '', ...props }) {
  return (
    <Component
      className={joinClassNames('zelia-card', tone && `ui-card--${tone}`, quiet && 'ui-card--quiet', className)}
      {...props}
    />
  )
}

export function Badge({ tone = '', className = '', ...props }) {
  return <span className={joinClassNames('ui-badge', tone && `ui-badge--${tone}`, className)} {...props} />
}

export function PageIntro({ eyebrow, title, description, actions, className = '', children }) {
  return (
    <header className={joinClassNames('ui-page-intro', className)}>
      {eyebrow && <p className="ui-eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
      {actions && <div className="ui-actions">{actions}</div>}
      {children}
    </header>
  )
}

export function Field({ label, htmlFor, hint, error, className = '', children, ...props }) {
  return (
    <label className={joinClassNames('ui-field', className)} htmlFor={htmlFor} {...props}>
      <span>{label}</span>
      {children}
      {hint && <span className="ui-field__hint">{hint}</span>}
      {error && <span className="ui-field__error" role="alert">{error}</span>}
    </label>
  )
}

export function Feedback({ tone = 'info', className = '', role, children, ...props }) {
  return (
    <div
      className={joinClassNames('ui-feedback', tone !== 'info' && `ui-feedback--${tone}`, className)}
      role={role || (tone === 'error' ? 'alert' : 'status')}
      {...props}
    >
      {children}
    </div>
  )
}

export function State({ title, description, actions, className = '', icon }) {
  return (
    <div className={joinClassNames('ui-state', className)}>
      {icon}
      <h1>{title}</h1>
      {description && <p>{description}</p>}
      {actions && <div className="ui-actions">{actions}</div>}
    </div>
  )
}

export function LoadingState({ label = 'Chargement…', className = '' }) {
  return (
    <div className={joinClassNames('ui-state', className)} role="status" aria-live="polite">
      <span className="ui-spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  )
}
