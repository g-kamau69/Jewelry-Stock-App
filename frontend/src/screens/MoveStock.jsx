import { useState } from 'react'
import { X } from 'lucide-react'
import { countAt } from '../lib/places.js'
import { back } from '../lib/router.js'
import { useDraft } from '../hooks/useDraft.js'
import { useShop } from '../shop.js'
import { ItemPicker } from '../components/ItemPicker.jsx'
import { Page } from '../components/Page.jsx'
import { Thumb } from '../components/Photos.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { Stepper } from '../components/Stepper.jsx'
import { Tag } from '../components/Tag.jsx'
import { say } from '../components/Toast.jsx'

const EMPTY = { from: null, to: null, lines: [] }
const TITLE = 'Move stock'
const pieces = (count) => (count === 1 ? '1 piece' : `${count} pieces`)

/** Carry pieces from one place to another. The sum stays the same. */
export default function MoveStock({ itemId }) {
  const { db, items, places, here, actions, loading } = useShop()
  const [draft, setDraft, ready] = useDraft(db, 'move', EMPTY)
  const [error, setError] = useState(null)
  if (!ready || loading) return <Page title={TITLE} backTo="/more" />
  if (places.length < 2) return <Page title={TITLE} backTo="/more"><p>Add a second place first, under More, Places.</p></Page>

  const known = (id) => places.find((place) => place.id === id)
  const from = known(draft.from) ?? here
  const other = known(draft.to)
  const to = other && other !== from ? other : places.find((place) => place !== from)

  const variants = new Map()
  for (const item of items.values()) for (const variant of item.variants) variants.set(variant.id, { item, variant })
  const lines = draft.lines.filter((line) => variants.has(line.variant_id))
  const picked = new Set(lines.map((line) => line.variant_id))
  const total = lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0)

  const change = (fields) => setDraft((old) => ({ ...old, ...fields }))
  const setLines = (work) => setDraft((old) => ({ ...old, lines: work(old.lines) }))
  const pick = (_item, variant) => {
    if (picked.has(variant.id)) return say(`${variant.code ?? variant.label} is already in the list`)
    setLines((old) => [{ variant_id: variant.id, qty: '1' }, ...old])
  }

  const save = async () => {
    if (lines.some((line) => !Number(line.qty))) return setError('Every line needs a number of pieces')
    const moved = lines.map((line) => ({ variant_id: line.variant_id, qty: Number(line.qty) })).reverse()
    await actions.transfer({ from, to, lines: moved })
    setDraft(EMPTY)
    say(`${pieces(total)} moved to ${to.name}`, () => actions.transfer({ from: to, to: from, lines: moved }))
    back('/items')
  }

  const start = items.get(itemId)
  return (
    <Page title={TITLE} backTo="/more">
      <PlaceChoice label="From" value={from.id} onChange={(id) => change({ from: id, to: id === to.id ? from.id : to.id })} />
      <PlaceChoice label="To" value={to.id} without={from.id} onChange={(id) => change({ from: from.id, to: id })} />
      <ItemPicker onPick={pick} picked={picked} start={start ? (start.code ?? start.name) : ''} placeId={from.id} />
      {!lines.length && <p className="hint">Tap the photo of each piece you are moving, or search for it.</p>}
      <ul className="restock-lines">
        {lines.map((line) => {
          const { item, variant } = variants.get(line.variant_id)
          const there = countAt(variant, from.id)
          return (
            <li key={line.variant_id}>
              <div className="line-title">
                <Thumb photo={item.photos[0]} code={null} />
                <Tag code={variant.code} />
                <span className="name">{item.name}, {variant.label}</span>
                <button className="icon-button" aria-label={`Remove ${variant.code ?? item.name}`} onClick={() => setLines((old) => old.filter((l) => l.variant_id !== line.variant_id))}>
                  <X size={20} aria-hidden />
                </button>
              </div>
              <Stepper label="How many" value={line.qty} onChange={(qty) => setLines((old) => old.map((l) => (l.variant_id === line.variant_id ? { ...l, qty } : l)))} />
              {Number(line.qty) > there && (
                <p className="hint">The app says {Math.max(0, there)} at {from.name}. You can still move it, and it will show Check count.</p>
              )}
            </li>
          )
        })}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      {lines.length > 0 && <button className="button button-wide" onClick={save}>Move {pieces(total)} to {to.name}</button>}
    </Page>
  )
}
