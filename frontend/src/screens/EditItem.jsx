import { useState } from 'react'
import { Star, Trash2 } from 'lucide-react'
import { colourIn, coloursOf, labelOf } from '../lib/colours.js'
import { settings } from '../lib/local.js'
import { money, moneyText, readGrams, readMoney } from '../lib/money.js'
import { MOST_PHOTOS } from '../lib/photos.js'
import { useShop } from '../shop.js'
import { PhotoButtons, Thumb } from '../components/Photos.jsx'
import { PhotoColour } from '../components/PhotoColour.jsx'
import { say } from '../components/Toast.jsx'
import { Choice } from '../components/Choice.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { MoneyField, NumberField, TextField } from '../components/fields.jsx'
import { SureButton } from '../components/SureButton.jsx'
import { Tag } from '../components/Tag.jsx'
import { DetailFields, HOW_MANY, readDetails, RecentLists } from './itemFields.jsx'

const text = (value) => value ?? ''
const grams = (value) => (value == null ? '' : String(Number(value)))

const detailsOf = (item) => ({
  category_id: item.category_id,
  name: item.name,
  price_mode: item.price_mode,
  price: moneyText(item.price_cents),
  metal: text(item.metal),
  kind: text(item.kind),
  gender: item.gender ?? null,
  weight_g: grams(item.weight_g),
  purity: text(item.purity),
})

const sizeOf = (variant) => ({
  id: variant.id,
  size: text(variant.size),
  colour: text(variant.colour),
  price: moneyText(variant.price_cents),
  low: String(variant.low_level),
  grams: grams(variant.weight_g_override),
})

const readSize = (size) => ({
  size: size.size.trim() || null,
  colour: size.colour.trim() || null,
  price_cents: readMoney(size.price),
  low_level: Number(size.low) || 0,
  weight_g_override: readGrams(size.grams),
})

/** Only what she changed is sent, so two people can edit different things. */
function changes(before, after) {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== before[key]))
}

export default function EditItem({ item, onDone }) {
  const { actions, categories } = useShop()
  const [first] = useState(() => ({ details: detailsOf(item), sizes: item.variants.map(sizeOf) }))
  const [details, setDetails] = useState(first.details)
  const [sizes, setSizes] = useState(first.sizes)
  const [only, setOnly] = useState(Boolean(item.one_of_a_kind))
  const [errors, setErrors] = useState({})

  const save = async () => {
    const { errors: wrong, fields } = readDetails(details, categories)
    const read = sizes.map((size) => ({ id: size.id, fields: readSize(size) }))
    for (const { id, fields } of read) {
      if (Object.values(fields).includes(undefined)) wrong[id] = 'Check the numbers for this size'
    }
    setErrors(wrong)
    if (Object.keys(wrong).length) return
    const name = item.code ?? item.name
    const changed = changes(readDetails(first.details, categories).fields, fields)
    // Turning weight pricing off keeps the weight on record.
    if (fields.price_mode === 'piece') {
      delete changed.weight_g
      delete changed.purity
    }
    if (only !== Boolean(item.one_of_a_kind)) changed.one_of_a_kind = only
    if (Object.keys(changed).length) await actions.editProduct(item.id, name, changed)
    for (const [i, { id, fields }] of read.entries()) {
      const changed = changes(readSize(first.sizes[i]), fields)
      if (!Object.keys(changed).length) continue
      if ('size' in changed || 'colour' in changed) {
        changed.label = labelOf({ ...fields, metal: item.variants.find((v) => v.id === id)?.metal })
      }
      await actions.editVariant(id, name, changed)
    }
    say('Changes saved')
    onDone()
  }

  const setStatus = async (status) => {
    await actions.editProduct(item.id, item.code ?? item.name, { status })
    say(status === 'archived' ? 'Archived. Its history is kept.' : 'Back in your items')
    onDone()
  }

  return (
    <>
      <RecentLists />
      <div className="item-title">
        <Tag code={item.code} />
        <h2>Edit {item.name}</h2>
      </div>
      <EditPhotos item={item} />
      <DetailFields value={details} onChange={(more) => setDetails((old) => ({ ...old, ...more }))} errors={errors} />
      {(item.one_of_a_kind || (item.variants.length === 1 && item.total <= 1)) && (
        <Choice label="How many you have of it" options={HOW_MANY} value={only} onChange={setOnly} />
      )}
      {sizes.map((size) => {
        const variant = item.variants.find((v) => v.id === size.id)
        const set = (field) => (value) => setSizes((old) => old.map((s) => (s.id === size.id ? { ...s, [field]: value } : s)))
        return (
          <fieldset className="size-box" key={size.id}>
            <legend>{variant?.label}</legend>
            <div className="pair">
              <TextField label="Size" value={size.size} onChange={set('size')} maxLength={40} />
              <TextField label="Colour" list="recent-colour" value={size.colour} onChange={set('colour')} maxLength={40} />
            </div>
            <div className="pair">
              <MoneyField label="Selling price" placeholder="Same as above" value={size.price} onChange={set('price')} />
              {!only && <NumberField label="Show Low at" value={size.low} onChange={set('low')} />}
            </div>
            {details.price_mode === 'weight' && <TextField label="Grams, if different" inputMode="decimal" value={size.grams} onChange={set('grams')} />}
            {variant?.avg_cost_cents != null && <p className="hint">Average buying price: {money(variant.avg_cost_cents)}</p>}
            {errors[size.id] && <p className="error">{errors[size.id]}</p>}
          </fieldset>
        )
      })}
      <button className="button button-wide" onClick={save}>Save changes</button>
      {!item.one_of_a_kind && <AddSize item={item} />}
      {item.status === 'archived' ? (
        <button className="button button-quiet button-wide" onClick={() => setStatus('active')}>Bring back to items</button>
      ) : (
        <SureButton className="button button-quiet button-wide" sure="Yes, archive it" onSure={() => setStatus('archived')}>Archive this item</SureButton>
      )}
    </>
  )
}

function EditPhotos({ item }) {
  const { actions, db, api, sync } = useShop()
  const [busy, setBusy] = useState(false)
  const online = async (work, done) => {
    setBusy(true)
    try {
      await work()
      say(done)
      sync.run()
    } catch (error) {
      say(error.status === 0 ? 'This needs a connection' : error.message)
    }
    setBusy(false)
  }
  const colours = coloursOf(item.variants)
  const pickColour = async (photo, colour) => {
    if (photo.queued && (await actions.setQueuedColour(photo.id, colour))) return
    await online(async () => db.photos.put(await api.products.setPhotoColour(photo.id, colour)), colour ? `Saved as ${colour}` : 'Saved for any colour')
  }
  const last = Math.max(-1, ...item.photos.map((p) => p.sort_order ?? 0))
  return (
    <div className="field">
      <span className="label">Photos</span>
      <ul className="draft-photos">
        {item.photos.map((photo, i) => (
          <li key={photo.id}>
            <button
              type="button"
              disabled={busy || photo.queued || photo.is_cover}
              aria-label={photo.is_cover ? 'Cover photo' : `Make photo ${i + 1} the cover`}
              onClick={() => online(() => api.products.makeCover(photo.id), 'Cover changed')}
            >
              <Thumb photo={photo} code={item.code} />
              {photo.is_cover && <span className="cover"><Star size={14} aria-hidden /> Cover</span>}
              {photo.queued && <span className="cover">Not sent</span>}
            </button>
            <SureButton
              className="remove"
              sure="Sure?"
              onSure={() =>
                photo.queued
                  ? db.photoQueue.delete(photo.id)
                  : online(() => api.products.removePhoto(photo.id), 'Photo removed')
              }
            >
              <Trash2 size={16} aria-label={`Remove photo ${i + 1}`} />
            </SureButton>
            {colours.length > 1 && (
              <PhotoColour colours={colours} value={colourIn(colours, photo.colour)} number={i + 1} disabled={busy} onPick={(colour) => pickColour(photo, colour)} />
            )}
          </li>
        ))}
      </ul>
      {colours.length > 1 && item.photos.length > 0 && <p className="hint">Under each photo, pick the colour it shows.</p>}
      <PhotoButtons room={MOST_PHOTOS - item.photos.length} onPhotos={(photos) => actions.addPhotos(item.id, photos, last + 1)} />
    </div>
  )
}

const BLANK = { size: '', colour: '', count: '', price: '', cost: '' }

function AddSize({ item }) {
  const { actions, here } = useShop()
  const [placeId, setPlaceId] = useState(here?.id)
  const [open, setOpen] = useState(false)
  const [size, setSize] = useState(BLANK)
  const [error, setError] = useState(null)
  const set = (field) => (value) => setSize((old) => ({ ...old, [field]: value }))
  if (!open) return <button className="button button-quiet button-wide" onClick={() => setOpen(true)}>Add a size or colour</button>

  const save = async () => {
    const price_cents = readMoney(size.price)
    const unit_cost_cents = readMoney(size.cost)
    const kind = { size: size.size.trim() || null, colour: size.colour.trim() || null }
    if (!kind.size && !kind.colour) return setError('Type a size, a colour or both')
    if (item.variants.some((v) => labelOf(v).toLowerCase() === labelOf(kind).toLowerCase())) return setError(`${labelOf(kind)} is already here. Use Restock to add more.`)
    if (price_cents === undefined || unit_cost_cents === undefined) return setError('Type prices like 1200')
    await actions.addVariant(item.id, item.code ?? item.name, {
      ...kind, price_cents, unit_cost_cents,
      opening_count: Number(size.count) || 0,
      place_id: placeId,
      low_level: settings.get().lowLevel,
    })
    say(`${labelOf(kind)} added`)
    setOpen(false)
    setSize(BLANK)
  }
  return (
    <fieldset className="size-box">
      <legend>New size or colour</legend>
      <div className="pair">
        <TextField label="Size" value={size.size} onChange={set('size')} maxLength={40} autoFocus />
        <TextField label="Colour" list="recent-colour" value={size.colour} onChange={set('colour')} maxLength={40} />
      </div>
      <NumberField label="How many now" placeholder="0" value={size.count} onChange={set('count')} />
      <PlaceChoice label="Where they are" value={placeId} onChange={setPlaceId} />
      <div className="pair">
        <MoneyField label="Selling price" placeholder="Same as above" value={size.price} onChange={set('price')} />
        <MoneyField label="Buying price" placeholder="Optional" value={size.cost} onChange={set('cost')} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button button-wide" onClick={save}>Add it</button>
    </fieldset>
  )
}
