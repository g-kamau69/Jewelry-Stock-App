import { useState } from 'react'
import { Plus, Star, X } from 'lucide-react'
import { newId } from '../lib/actions.js'
import { settings } from '../lib/local.js'
import { readMoney, readGrams } from '../lib/money.js'
import { MOST_PHOTOS } from '../lib/photos.js'
import { go } from '../lib/router.js'
import { addColour, addSize, colourIn, COLOURS, isFirstOfSize, removeColour, renameSize } from '../lib/colours.js'
import { useDraft } from '../hooks/useDraft.js'
import { useShop } from '../shop.js'
import { PhotoButtons } from '../components/Photos.jsx'
import { PhotoColour } from '../components/PhotoColour.jsx'
import { Choice } from '../components/Choice.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { MoneyField, NumberField, TextField } from '../components/fields.jsx'
import { Page } from '../components/Page.jsx'
import { SureButton } from '../components/SureButton.jsx'
import { Swatch } from '../components/Swatch.jsx'
import { Tag } from '../components/Tag.jsx'
import { DetailFields, HOW_MANY, readDetails, RecentLists, useRecent } from './itemFields.jsx'
import { useBlobUrls } from '../hooks/useBlobUrls.js'

const EMPTY = { category_id: null, name: '', price_mode: 'piece', price: '', metal: '', kind: '', gender: null, weight_g: '', purity: '', colours: [], sizes: [], only: false, one: { size: '', colour: '', cost: '' }, placeId: null }

export default function AddItem({ savedId }) {
  const { db, actions, isOwner, categories, places, here } = useShop()
  const [draft, setDraft, ready] = useDraft(db, 'add', EMPTY)
  const [photos, setPhotos, photosReady] = useDraft(db, 'add-photos', [])
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  if (savedId) return <Saved id={savedId} />
  if (!ready || !photosReady) return <Page title="Add an item" />

  const change = (fields) => setDraft((old) => ({ ...old, ...fields }))
  const changeSize = (id, fields) =>
    setDraft((old) => ({ ...old, sizes: old.sizes.map((s) => (s.id === id ? { ...s, ...fields } : s)) }))
  // A draft from before colours has no list of them.
  const pickSize = (size) =>
    setDraft((old) => ({ ...old, sizes: addSize(old.sizes, old.colours ?? [], size) }))
  const pickColour = (colour) =>
    setDraft((old) => {
      const colours = old.colours ?? []
      return colours.includes(colour)
        ? { ...old, colours: colours.filter((c) => c !== colour), sizes: removeColour(old.sizes, colours, colour) }
        : { ...old, colours: [...colours, colour], sizes: addColour(old.sizes, colours, colour) }
    })
  const removeSize = (size) =>
    setDraft((old) => {
      const sizes = old.sizes.filter((s) => s.id !== size.id)
      // With its last box gone, a colour is not picked any more.
      const gone = sizes.length > 0 && !sizes.some((s) => s.colour === size.colour)
      return { ...old, sizes, colours: (old.colours ?? []).filter((c) => !gone || c !== size.colour) }
    })

  // A draft from before these were here has none of them.
  const only = draft.only ?? false
  const one = draft.one ?? EMPTY.one
  const placeId = places.find((place) => place.id === draft.placeId)?.id ?? here?.id ?? null

  const readOne = (wrong) => {
    const cost = readMoney(one.cost)
    if (cost === undefined) wrong.one = 'Type the buying price like 650'
    return [{
      id: newId(), size: one.size.trim() || null, colour: one.colour.trim() || null,
      low_level: 0, opening_count: 1, unit_cost_cents: cost,
    }]
  }
  const readSizes = (wrong) => {
    if (!draft.sizes.length) wrong.sizes = 'Pick a size, or One size'
    return draft.sizes.map((s) => {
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
  }

  const save = async () => {
    const { errors: wrong, fields } = readDetails(draft, categories)
    const variants = only ? readOne(wrong) : readSizes(wrong)
    setErrors(wrong)
    if (Object.keys(wrong).length) {
      setTimeout(() => document.querySelector('.page .error')?.scrollIntoView({ block: 'center' }))
      return
    }
    setBusy(true)
    const id = await actions.addProduct({
      product: { ...fields, one_of_a_kind: only, place_id: placeId, variants },
      // A colour that was picked and then taken off is gone from its photos too.
      photos: photos.map((photo) => ({ ...photo, colour: only ? null : colourIn(draft.colours ?? [], photo.colour) })),
    })
    go(`/add/saved/${id}`, { replace: true })
    setDraft(EMPTY)
    setPhotos([])
    setBusy(false)
  }

  const started = draft !== EMPTY && (draft.name || draft.sizes.length > 0 || photos.length > 0)
  return (
    <Page title="Add an item">
      <RecentLists />
      <DraftPhotos photos={photos} onChange={setPhotos} />
      <DetailFields value={draft} onChange={change} errors={errors} />
      <Choice label="How many you have of it" options={HOW_MANY} value={only} onChange={(value) => change({ only: value })} />
      <PlaceChoice label="Where it is" value={placeId} onChange={(id) => change({ placeId: id })} />

      {only ? (
        <OnlyOne value={one} error={errors.one} onChange={(fields) => change({ one: { ...one, ...fields } })} />
      ) : (
        <>
          <div className="field">
            <span className="label">Sizes</span>
            <div className="chips">
              {['S', 'M', 'L', 'One size'].map((size) => (
                <button type="button" className="chip" key={size} onClick={() => pickSize(size)}>
                  <Plus size={16} aria-hidden /> {size}
                </button>
              ))}
              <button type="button" className="chip" onClick={() => pickSize('')}>
                <Plus size={16} aria-hidden /> Other
              </button>
            </div>
            {errors.sizes && <p className="error">{errors.sizes}</p>}
          </div>
          <ColourPicker picked={draft.colours ?? []} onPick={pickColour} />
          <SortPhotos photos={photos} colours={draft.colours ?? []} onChange={setPhotos} />
          {draft.sizes.map((size) => (
            <SizeBox
              key={size.id}
              size={size}
              first={isFirstOfSize(draft.sizes, size)}
              onRename={(name) => setDraft((old) => ({ ...old, sizes: renameSize(old.sizes, size, name) }))}
              byWeight={draft.price_mode === 'weight'}
              error={errors[size.id]}
              onChange={(fields) => changeSize(size.id, fields)}
              onRemove={() => removeSize(size)}
            />
          ))}
        </>
      )}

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

/** No counts to fill in: there is one, and it is here. */
function OnlyOne({ value, error, onChange }) {
  const set = (field) => (text) => onChange({ [field]: text })
  return (
    <>
      <div className="pair">
        <TextField label="Size (optional)" value={value.size} onChange={set('size')} maxLength={40} />
        <TextField label="Colour (optional)" list="recent-colour" value={value.colour} onChange={set('colour')} maxLength={40} />
      </div>
      <MoneyField label="Buying price (optional)" value={value.cost} onChange={set('cost')} error={error} />
    </>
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
      <PhotoButtons room={MOST_PHOTOS - photos.length} onPhotos={(more) => onChange((old) => [...old, ...more].slice(0, MOST_PHOTOS))} />
      <p className="hint">{photos.length > 1 ? 'Tap a photo to make it the cover.' : `Up to ${MOST_PHOTOS}. They are made small first, to save data.`}</p>
    </div>
  )
}

/** With one colour there is nothing to sort: every photo shows it. */
function SortPhotos({ photos, colours, onChange }) {
  const urls = useBlobUrls(photos)
  if (!photos.length || colours.length < 2) return null
  const pick = (id, colour) => onChange((old) => old.map((p) => (p.id === id ? { ...p, colour } : p)))
  return (
    <div className="field">
      <span className="label">Which colour is in each photo? (optional)</span>
      <ul className="draft-photos">
        {photos.map((photo, i) => (
          <li key={photo.id}>
            <img className="thumb" src={urls[photo.id]} alt={`Photo ${i + 1}`} />
            <PhotoColour colours={colours} value={colourIn(colours, photo.colour)} number={i + 1} onPick={(colour) => pick(photo.id, colour)} />
          </li>
        ))}
      </ul>
      <p className="hint">Leave it on Any colour when a photo shows the whole set.</p>
    </div>
  )
}

function ColourPicker({ picked, onPick }) {
  const recent = useRecent().colour
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const has = (list, colour) => list.some((c) => c.toLowerCase() === colour.toLowerCase())
  const shown = Object.keys(COLOURS)
  for (const colour of [...recent, ...picked]) if (!has(shown, colour)) shown.push(colour)
  const add = () => {
    const colour = text.trim()
    if (!colour) return
    const known = shown.find((c) => c.toLowerCase() === colour.toLowerCase()) ?? colour
    if (!has(picked, known)) onPick(known)
    setText('')
    setTyping(false)
  }
  return (
    <div className="field">
      <span className="label">Colours (optional)</span>
      <div className="chips">
        {shown.map((colour) => (
          <button type="button" className="chip" key={colour} aria-pressed={picked.includes(colour)} onClick={() => onPick(colour)}>
            <Swatch colour={colour} /> {colour}
          </button>
        ))}
        {!typing && (
          <button type="button" className="chip" onClick={() => setTyping(true)}>
            <Plus size={16} aria-hidden /> Other colour
          </button>
        )}
      </div>
      {typing && (
        <form className="add-row" onSubmit={(event) => { event.preventDefault(); add() }}>
          <TextField label="Colour name" value={text} onChange={setText} maxLength={40} autoFocus />
          <button className="button button-quiet">Add</button>
        </form>
      )}
      <p className="hint">{picked.length > 1 ? 'Each colour below has its own count.' : 'Pick every colour this piece comes in. Each one is counted apart.'}</p>
    </div>
  )
}

function SizeBox({ size, first, byWeight, error, onChange, onRename, onRemove }) {
  const { isOwner } = useShop()
  const lowLevel = settings.use().lowLevel
  const [more, setMore] = useState(Boolean(size.low))
  const custom = !['S', 'M', 'L', 'One size'].includes(size.size)
  const [typing] = useState(custom)
  const set = (field) => (text) => onChange({ [field]: text })
  const name = typing ? size.size.trim() || 'Other size' : size.size === 'One size' ? (size.colour ? '' : 'One size') : `Size ${size.size}`
  return (
    <fieldset className="size-box">
      <legend><Swatch colour={size.colour} />{[name, size.colour].filter(Boolean).join(', ')}</legend>
      <button type="button" className="icon-button" aria-label="Remove this size" onClick={onRemove}>
        <X size={20} aria-hidden />
      </button>
      {typing && first && <TextField label="Size name" placeholder="18 inch" value={size.size} onChange={onRename} maxLength={40} />}
      <div className="pair">
        <NumberField label="How many now" placeholder="0" value={size.count} onChange={set('count')} />
        <MoneyField label="Selling price" placeholder={byWeight ? 'From weight' : 'Same as above'} value={size.price} onChange={set('price')} />
      </div>
      <div className="pair">
        <MoneyField label="Buying price (optional)" value={size.cost} onChange={set('cost')} />
        {byWeight && <TextField label="Grams, if different" inputMode="decimal" value={size.grams} onChange={set('grams')} />}
      </div>
      {more ? (
        <NumberField label="Show Low at" placeholder={String(lowLevel)} value={size.low} onChange={set('low')} />
      ) : (
        <button type="button" className="text-button" onClick={() => setMore(true)}>Set when it shows Low</button>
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
