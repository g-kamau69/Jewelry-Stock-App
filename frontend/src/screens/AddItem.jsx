import { useState } from 'react'
import { Plus, Star, X } from 'lucide-react'
import { settings } from '../lib/local.js'
import { readMoney, readGrams } from '../lib/money.js'
import { go } from '../lib/router.js'
import { newId } from '../lib/actions.js'
import { useDraft } from '../hooks/useDraft.js'
import { useShop } from '../shop.js'
import { PhotoButtons } from '../components/Photos.jsx'
import { MoneyField, NumberField, Page, SureButton, Tag, TextField } from '../components/ui.jsx'
import { DetailFields, readDetails, RecentLists } from './itemFields.jsx'
import { useBlobUrls } from '../hooks/useBlobUrls.js'

const EMPTY = { category_id: null, name: '', price_mode: 'piece', price: '', metal: '', weight_g: '', purity: '', sizes: [] }
const MAX = 6

const newSize = (size) => ({ id: newId(), size, count: '', price: '', cost: '', colour: '', low: '', grams: '' })

export default function AddItem({ savedId }) {
  const { db, actions, isOwner } = useShop()
  const [draft, setDraft, ready] = useDraft(db, 'add', EMPTY)
  const [photos, setPhotos, photosReady] = useDraft(db, 'add-photos', [])
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  if (savedId) return <Saved id={savedId} />
  if (!ready || !photosReady) return <Page title="Add an item" />

  const change = (fields) => setDraft((old) => ({ ...old, ...fields }))
  const changeSize = (id, fields) =>
    setDraft((old) => ({ ...old, sizes: old.sizes.map((s) => (s.id === id ? { ...s, ...fields } : s)) }))
  const addSize = (size) =>
    setDraft((old) => {
      // One size and S, M, L do not go together.
      const keep = old.sizes.filter((s) => (s.size === 'One size') === (size === 'One size'))
      return { ...old, sizes: [...keep, newSize(size)] }
    })

  const save = async () => {
    const { errors: wrong, fields } = readDetails(draft)
    if (!draft.sizes.length) wrong.sizes = 'Pick a size, or One size'
    const variants = draft.sizes.map((s) => {
      const line = {
        id: s.id,
        size: s.size.trim() || null,
        colour: s.colour.trim() || null,
        low_level: s.low === '' ? settings.get().lowLevel : Number(s.low),
        price_cents: readMoney(s.price),
        weight_g_override: draft.price_mode === 'weight' ? readGrams(s.grams) : null,
        opening_count: Number(s.count) || 0,
        unit_cost_cents: readMoney(s.cost),
      }
      if (!line.size) wrong[s.id] = 'Name this size'
      else if (Object.values(line).includes(undefined)) wrong[s.id] = 'Check the numbers for this size'
      return line
    })
    setErrors(wrong)
    if (Object.keys(wrong).length) {
      setTimeout(() => document.querySelector('.page .error')?.scrollIntoView({ block: 'center' }))
      return
    }
    setBusy(true)
    const id = await actions.addProduct({ product: { ...fields, variants }, photos })
    go(`/add/saved/${id}`, { replace: true })
    setDraft(EMPTY)
    setPhotos([])
    setBusy(false)
  }

  const started = draft !== EMPTY && (draft.name || draft.sizes.length || photos.length)
  return (
    <Page title="Add an item">
      <RecentLists />
      <DraftPhotos photos={photos} onChange={setPhotos} />
      <DetailFields value={draft} onChange={change} errors={errors} />

      <div className="field">
        <span className="label">Sizes</span>
        <div className="chips">
          {['S', 'M', 'L', 'One size'].map((size) => (
            <button type="button" className="chip" key={size} onClick={() => addSize(size)}>
              <Plus size={16} aria-hidden /> {size}
            </button>
          ))}
          <button type="button" className="chip" onClick={() => addSize('')}>
            <Plus size={16} aria-hidden /> Other
          </button>
        </div>
        {errors.sizes && <p className="error">{errors.sizes}</p>}
      </div>
      {draft.sizes.map((size) => (
        <SizeBox
          key={size.id}
          size={size}
          byWeight={draft.price_mode === 'weight'}
          error={errors[size.id]}
          onChange={(fields) => changeSize(size.id, fields)}
          onRemove={() => change({ sizes: draft.sizes.filter((s) => s.id !== size.id) })}
        />
      ))}

      <button className="button button-wide" disabled={busy} onClick={save}>Save item</button>
      {started && (
        <SureButton
          className="button button-quiet button-wide"
          sure="Yes, clear everything"
          onSure={() => {
            setDraft(EMPTY)
            setPhotos([])
            setErrors({})
          }}
        >
          Clear and start again
        </SureButton>
      )}
      {!isOwner && <p className="hint">Only the owner can change it later, so check it first.</p>}
    </Page>
  )
}

function DraftPhotos({ photos, onChange }) {
  const urls = useBlobUrls(photos)
  return (
    <div className="field">
      <span className="label">Photos</span>
      {photos.length > 0 && (
        <ul className="draft-photos">
          {photos.map((photo, i) => (
            <li key={photo.id}>
              <button
                type="button"
                aria-label={i ? `Make photo ${i + 1} the cover` : 'Cover photo'}
                onClick={() => onChange([photo, ...photos.filter((p) => p !== photo)])}
              >
                <img className="thumb" src={urls[photo.id]} alt="" />
                {i === 0 && <span className="cover"><Star size={14} aria-hidden /> Cover</span>}
              </button>
              <button type="button" className="remove" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(photos.filter((p) => p !== photo))}>
                <X size={18} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <PhotoButtons room={MAX - photos.length} onPhotos={(more) => onChange((old) => [...old, ...more].slice(0, MAX))} />
      <p className="hint">{photos.length > 1 ? 'Tap a photo to make it the cover.' : 'Up to 6. They are made small first, to save data.'}</p>
    </div>
  )
}

function SizeBox({ size, byWeight, error, onChange, onRemove }) {
  const { isOwner } = useShop()
  const lowLevel = settings.use().lowLevel
  const [more, setMore] = useState(Boolean(size.colour || size.low))
  const custom = !['S', 'M', 'L', 'One size'].includes(size.size)
  const [typing] = useState(custom)
  const set = (field) => (text) => onChange({ [field]: text })
  return (
    <fieldset className="size-box">
      <legend>{typing ? 'Other size' : size.size === 'One size' ? 'One size' : `Size ${size.size}`}</legend>
      <button type="button" className="icon-button" aria-label="Remove this size" onClick={onRemove}>
        <X size={20} aria-hidden />
      </button>
      {typing && <TextField label="Size name" placeholder="18 inch" value={size.size} onChange={set('size')} maxLength={40} />}
      <div className="pair">
        <NumberField label="How many now" placeholder="0" value={size.count} onChange={set('count')} />
        <MoneyField label="Selling price" placeholder={byWeight ? 'From weight' : 'Same as above'} value={size.price} onChange={set('price')} />
      </div>
      <div className="pair">
        <MoneyField label="Buying price (optional)" value={size.cost} onChange={set('cost')} />
        {byWeight && <TextField label="Grams, if different" inputMode="decimal" value={size.grams} onChange={set('grams')} />}
      </div>
      {more ? (
        <div className="pair">
          <TextField label="Colour" list="recent-colour" value={size.colour} onChange={set('colour')} maxLength={40} />
          <NumberField label="Show Low at" placeholder={String(lowLevel)} value={size.low} onChange={set('low')} />
        </div>
      ) : (
        <button type="button" className="text-button" onClick={() => setMore(true)}>Add colour or low level</button>
      )}
      {!isOwner && size.cost && <p className="hint">Only the owner will see the buying price.</p>}
      {error && <p className="error">{error}</p>}
    </fieldset>
  )
}

function Saved({ id }) {
  const { items } = useShop()
  const item = items.get(id)
  const codes = item?.variants.map((v) => v.code).filter(Boolean) ?? []
  return (
    <Page title="Saved">
      <div className="saved">
        <h2>{codes.length ? `Write ${codes.length > 1 ? 'these' : 'this'} on the tag` : item?.name}</h2>
        {codes.length ? codes.map((code) => <Tag key={code} code={code} big />) : <Tag big />}
        {!codes.length && <p className="hint">The code comes when the phone is online. You can already sell this item.</p>}
        <button className="button button-wide" onClick={() => go('/add', { replace: true })}>Add another</button>
        <button className="button button-quiet button-wide" onClick={() => go(`/items/${id}`, { replace: true })}>See the item</button>
      </div>
    </Page>
  )
}
