// Small things remembered on this phone: who is logged in, settings and the
// last sales channel. Each one can be watched by the screen.
import { useSyncExternalStore } from 'react'

export function stored(key, fallback) {
  let value = fallback
  try {
    const text = localStorage.getItem(key)
    if (text) value = { ...fallback, ...JSON.parse(text) }
  } catch {
    // Unreadable or blocked: start fresh.
  }
  const listeners = new Set()
  const get = () => value
  const subscribe = (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  const set = (changes) => {
    value = changes === null ? fallback : { ...value, ...changes }
    try {
      if (changes === null) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(value))
    } finally {
      listeners.forEach((listener) => listener()) // also when the phone is full
    }
  }
  return { get, set, subscribe, use: () => useSyncExternalStore(subscribe, get) }
}

export const session = stored('session', { token: null, user: null, shop: null })
export const settings = stored('settings', { wifiOnly: false, lowLevel: 1, view: 'list', placeId: null })
export const lastSale = stored('last-sale', { channelId: null, used: {} })

export function deviceId() {
  let id = localStorage.getItem('device')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('device', id)
  }
  return id
}

/** Only Chrome on Android can tell Wi-Fi from mobile data. */
export const knowsWifi = () => Boolean(globalThis.navigator?.connection?.type)

export function mayUpload() {
  return !settings.get().wifiOnly || !knowsWifi() || navigator.connection.type === 'wifi'
}
