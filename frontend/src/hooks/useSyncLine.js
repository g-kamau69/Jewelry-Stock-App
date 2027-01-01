import { useEffect, useState, useSyncExternalStore } from 'react'

/** "Synced 2 min ago", "3 changes waiting" or "Offline". */
export function useSyncLine({ sync, waiting, lastSync }) {
  const { offline, trouble, clockOff } = useSyncExternalStore(sync.subscribe, sync.get)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [lastSync])
  const changes = waiting === 1 ? '1 change waiting' : `${waiting} changes waiting`
  let text
  if (offline) text = waiting ? `Offline, ${changes}` : 'Offline'
  else if (waiting) text = changes
  else if (!lastSync) text = 'Getting your stock'
  else {
    const minutes = Math.max(0, Math.floor((now - lastSync) / 60_000))
    text =
      minutes < 1 ? 'Synced just now'
      : minutes < 60 ? `Synced ${minutes} min ago`
      : minutes < 1440 ? `Synced ${Math.floor(minutes / 60)} h ago`
      : `Synced ${Math.floor(minutes / 1440)} days ago`
  }
  return { text, offline, trouble, clockOff }
}
