// The address bar decides the screen, so the phone's Back button always works:
// it closes a sheet before it leaves a screen.
import { useSyncExternalStore } from 'react'

const listeners = new Set()
const changed = () => listeners.forEach((listener) => listener())
let depthNow = 0
let arrived = 'tab'
if (typeof window !== 'undefined') {
  depthNow = history.state?.depth ?? 0
  history.scrollRestoration = 'manual' // the app puts the list back itself
  window.addEventListener('popstate', () => {
    const depth = history.state?.depth ?? 0
    if (depth !== depthNow) arrived = depth < depthNow ? 'back' : 'forward'
    depthNow = depth
    changed()
  })
  window.addEventListener('hashchange', changed)
}

/** How the last screen was reached: "forward", "back" or "tab". Pages slide in
 *  from that side. */
export const arrival = () => arrived

export function go(path, { replace = false, by = replace ? 'tab' : 'forward' } = {}) {
  const depth = history.state?.depth ?? 0
  if (replace) history.replaceState({ depth }, '', `#${path}`)
  else history.pushState({ depth: depth + 1 }, '', `#${path}`)
  depthNow = history.state.depth
  arrived = by
  changed()
}

export function back(fallback = '/items') {
  if (history.state?.depth) history.back()
  else go(fallback, { replace: true, by: 'back' })
}

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** "#/items/12/sell" -> ["items", "12", "sell"] */
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  return parts.length ? parts : ['items']
}
