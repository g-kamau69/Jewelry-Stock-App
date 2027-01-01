// The small building blocks every screen uses.
import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, Minus, Plus, X } from 'lucide-react'
import { arrival, back } from '../lib/router.js'
import { useDragDown } from '../lib/drag.js'
import { lookOf } from '../lib/colours.js'
import { useWide } from '../hooks/useWide.js'

/** The item's code on a paper tag, like the one tied to the piece. */
export function Tag({ code, big }) {
  return (
    <span className={`tag${big ? ' tag-big' : ''}${code ? '' : ' tag-coming'}`}>
      {code ?? 'Code coming'}
    </span>
  )
}

export function Badge({ kind, children }) {
  return <span className={`badge badge-${kind}`}>{children}</span>
}

/** How many are left of one size. */
export function Left({ variant }) {
  const { status, on_hand, reserved } = variant
  if (reserved > 0 && on_hand > 0 && status !== 'check') return <Badge kind={status === 'low' ? 'low' : 'ok'}>{on_hand} left, {reserved} reserved</Badge>
  if (status === 'check') return <Badge kind="check">{on_hand}, check count</Badge>
  if (status === 'sold_out') return <Badge kind="sold_out">Sold out</Badge>
  if (status === 'low') return <Badge kind="low">Low, {on_hand} left</Badge>
  return <Badge kind="ok">{on_hand} left</Badge>
}

export function Page({ title, backTo, children }) {
  const [from] = useState(arrival)
  return (
    <section className={`page page-${from}`}>
      <header className="page-head">
        {backTo && (
          <button className="icon-button" aria-label="Back" onClick={() => back(backTo)}>
            <ArrowLeft size={22} aria-hidden />
          </button>
        )}
        <h1>{title}</h1>
      </header>
      <div className="page-body">{children}</div>
    </section>
  )
}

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

export function Field({ label, hint, error, children }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {error ? <p className="error">{error}</p> : hint && <p className="hint">{hint}</p>}
    </div>
  )
}

export function TextField({ label, hint, error, value, onChange, ...input }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id) => (
        <input
          id={id}
          value={value}
          aria-invalid={Boolean(error)}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
          {...input}
        />
      )}
    </Field>
  )
}

export const MoneyField = (props) => <TextField inputMode="decimal" placeholder="KSh" {...props} />

/** Only digits, as text, so the box can be empty while typing. */
export const NumberField = ({ onChange, ...props }) => (
  <TextField
    inputMode="numeric"
    maxLength={5}
    onChange={(text) => onChange(text.replace(/\D/g, ''))}
    {...props}
  />
)

export function Stepper({ label, value, onChange, min = 1 }) {
  const number = Number(value) || 0
  return (
    <Field label={label}>
      {(id) => (
        <div className="stepper">
          <button type="button" aria-label="One less" disabled={number <= min} onClick={() => onChange(String(number - 1))}>
            <Minus size={20} aria-hidden />
          </button>
          <input
            id={id}
            inputMode="numeric"
            maxLength={5}
            autoComplete="off"
            value={value}
            onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
          />
          <button type="button" aria-label="One more" onClick={() => onChange(String(number + 1))}>
            <Plus size={20} aria-hidden />
          </button>
        </div>
      )}
    </Field>
  )
}

/** Pick one from a few. */
export function Choice({ label, options, value, onChange, children }) {
  const id = useId()
  return (
    <div className="field" role="radiogroup" aria-labelledby={id}>
      <span className="label" id={id}>{label}</span>
      <div className="chips">
        {options.map(([key, name]) => (
          <button
            type="button"
            key={key}
            role="radio"
            aria-checked={value === key}
            className="chip"
            onClick={() => onChange(key)}
          >
            {name}
          </button>
        ))}
        {children}
      </div>
    </div>
  )
}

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

export function Notice({ children }) {
  return <p className="notice">{children}</p>
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  )
}

/** A dot in the colour of the piece, when we know that colour. */
export function Swatch({ colour }) {
  const look = lookOf(colour)
  return look && <span className="swatch" style={{ background: look }} aria-hidden />
}
