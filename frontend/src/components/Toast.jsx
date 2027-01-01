import { useEffect, useSyncExternalStore } from 'react'
import { useLeaving } from '../lib/leaving.js'

let current = null
let count = 0
const listeners = new Set()
const show = (next) => {
  current = next
  listeners.forEach((listener) => listener())
}

/** Show a short message . With an Undo button, it stays for 5 seconds. */
export function say(text, undo) {
  show({ id: ++count, text, undo })
}

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function Toast() {
  const toast = useSyncExternalStore(subscribe, () => current)
  const [shown, leaving] = useLeaving(toast, 240)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => show(null), toast.undo ? 5000 : 3000)
    return () => clearTimeout(timer)
  }, [toast])
  return (
    <div className="toast-place" role="status">
      {shown && (
        <div className={leaving ? 'toast toast-leaving' : 'toast'} key={shown.id}>
          <span>{shown.text}</span>
          {shown.undo && (
            <button
              disabled={leaving}
              onClick={() => {
                show(null)
                shown.undo()
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  )
}
