import React, { useEffect, useState } from 'react'
import { adminApi, adminError } from '../../../lib/adminApi'

export function useEmailPreview(url, body) {
  const key = body && JSON.stringify(body)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const { data } = await adminApi.post(url, JSON.parse(key), { signal: controller.signal })
        if (!controller.signal.aborted) setResult({ key, url, data })
      } catch (failure) {
        if (!controller.signal.aborted) setResult({ key, url, error: adminError(failure) })
      }
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [url, key])
  return result?.key === key && result?.url === url ? result : {}
}

export default function EmailPreview({ preview }) {
  if (preview.error) return <p role="alert" className="bo-error">{preview.error}</p>
  return <aside className="bo-email-template-preview">
    <div><h3>Aperçu automatique</h3><strong>{preview.data?.subject}</strong></div>
    <div className="bo-email-preview">
      {preview.data ? <iframe title="Aperçu de l’email" sandbox="" srcDoc={preview.data.html} /> : <p role="status">Préparation de l’aperçu…</p>}
    </div>
  </aside>
}
