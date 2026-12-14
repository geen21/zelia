// Persisted URLs must not change when a formation title is enriched or renamed.
export function getPinnedFormationSlug(row = {}) {
  if (row.canonical_slug === null || row.canonical_slug === undefined) return null
  const slug = row.canonical_slug
  // The detail API retains the requested session's id but links to the active one.
  const id = row.canonical_id ?? row.id
  if (typeof slug !== 'string' || slug.length > 200 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
    || !/^\d+$/.test(String(id)) || !slug.endsWith(`-${id}`)) {
    throw new Error('Invalid persisted formation canonical URL')
  }
  return slug
}
