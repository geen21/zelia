export function automationSetting(automation, key, fallback) {
  const value = automation?.[key]
  return typeof value === 'string' ? value.trim() : fallback
}

export function contentSetting(automation, key, fallback) {
  const value = automation?.content?.[key]
  return typeof value === 'string' ? value.trim() : fallback
}

export function interpolateContent(value, variables = {}) {
  return String(value || '').replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (token, key) => (
    Object.hasOwn(variables, key) ? String(variables[key]) : token
  ))
}
