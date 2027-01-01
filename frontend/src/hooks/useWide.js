import { useSyncExternalStore } from 'react'

// The same width and height as the laptop part of styles.css.
const wide = window.matchMedia('(min-width: 900px) and (min-height: 500px)')

const subscribe = (listener) => {
  wide.addEventListener('change', listener)
  return () => wide.removeEventListener('change', listener)
}

/** Is this a laptop-sized screen? */
export const useWide = () => useSyncExternalStore(subscribe, () => wide.matches)
