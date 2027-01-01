import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { arrival } from '../lib/router.js'
import { useDragDown } from '../lib/drag.js'
import { useWide } from '../hooks/useWide.js'

/** A panel from the bottom, or from the right on a laptop. Back, Escape, a tap outside and a pull down all
 *  close it. `view` names what is inside: when it changes, the new part slides
 *  in and the panel itself stays. A form is not `draggable`, so that a slip of
 *  the thumb does not lose what she typed. */
export function Sheet({ title, onClose, leaving, view, draggable, children }) {
  const panel = useRef(null)
  const close = useRef(onClose)
  const [first] = useState(view)
  const [seen, setSeen] = useState({ view, from: null })
  if (seen.view !== view) setSeen({ view, from: arrival() })
  const lastClose = useRef(-1000)
  useEffect(() => {
    // A double tap must not go back two screens.
    close.current = () => {
      if (leaving || performance.now() - lastClose.current < 350) return
      lastClose.current = performance.now()
      onClose()
    }
  })
  const side = useWide()
  useDragDown(panel, close, draggable && !leaving && !side)
  useEffect(() => {
    document.body.classList.toggle('no-scroll', !leaving)
  }, [leaving])
  useEffect(() => {
    if (view === first && !seen.from) return
    panel.current.scrollTop = 0
    panel.current.focus({ preventScroll: true })
  }, [view, first, seen.from])
  useEffect(() => {
    const before = document.activeElement
    panel.current.focus()
    const key = (event) => event.key === 'Escape' && close.current()
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      document.body.classList.remove('no-scroll')
      before?.focus?.({ preventScroll: true })
    }
  }, [])
  return (
    <div className={leaving ? 'scrim scrim-leaving' : 'scrim'} onClick={(event) => event.target === event.currentTarget && close.current()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
        {draggable && !side && <span className="handle" aria-hidden />}
        <button className="icon-button sheet-close" aria-label="Close" onClick={() => close.current()}>
          <X size={22} aria-hidden />
        </button>
        <div className={`sheet-view${seen.from ? ` page-${seen.from}` : ''}`} key={view}>
          {children}
        </div>
      </div>
    </div>
  )
}
