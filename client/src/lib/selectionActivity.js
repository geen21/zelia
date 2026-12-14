import { useSyncExternalStore } from 'react'

// Share a single authenticated long poll between the list, its open record
// and the counters. A new revision invalidates data, never authorizes a read.
export function createSelectionActivity(client, path) {
  const listeners = new Set()
  let after = '0'
  let revision = 0
  let timer
  let controller
  let lastRead = Date.now()

  function refresh() {
    lastRead = Date.now()
    revision++
    for (const listener of listeners) listener()
  }

  async function poll() {
    controller = new AbortController()
    const { signal } = controller
    let delay = 500
    try {
      const { data } = await client.get(path, { params: { after }, timeout: 32000, signal })
      if (signal.aborted) return
      if (typeof data?.revision !== 'string') throw new Error('Invalid activity revision')
      // Periodically reconcile with the database even if a server restart lost a signal.
      if (data.revision !== after || Date.now() - lastRead >= 60000) refresh()
      after = data.revision
    } catch (error) {
      if (signal.aborted) return
      console.warn('Selection updates interrupted', error.response?.status || error.name)
      delay = 15000
      refresh()
    }
    if (!signal.aborted) timer = setTimeout(poll, delay)
  }

  function stop() {
    clearTimeout(timer)
    controller?.abort()
  }

  function visibilityChanged() {
    stop()
    if (!document.hidden) {
      refresh()
      poll()
    }
  }

  return {
    getSnapshot: () => revision,
    subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) {
        document.addEventListener('visibilitychange', visibilityChanged)
        if (!document.hidden) poll()
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          stop()
          document.removeEventListener('visibilitychange', visibilityChanged)
        }
      }
    }
  }
}

const idle = { subscribe: () => () => {}, getSnapshot: () => 0 }

export function useSelectionActivity(activity) {
  const store = activity || idle
  return useSyncExternalStore(store.subscribe, store.getSnapshot, idle.getSnapshot)
}
