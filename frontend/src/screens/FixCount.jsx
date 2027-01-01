import { useState } from 'react'
import { countAt } from '../lib/places.js'
import { useShop } from '../shop.js'
import { ItemHead } from '../components/ItemHead.jsx'
import { say } from '../components/Toast.jsx'
import { Choice } from '../components/Choice.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { NumberField, TextField } from '../components/fields.jsx'

const REASONS = ['Missed sale', 'Lost or stolen', 'Damaged', 'Given away', 'Found extra', 'Typing mistake', 'Other']

/** The real number and why it was wrong. Also used by Quick count. */
export function DifferentForm({ expected, onSave, button = 'Save count' }) {
  const [counted, setCounted] = useState('')
  const [reason, setReason] = useState(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)

  const save = (event) => {
    event.preventDefault()
    if (!counted) return setError('Type how many you counted')
    const number = Number(counted)
    const why = reason === 'Other' ? note.trim() : reason
    if (number !== expected && !why) {
      return setError(reason === 'Other' ? 'Write what happened' : 'Pick a reason')
    }
    onSave(number, number === expected ? null : why)
  }

  return (
    <form onSubmit={save} noValidate>
      <NumberField label="How many are really there" value={counted} onChange={setCounted} autoFocus />
      <Choice label="Why it is different" options={REASONS.map((r) => [r, r])} value={reason} onChange={setReason} />
      {reason === 'Other' && <TextField label="What happened" value={note} onChange={setNote} maxLength={200} />}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button button-wide">{button}</button>
    </form>
  )
}

export default function FixCount({ item, onDone }) {
  const { actions, here } = useShop()
  const [placeId, setPlaceId] = useState(here?.id)
  const [id, setId] = useState(item.variants.length === 1 ? item.variants[0].id : null)
  const variant = item.variants.find((v) => v.id === id)

  const says = variant && countAt(variant, placeId)

  const save = async (counted, reason) => {
    const name = variant.code ?? item.name
    await actions.fixCount({ categoryId: item.category_id, variant, name, expected: says, counted, reason, placeId })
    say(`${name} is now ${counted}`)
    onDone()
  }

  return (
    <>
      <ItemHead item={item} code={variant?.code}>Fix the count of {item.name}</ItemHead>
      {item.variants.length > 1 && (
        <Choice label="Which one" options={item.variants.map((v) => [v.id, v.label])} value={id} onChange={setId} />
      )}
      {variant && (
        <>
          <PlaceChoice label="Where" value={placeId} onChange={setPlaceId} />
          <p className="app-says">The app says <strong>{says}</strong></p>
          <DifferentForm key={`${variant.id} ${placeId}`} expected={says} onSave={save} />
        </>
      )}
    </>
  )
}
