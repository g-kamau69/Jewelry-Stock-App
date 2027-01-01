// Many new pieces from many photos. Each photo starts as one piece. The photo
// model fills in what it can see, she checks it, and nothing is stock until
// she saves. Without the internet or the model she fills it in herself.
import { newId } from './actions.js'
import { askAboutPhoto } from './find.js'
import { isWatch } from './importer.js'
import { readMoney } from './money.js'
import { MOST_PHOTOS } from './photos.js'

export const MOST_PIECES = 40 // at a time, so that a cheap phone keeps up
const SEEN = ['category_id', 'style', 'design', 'colour', 'metal']

/** state: new (not asked yet), seen (the model looked), alone (it could not). */
export const newPiece = (photoId) => ({
  id: newId(), photos: [photoId], state: 'new', details_id: null, mine: [],
  category_id: null, style: null, design: null, colour: '', metal: '', name: '', count: '1', price: '', cost: '',
})

/** She typed or picked something. The model never changes it after that. */
export function change(piece, fields, categories) {
  const mine = [...new Set([...piece.mine, ...Object.keys(fields)])]
  const next = { ...piece, ...fields, mine }
  // A hoop is only a hoop among the earrings.
  if ('category_id' in fields && fields.category_id !== piece.category_id) next.style = null
  return named(next, categories)
}

/** Put in what the model saw, but only where she did nothing herself. */
export function fillIn(piece, seen, categories) {
  const next = { ...piece, state: seen.status === 'ready' ? 'seen' : 'alone', details_id: seen.id ?? null }
  if (seen.status !== 'ready') return next
  for (const field of SEEN) {
    if (!piece.mine.includes(field) && seen[field]) next[field] = seen[field]
  }
  // Its style belongs to the category it saw, not to the one she picked.
  if (next.category_id !== seen.category_id) next.style = null
  return named(next, categories)
}

const named = (piece, categories) => (piece.mine.includes('name') ? piece : { ...piece, name: nameOf(piece, categories) })

/** "Gold heart pendant necklace", from the parts we have. */
export function nameOf(piece, categories) {
  const category = categories.find((c) => c.id === piece.category_id)
  if (!category) return ''
  const words = [piece.colour, piece.design, piece.style, oneOf(category)].map((word) => (word ?? '').trim().toLowerCase())
  // "Bangle bracelet" is only a bangle.
  if (words[2] === 'bangle' && words[3] === 'bracelet') words.pop()
  const name = words.filter((word, i) => word && words.indexOf(word) === i).join(' ')
  return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 120)
}

function oneOf({ name }) {
  const word = name.trim().toLowerCase()
  if (/earrings?$/.test(word)) return 'earrings' // always two
  if (word === 'sets') return 'jewelry set'
  if (word === 'other') return 'piece'
  return word.replace(/(ch|sh|ss|x)es$/, '$1').replace(/([^s])s$/, '$1')
}

/** What is still missing, in words, or null when it can be saved. */
export function missing(piece) {
  if (!piece.category_id) return 'Pick a category'
  if (!piece.name.trim()) return 'Give it a name'
  if (readMoney(piece.price) === undefined) return 'Type a price like 1200'
  if (readMoney(piece.cost) === undefined) return 'Type a buying price like 800'
  return null
}

/** Another photo of the same piece: it joins the one before it. */
export function joinUp(pieces, id) {
  const at = pieces.findIndex((piece) => piece.id === id)
  if (at < 1 || pieces[at - 1].photos.length + pieces[at].photos.length > MOST_PHOTOS) return pieces
  const before = { ...pieces[at - 1], photos: [...pieces[at - 1].photos, ...pieces[at].photos] }
  return [...pieces.slice(0, at - 1), before, ...pieces.slice(at + 1)]
}

/** The product to save. Karat and weight are not in it: a photo can't show them. */
export function toProduct(piece, categories, lowLevel) {
  const watch = isWatch(categories.find((c) => c.id === piece.category_id))
  const price = readMoney(piece.price)
  return {
    category_id: piece.category_id,
    name: piece.name.trim(),
    price_mode: 'piece',
    price_cents: price,
    metal: piece.metal.trim() || null,
    kind: (watch && piece.style) || null,
    gender: null,
    weight_g: null,
    purity: null,
    photo_details_id: piece.details_id,
    variants: [{
      id: newId(),
      size: 'One size',
      colour: piece.colour.trim() || null,
      low_level: lowLevel,
      price_cents: null,
      weight_g_override: null,
      opening_count: Number(piece.count) || 0,
      unit_cost_cents: readMoney(piece.cost),
    }],
  }
}

/**
 * Asks about the photos, two at a time, in the order of the list.
 * When the model does not answer in time, it is not asked about the others.
 */
export function createLooker({ calls, onSeen, wait }) {
  const busy = new Set()
  const answered = new Set() // the list on the screen can be a moment behind
  let stopped = false
  let quiet = false // nobody answers
  let offline = false
  const ask = async (piece, photo, more) => {
    busy.add(piece.id)
    const tell = (seen) => {
      answered.add(piece.id)
      onSeen(piece.id, seen)
    }
    try {
      const seen = await askAboutPhoto(calls, photo, { gone: () => stopped, wait })
      if (stopped) return
      if (seen.status === 'waiting') quiet = true
      tell(seen)
    } catch (error) {
      if (stopped) return
      // No internet: leave it as new, and ask again when the phone is online.
      if (error.status === 0) {
        offline = true
        return
      }
      if (error.status !== 413 && error.status !== 422) quiet = true
      tell({ status: 'failed' })
    } finally {
      busy.delete(piece.id)
      if (!stopped) more()
    }
  }
  return {
    look(pieces, photoOf, more = () => {}) {
      for (const piece of pieces) {
        if (stopped || offline || (busy.size >= 2 && !quiet)) return
        if (piece.state !== 'new' || busy.has(piece.id) || answered.has(piece.id)) continue
        if (quiet) onSeen(piece.id, { status: 'failed' })
        else if (photoOf(piece)) ask(piece, photoOf(piece), more)
      }
    },
    online() {
      offline = false
    },
    stop() {
      stopped = true
    },
  }
}
