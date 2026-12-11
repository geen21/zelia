import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

function scrollTopOnRouteChange(hash) {
  if (hash) {
    const target = document.getElementById(hash.slice(1))
    if (target) {
      target.scrollIntoView({ block: 'start', behavior: 'auto' })
      return
    }
  }

  window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  document.querySelectorAll('.zelia-app-viewport').forEach((container) => {
    container.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  })
}

export default function RouteScrollManager() {
  const { hash, key, pathname } = useLocation()
  const navigationType = useNavigationType()
  const previousPathname = useRef(pathname)

  useLayoutEffect(() => {
    if (previousPathname.current === pathname) return
    previousPathname.current = pathname

    if (navigationType === 'POP') return

    const frame = window.requestAnimationFrame(() => scrollTopOnRouteChange(hash))
    return () => window.cancelAnimationFrame(frame)
  }, [hash, key, navigationType, pathname])

  return null
}
