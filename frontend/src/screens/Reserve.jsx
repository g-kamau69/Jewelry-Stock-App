// Keep a piece for a customer who has asked for it but not paid yet.
import { useState } from 'react'
import { moment } from '../lib/dates.js'
import { freeAt, placeWith } from '../lib/places.js'
import { useShop } from '../shop.js'
import { ItemHead } from '../components/ItemHead.jsx'
import { say } from '../components/Toast.jsx'
import { Choice } from '../components/Choice.jsx'
import { TextField } from '../components/fields.jsx'
import { Notice } from '../components/Notice.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { Stepper } from '../components/Stepper.jsx'
import { SureButton } from '../components/SureButton.jsx'
import { Swatch } from '../components/Swatch.jsx'

const UNTIL = [[0, 'Today'], [1, 'Tomorrow'], [3, '3 days'], [7, '1 week'], [null, 'No limit']]

function endOfDay(days) {
  if (days === null) return null
  const day = new Date()
  day.setDate(day.getDate() + days)
  day.setHours(23, 59, 0, 0)
  return day.toISOString()
}

const nameOf = (item, variant) => variant.code ?? `${item.name} ${variant.label}`

export default function Reserve({ item, onDone }) {
  const { actions, places, here } = useShop()
  const free = (v) => v.on_hand - v.reserved
  const [id, setId] = useState(() => (item.variants.find((v) => free(v) > 0) ?? item.variants[0]).id)
  const [qty, setQty] = useState('1')
  const [customer, setCustomer] = useState('')
  const [days, setDays] = useState(1)
  const [error, setError] = useState(null)
  const variant = item.variants.find((v) => v.id === id)
  const [spot, setSpot] = useState(null)
  const placeId = spot ?? placeWith(variant, places, here, freeAt)?.id
  const left = Math.max(0, freeAt(variant, placeId))

  const save = async (event) => {
    event.preventDefault()
    const count = Number(qty)
    if (!customer.trim()) return setError('Type who it is for')
    if (!count) return setError('Type how many')
    if (count > left) return setError(left ? `Only ${left} can be reserved` : 'None are left to reserve')
    await actions.hold({ variant, name: nameOf(item, variant), qty: count, customer: customer.trim(), until: endOfDay(days), placeId })
    say(`Reserved for ${customer.trim()}`)
    onDone()
  }

  return (
    <form onSubmit={save} noValidate>
      <ItemHead item={item} code={variant.code}>Reserve {item.name}</ItemHead>
      {item.variants.length > 1 && (
        <Choice label="Which one" options={item.variants.map((v) => [v.id, `${v.label}, ${Math.max(0, free(v))} free`])} value={id} onChange={setId} />
      )}
      <PlaceChoice label="Where it is kept" value={placeId} onChange={setSpot} count={(id) => `${Math.max(0, freeAt(variant, id))} free`} />
      {!left && <Notice>None are left to reserve.</Notice>}
      <TextField label="Who it is for" placeholder="Name, @instagram or phone" value={customer} onChange={setCustomer} maxLength={120} />
      <Stepper label="How many" value={qty} onChange={setQty} />
      <Choice label="Keep it until" options={UNTIL} value={days} onChange={setDays} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button button-wide" disabled={!left}>Reserve</button>
    </form>
  )
}

/** Who this piece is kept for, inside its sheet. */
export function Reserved({ item, channel }) {
  const { actions, places } = useShop()
  const rows = item.variants.flatMap((variant) => variant.holds.map((hold) => ({ hold, variant })))
  if (!rows.length) return null

  const sell = async ({ hold, variant }) => {
    const name = nameOf(item, variant)
    if (variant.price == null) return say(`${name} has no price. Add one under Edit.`)
    const saleId = await actions.sellHold({ hold, variant, name, price: variant.price, channelId: channel?.id ?? null })
    say(`Sold ${hold.qty} ${name} to ${hold.customer}`, () => actions.undoSellHold({ saleId, hold, variant, name }))
  }
  return (
    <section className="reserved">
      <h3>Reserved</h3>
      <ul className="lines">
        {rows.map((row) => {
          const { hold, variant } = row
          const late = hold.until && Date.parse(hold.until) < Date.now()
          return (
            <li key={hold.id}>
              <div>
                <strong>{hold.customer}</strong>
                <span><Swatch colour={variant.colour} /> {hold.qty} {variant.label}{places.length > 1 && `, ${places.find((p) => p.id === hold.place_id)?.name ?? 'hidden place'}`}</span>
                <small className={late ? 'late' : undefined}>
                  {!hold.until ? 'No time limit' : late ? `Time ran out ${moment(hold.until)}` : `Until ${moment(hold.until)}`}
                </small>
                <div className="line-actions">
                  <button className="button" onClick={() => sell(row)}>Paid, sold</button>
                  <SureButton sure="Yes, let it go" onSure={() => actions.releaseHold(hold, nameOf(item, variant))}>Let it go</SureButton>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
