import { useState } from 'react'
import { lastSale } from '../lib/local.js'
import { money, moneyText, readMoney } from '../lib/money.js'
import { countAt, placeWith } from '../lib/places.js'
import { useShop } from '../shop.js'
import { ItemHead } from '../components/ItemHead.jsx'
import { say } from '../components/Toast.jsx'
import { Choice } from '../components/Choice.jsx'
import { MoneyField, TextField } from '../components/fields.jsx'
import { Notice } from '../components/Notice.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { Stepper } from '../components/Stepper.jsx'

export const PAYMENTS = { mpesa: 'M-Pesa', cash: 'Cash', other: 'Other' }

/** The last channel she used, or the first in the list. */
// Most sales happen online, so these come first until the phone has learnt better.
const FIRST = ['Instagram', 'WhatsApp', 'Shop (walk-in)', 'TikTok']
const rank = (channel) => (FIRST.indexOf(channel.name) + 1 || 99)

export function currentChannel(channels, last) {
  const active = channels.filter((c) => c.active).sort((a, b) => rank(a) - rank(b))
  return active.find((c) => c.id === last.channelId) ?? active[0]
}

export default function SellForm({ item, variant, onDone }) {
  const { channels, places, here, actions } = useShop()
  const [placeId, setPlaceId] = useState(() => placeWith(variant, places, here)?.id)
  const [last] = useState(lastSale.get)
  const [qty, setQty] = useState('1')
  const [price, setPrice] = useState(moneyText(variant.price))
  const [channelId, setChannelId] = useState(currentChannel(channels, last)?.id)
  const [payment, setPayment] = useState('mpesa')
  const [code, setCode] = useState('')
  const [all, setAll] = useState(false)
  const [error, setError] = useState(null)

  // The 4 she uses most come first. The rest are under "More".
  const used = (c) => last.used[c.id] ?? 0
  const active = channels.filter((c) => c.active).sort((a, b) => used(b) - used(a) || rank(a) - rank(b))
  const short = active.slice(0, 4)
  const picked = active.find((c) => c.id === channelId)
  if (picked && !short.includes(picked)) short.push(picked)

  const cents = readMoney(price)
  const count = Number(qty)

  const save = async (event) => {
    event.preventDefault()
    if (cents == null) return setError('Type the price of one piece, like 1200')
    if (!count) return setError('Type how many were sold')
    const name = variant.code ?? `${item.name} ${variant.label}`
    lastSale.set({ channelId, used: { ...last.used, [channelId]: (last.used[channelId] ?? 0) + 1 } })
    const mpesaRef = (payment === 'mpesa' && code.trim().toUpperCase()) || null
    const saleId = await actions.sell({ variant, name, qty: count, price: cents, channelId, payment, mpesaRef, placeId })
    say(`Sold ${count} ${name}. ${variant.on_hand - count} left.`, () =>
      actions.undoSale({ saleId, variantId: variant.id, qty: count, name, placeId }),
    )
    onDone()
  }

  return (
    <form onSubmit={save} noValidate>
      <ItemHead item={item} code={variant.code}>{item.name}, {variant.label}</ItemHead>
      {variant.reserved > 0 && (
        <Notice>
          {variant.reserved} of {variant.on_hand} {variant.reserved === 1 ? 'is' : 'are'} reserved for {variant.holds.map((h) => h.customer).join(', ')}.
        </Notice>
      )}
      <PlaceChoice label="Taken from" value={placeId} onChange={setPlaceId} count={(id) => countAt(variant, id)} />
      <Stepper label="How many" value={qty} onChange={setQty} />
      <MoneyField label="Price for one" value={price} onChange={setPrice} hint={variant.price == null ? undefined : `Your price is ${money(variant.price)}`} />
      <Choice label="Where it was sold" options={(all ? active : short).map((c) => [c.id, c.name])} value={channelId} onChange={setChannelId}>
        {!all && active.length > short.length && (
          <button type="button" className="chip chip-more" onClick={() => setAll(true)}>More</button>
        )}
      </Choice>
      <Choice label="Paid with" options={Object.entries(PAYMENTS)} value={payment} onChange={setPayment} />
      {payment === 'mpesa' && (
        <TextField label="M-Pesa code (optional)" value={code} onChange={setCode} maxLength={40} autoCapitalize="characters" />
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button button-wide">
        {cents != null && count ? `Save sale, ${money(cents * count)}` : 'Save sale'}
      </button>
    </form>
  )
}
