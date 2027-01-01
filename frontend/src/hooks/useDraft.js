// A half-finished form, kept on the phone. Cheap phones close the app when the
// camera opens, and an hour of typing must not be lost.
//
// Later, an AI suggestion (item details from a photo, a restock from an
// invoice) can be put in as a draft too, and she checks it on the same screen.
import { useCallback, useEffect, useRef, useState } from 'react'

/** [value, change, ready]. `change` takes a new value or a function. */
export function useDraft(db, key, initial) {
  const [value, setValue] = useState(initial)
  const [ready, setReady] = useState(false)
  const latest = useRef(value)

  useEffect(() => {
    let gone = false
    db.drafts.get(key).then((row) => {
      if (gone) return
      if (row) {
        latest.current = row.value
        setValue(row.value)
      }
      setReady(true)
    })
    return () => {
      gone = true
    }
  }, [db, key])

  const change = useCallback(
    (next) => {
      latest.current = typeof next === 'function' ? next(latest.current) : next
      setValue(latest.current)
      return db.drafts.put({ key, value: latest.current })
    },
    [db, key],
  )
  return [value, change, ready]
}
