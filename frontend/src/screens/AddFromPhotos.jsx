import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Combine, X } from 'lucide-react'
import { change, createLooker, fillIn, joinUp, missing, MOST_PIECES, newPiece, toProduct } from '../lib/capture.js'
import { COLOURS } from '../lib/colours.js'
import { settings } from '../lib/local.js'
import { go } from '../lib/router.js'
import { useBlobUrls } from '../hooks/useBlobUrls.js'
import { useDraft } from '../hooks/useDraft.js'
import { useShop } from '../shop.js'
import { Empty } from '../components/Empty.jsx'
import { Field, MoneyField, NumberField, TextField } from '../components/fields.jsx'
import { Page } from '../components/Page.jsx'
import { PhotoButtons } from '../components/Photos.jsx'
import { SureButton } from '../components/SureButton.jsx'
import { Swatch } from '../components/Swatch.jsx'
import { say } from '../components/Toast.jsx'
import { RecentLists, useRecent } from './itemFields.jsx'

const NONE = []
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

export default function AddFromPhotos() {
  const { db, actions, isOwner, categories, photoSearch } = useShop()
  const [pieces, setPieces, ready] = useDraft(db, 'capture', NONE)
  // Apart from the words, so typing does not write the photos again each time.
  const [photos, setPhotos, photosReady] = useDraft(db, 'capture-photos', NONE)
  const urls = useBlobUrls(photos)
  const [saving, setSaving] = useState(false)
  const loaded = ready && photosReady

  useSuggestions({ on: loaded && photoSearch && categories.length > 0, pieces, photos, setPieces, categories })

  if (!loaded) return <Page title="Add from photos" backTo="/add" />

  const add = (taken) => {
    setPhotos((old) => [...old, ...taken])
    setPieces((old) => [...old, ...taken.map((photo) => newPiece(photo.id))])
  }
  const edit = (id, fields) => setPieces((old) => old.map((p) => (p.id === id ? change(p, fields, categories) : p)))
  const remove = (piece) => {
    setPieces((old) => old.filter((p) => p.id !== piece.id))
    setPhotos((old) => old.filter((photo) => !piece.photos.includes(photo.id)))
  }
  const clear = () => {
    setPieces(NONE)
    setPhotos(NONE)
  }

  const looking = (piece) => photoSearch && piece.state === 'new'
  const good = pieces.filter((piece) => !missing(piece))
  const left = pieces.filter((piece) => missing(piece))

  const save = async () => {
    setSaving(true)
    const byId = new Map(photos.map((photo) => [photo.id, photo]))
    const rest = photos.filter((photo) => left.some((piece) => piece.photos.includes(photo.id)))
    try {
      await actions.addProducts(good.map((piece) => toProduct(piece, categories, settings.get().lowLevel)), {
        photos: good.map((piece) =>
          piece.photos.map((id) => ({ ...byId.get(id), colour: piece.colour.trim() || null })),
        ),
        // In the same step, so a closed app can not save a piece twice.
        drafts: [{ key: 'capture', value: left }, { key: 'capture-photos', value: rest }],
      })
    } catch {
      return setSaving(false) // the message is already on the screen
    }
    setPieces(left)
    setPhotos(rest)
    setSaving(false)
    say(`${count(good.length, 'piece is', 'pieces are')} in your stock`)
    if (!left.length) go('/items', { by: 'tab' })
  }

  return (
    <Page title="Add from photos" backTo="/add">
      <RecentLists />
      {!pieces.length && <p>Take one photo of each piece, or pick many at once. Fill the picture with the piece, on a plain background.</p>}
      <PhotoButtons
        room={MOST_PIECES - pieces.length}
        full={`You can add ${MOST_PIECES} pieces at a time. The other photos were left out.`}
        onPhotos={add}
      />
      {pieces.length > 0 && (
        <p className="hint" role="status">
          {pieces.some(looking)
            ? `Looking at your photos. ${count(pieces.filter(looking).length, 'is', 'are')} left. You can start checking.`
            : pieces.some((piece) => piece.state === 'seen')
              ? 'The details are suggestions from the photos. Check each one, and type the price.'
              : 'Fill in each piece, then save them all.'}
        </p>
      )}
      {pieces.length > 1 && <SamePrice pieces={pieces} onUse={(price) => pieces.forEach((p) => !p.price && edit(p.id, { price }))} />}

      <ol className="captures">
        {pieces.map((piece, i) => (
          <PieceCard
            key={piece.id}
            piece={piece}
            number={i + 1}
            urls={urls}
            looking={looking(piece)}
            onEdit={(fields) => edit(piece.id, fields)}
            onJoin={i > 0 ? () => setPieces((old) => joinUp(old, piece.id)) : null}
            onRemove={() => remove(piece)}
          />
        ))}
      </ol>

      {pieces.length > 0 && (
        <>
          <button className="button button-wide" disabled={saving || !good.length} onClick={save}>
            {good.length ? `Save ${count(good.length, 'piece', 'pieces')}` : 'Save'}
          </button>
          {left.length > 0 && <p className="hint">{left.length === 1 ? '1 piece still needs something. It stays here until it is ready.' : `${left.length} pieces still need something. They stay here until they are ready.`}</p>}
          {!isOwner && <p className="hint">Only the owner can change them later, so check them first.</p>}
          <SureButton className="button button-quiet button-wide" sure="Yes, clear everything" onSure={clear}>Clear and start again</SureButton>
        </>
      )}
      {!pieces.length && !photoSearch && (
        <Empty title="You fill in the details"><p>Suggestions from photos are not turned on, but this is still quicker than one at a time.</p></Empty>
      )}
    </Page>
  )
}

/** Sends the new photos to the model, and puts its answers in the list. */
function useSuggestions({ on, pieces, photos, setPieces, categories }) {
  const { api } = useShop()
  const now = useRef({})
  now.current = { pieces, photos, setPieces, categories }
  const looker = useRef(null)
  const look = () => {
    const { pieces: list, photos: pictures } = now.current
    looker.current?.look(list, (piece) => pictures.find((photo) => photo.id === piece.photos[0])?.thumb, look)
  }
  const again = useRef(look)
  again.current = look

  useEffect(() => {
    if (!on) return
    looker.current = createLooker({
      calls: api.details,
      onSeen: (id, seen) =>
        now.current.setPieces((old) => old.map((p) => (p.id === id ? fillIn(p, seen, now.current.categories) : p))),
    })
    const wake = () => {
      looker.current.online()
      again.current()
    }
    window.addEventListener('online', wake)
    return () => {
      looker.current.stop()
      looker.current = null
      window.removeEventListener('online', wake)
    }
  }, [on, api])

  useEffect(() => {
    if (on) again.current()
  }, [on, pieces, photos])
}

function SamePrice({ pieces, onUse }) {
  const [price, setPrice] = useState('')
  const empty = pieces.filter((piece) => !piece.price).length
  if (!empty) return null
  return (
    <form className="add-row" onSubmit={(event) => { event.preventDefault(); if (price.trim()) onUse(price.trim()) }}>
      <MoneyField label={`Same price for the ${empty} without one`} value={price} onChange={setPrice} />
      <button className="button button-quiet" disabled={!price.trim()}>Use</button>
    </form>
  )
}

function PieceCard({ piece, number, urls, looking, onEdit, onJoin, onRemove }) {
  const { categories } = useShop()
  const [open, setOpen] = useState(false)
  const set = (field) => (value) => onEdit({ [field]: value })
  const wrong = looking ? null : missing(piece)
  const seen = [piece.colour, piece.metal].filter(Boolean).join(', ')
  return (
    <li className="capture" data-looking={looking || undefined}>
      <div className="capture-top">
        <span className="finder-photo">
          {urls[piece.photos[0]] && <img className="thumb" src={urls[piece.photos[0]]} alt={`Piece ${number}`} />}
          {piece.photos.length > 1 && <span className="cover">{piece.photos.length} photos</span>}
        </span>
        <Field label="Category">
          {(id) => (
            <select id={id} value={piece.category_id ?? ''} onChange={(event) => onEdit({ category_id: event.target.value || null })}>
              <option value="">{looking ? 'Looking' : 'Pick one'}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </Field>
      </div>
      <TextField label="Name" value={piece.name} onChange={set('name')} maxLength={120} placeholder={looking ? 'Looking' : 'Gold chain necklace'} />
      <div className="pair">
        <MoneyField label="Selling price" value={piece.price} onChange={set('price')} />
        <NumberField label="How many" value={piece.count} onChange={set('count')} placeholder="0" />
      </div>
      {wrong && <p className="error">{wrong}</p>}
      <div className="capture-foot">
        <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Swatch colour={piece.colour} /> {seen || 'Colour and metal'} <ChevronDown size={18} aria-hidden />
        </button>
        <button type="button" className="icon-button" aria-label={`Remove piece ${number}`} onClick={onRemove}><X size={20} aria-hidden /></button>
      </div>
      {open && <MoreDetails piece={piece} set={set} onJoin={onJoin} />}
    </li>
  )
}

function MoreDetails({ piece, set, onJoin }) {
  const typed = useRecent().colour
  const colours = [...new Set([...Object.keys(COLOURS), ...typed])]
  return (
    <div className="capture-more">
      <div className="pair">
        <TextField label="Colour" value={piece.colour} onChange={set('colour')} maxLength={40} list={`colours-${piece.id}`} />
        <TextField label="Metal" value={piece.metal} onChange={set('metal')} maxLength={40} list="recent-metal" />
      </div>
      <datalist id={`colours-${piece.id}`}>{colours.map((colour) => <option value={colour} key={colour} />)}</datalist>
      <p className="hint">A photo only shows the colour. If you know it is 18K or gold plated, type that as the metal.</p>
      <MoneyField label="Buying price (optional)" value={piece.cost} onChange={set('cost')} />
      {onJoin && (
        <button type="button" className="button button-quiet button-wide" onClick={onJoin}>
          <Combine size={18} aria-hidden /> Same piece as the one above
        </button>
      )}
    </div>
  )
}
