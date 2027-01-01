import { useEffect, useState } from 'react'

/** Keeps the last value on the screen for a moment after it is gone, so it can
 *  slide away instead of vanishing. Returns [what to show, is it leaving]. */
export function useLeaving(value, ms) {
  const [last, setLast] = useState(value)
  if (value && value !== last) setLast(value)
  useEffect(() => {
    if (value || !last) return
    const timer = setTimeout(() => setLast(null), ms)
    return () => clearTimeout(timer)
  }, [value, last, ms])
  return [value || last, !value && Boolean(last)]
}
