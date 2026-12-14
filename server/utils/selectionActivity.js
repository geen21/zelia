import { randomUUID } from 'node:crypto'

// Long polls carry only an invalidation token. The dashboards re-read their
// authorized, filtered data, including when a selection has just disappeared.
const channels = new Map()

function channelFor(scope) {
  const key = String(scope)
  if (!channels.has(key)) channels.set(key, { revision: '0', waiting: new Set() })
  return channels.get(key)
}

export function publishSelectionActivity(companyIds) {
  for (const scope of new Set(['admin', ...companyIds])) {
    const channel = channelFor(scope)
    channel.revision = randomUUID()
    for (const finish of channel.waiting) finish()
  }
}

export function waitForSelectionActivity(req, res, scope) {
  if (res.destroyed) return
  const channel = channelFor(scope)
  const send = () => res.json({ revision: channel.revision })
  if (req.query.after !== channel.revision) return send()

  const cleanup = () => {
    clearTimeout(timer)
    channel.waiting.delete(finish)
  }
  const finish = () => {
    cleanup()
    if (!res.destroyed) send()
  }
  const timer = setTimeout(finish, 25000)
  channel.waiting.add(finish)
  res.once('close', cleanup)
}
