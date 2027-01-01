import { useEffect, useState } from 'react'

/** A button that asks "Are you sure?" in place, with no pop-up. */
export function SureButton({ children, sure, onSure, className = 'button button-quiet' }) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const timer = setTimeout(() => setAsking(false), 4000)
    return () => clearTimeout(timer)
  }, [asking])
  return (
    <button
      type="button"
      className={asking ? `${className} button-sure` : className}
      onClick={() => {
        setAsking(!asking)
        if (asking) onSure()
      }}
    >
      {asking ? sure : children}
    </button>
  )
}
