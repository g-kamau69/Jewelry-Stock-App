import { useState } from 'react'
import { X } from 'lucide-react'
import { money, readMoney } from '../lib/money.js'
import { go } from '../lib/router.js'
import { useDraft } from '../hooks/useDraft.js'
import { useShop } from '../shop.js'
import { Thumb } from '../components/Photos.jsx'
import { ItemPicker } from '../components/ItemPicker.jsx'
import { say } from '../components/Toast.jsx'
import { MoneyField, TextField } from '../components/fields.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { Page } from '../components/Page.jsx'
import { Stepper } from '../components/Stepper.jsx'
import { SureButton } from '../components/SureButton.jsx'
import { Tag } from '../components/Tag.jsx'

const EMPTY = { supplier: '', lines: [] }

export default function Restock({ itemId }) {
  const { db, items, places, here, actions, loading } = useShop()
  const [draft, setDraft, ready] = useDraft(db, 'restock', EMPTY)
  const [error, setError] = useState(null)
  if (!ready || loading) return <Page title="Restock" />

  // Newest line first, right under the search. A size that is gone is skipped.
  const variants = new Map()
  for (const item of items.values()) for (const variant of item.variants) variants.set(variant.id, { item, variant })
  const lines = draft.lines.filter((line) => variants.has(line.variant_id))
  const picked = new Set(lines.map((line) => line.variant_id))

  const change = (id, fields) =>
    setDraft((old) => ({ ...old, lines: old.lines.map((l) => (l.variant_id === id ? { ...l, ...fields } : l)) }))
  const pick = (_item, variant) => {
    if (picked.has(variant.id)) return say(`${variant.code ?? variant.label} is already in the list`)
    setDraft((old) => ({ ...old, lines: [{ variant_id: variant.id, qty: '1', cost: '' }, ...old.lines] }))
  }

  const placeId = places.find((place) => place.id === draft.placeId)?.id ?? here?.id
  const pieces = lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0)
  const cost = lines.reduce((sum, line) => sum + (readMoney(line.cost) ?? 0) * (Number(line.qty) || 0), 0)

  const save = async () => {
    const ready = lines.map((line) => ({
      variant_id: line.variant_id,
      qty: Number(line.qty),
      unit_cost_cents: readMoney(line.cost),
    }))
    if (ready.some((line) => !line.qty)) return setError('Every line needs a number of pieces')
    if (ready.some((line) => line.unit_cost_cents === undefined)) return setError('A buying price looks wrong. Type it like 650')
    await actions.restock({ lines: ready.reverse(), supplier: draft.supplier.trim() || null, placeId })
    setDraft(EMPTY)
    say(pieces === 1 ? '1 piece added to stock' : `${pieces} pieces added to stock`)
    go('/items')
  }

  const start = items.get(itemId)
  return (
    <Page title="Restock">
      <ItemPicker onPick={pick} picked={picked} start={start ? (start.code ?? start.name) : ''} />
      {!lines.length && <p className="hint">Tap the photo of each piece that came in, or search for it. The list is kept if you leave this screen.</p>}
      <ul className="restock-lines">
        {lines.map((line) => {
          const { item, variant } = variants.get(line.variant_id)
          return (
            <li key={line.variant_id}>
              <div className="line-title">
                <Thumb photo={item.photos[0]} code={null} />
                <Tag code={variant.code} />
                <span className="name">{item.name}, {variant.label}</span>
                <button
                  className="icon-button"
                  aria-label={`Remove ${variant.code ?? item.name}`}
                  onClick={() => setDraft((old) => ({ ...old, lines: old.lines.filter((l) => l.variant_id !== line.variant_id) }))}
                >
                  <X size={20} aria-hidden />
                </button>
              </div>
              <div className="pair">
                <Stepper label="How many came" value={line.qty} onChange={(qty) => change(line.variant_id, { qty })} />
                <MoneyField
                  label="Paid for one"
                  placeholder="Optional"
                  value={line.cost}
                  error={readMoney(line.cost) === undefined ? 'Type it like 650' : undefined}
                  onChange={(cost) => change(line.variant_id, { cost })}
                />
              </div>
            </li>
          )
        })}
      </ul>
      {lines.length > 0 && (
        <>
          <PlaceChoice label="Where it goes" value={placeId} onChange={(id) => setDraft((old) => ({ ...old, placeId: id }))} />
          <TextField label="Supplier (optional)" value={draft.supplier} onChange={(supplier) => setDraft((old) => ({ ...old, supplier }))} maxLength={120} />
          <p className="total">
            {pieces} {pieces === 1 ? 'piece' : 'pieces'}{cost > 0 && `, ${money(cost)}`}
          </p>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button button-wide" onClick={save}>Save restock</button>
          <SureButton className="button button-quiet button-wide" sure="Yes, clear the list" onSure={() => setDraft(EMPTY)}>Clear the list</SureButton>
        </>
      )}
    </Page>
  )
}
