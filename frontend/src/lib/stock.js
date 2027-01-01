// What she sees = what the server last said + what this phone did since.
//
// Counts are worked out here every time and never saved. So a retry, a late
// reply or a refused change can never leave a wrong count behind.
import { labelOf } from './colours.js'
import { sellingPrice } from './money.js'
import { countAt } from './places.js'

// Made once: building one of these for every comparison is slow on a phone.
const inOrder = new Intl.Collator('en', { numeric: true })
/** NK-9 before NK-10. */
export const compareCodes = (a, b) => inOrder.compare(a ?? '', b ?? '')

const SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']

function bySize(a, b) {
  const [x, y] = [a, b].map((v) => SIZES.indexOf((v.size ?? '').toUpperCase()))
  if (x !== y) return (x < 0 ? 99 : x) - (y < 0 ? 99 : y)
  return compareCodes(a.code, b.code)
}

function status(variant) {
  // One place below zero needs a look, also when another has enough to hide it.
  if (variant.places.some((spot) => spot.needs_check || spot.on_hand < 0)) return 'check'
  if (variant.on_hand === 0) return 'sold_out'
  if (variant.only) return 'ok' // the only one of its kind is never low
  return variant.on_hand <= variant.low_level ? 'low' : 'ok'
}

function finish(product) {
  product.variants.sort(bySize)
  for (const variant of product.variants) {
    variant.price = sellingPrice(product, variant)
    variant.only = Boolean(product.one_of_a_kind)
    variant.status = status(variant)
    variant.reserved = variant.holds.reduce((sum, hold) => sum + hold.qty, 0)
  }
  product.reserved = product.variants.reduce((sum, v) => sum + v.reserved, 0)
  product.total = product.variants.reduce((sum, v) => sum + v.on_hand, 0)
}

/** Products as the server last described them: a Map of id -> product. */
export function serverStock({ products, variants, photos, photoQueue, holds = [], mainId = null }) {
  const items = new Map()
  for (const row of products) items.set(row.id, { ...row, variants: [], photos: [] })
  const held = new Map()
  for (const hold of holds) {
    if (hold.status === 'open') held.set(hold.variant_id, [...(held.get(hold.variant_id) ?? []), hold])
  }
  for (const row of variants) {
    items.get(row.product_id)?.variants.push({
      ...row,
      holds: held.get(row.id) ?? [],
      // Counts from before places: everything is in the main one.
      places: row.places ?? [{ place_id: mainId, on_hand: row.on_hand, needs_check: row.status === 'check' && row.on_hand >= 0 }],
    })
  }
  const here = new Set()
  for (const photo of photos) {
    if (photo.status !== 'uploaded') continue
    here.add(photo.id)
    items.get(photo.product_id)?.photos.push(photo)
  }
  for (const item of items.values()) {
    item.photos.sort((a, b) => b.is_cover - a.is_cover || a.sort_order - b.sort_order)
    addQueued(item, photoQueue, here)
    finish(item)
  }
  return items
}

function addQueued(item, photoQueue, here = new Set()) {
  const mine = photoQueue.filter((p) => p.product_id === item.id && !here.has(p.id))
  mine.sort((a, b) => a.sort_order - b.sort_order)
  item.photos.push(...mine.map(({ id, product_id, sort_order, colour }) => ({ id, product_id, sort_order, colour, queued: true })))
}

function newVariant(productId, { place_id, ...fields }) {
  const count = fields.opening_count ?? 0
  return {
    low_level: 1,
    price_cents: null,
    weight_g_override: null,
    size: null,
    colour: null,
    metal: null,
    ...fields,
    label: fields.label ?? labelOf(fields),
    product_id: productId,
    code: null, // the server makes the code
    avg_cost_cents: null,
    on_hand: count,
    places: count ? [{ place_id, on_hand: count, needs_check: false }] : [],
    holds: [],
  }
}

const owners = new WeakMap()
/** Which product each size belongs to. Worked out once for each `base`. */
function ownersOf(base) {
  if (!owners.has(base)) {
    const map = new Map()
    for (const item of base.values()) for (const v of item.variants) map.set(v.id, item.id)
    owners.set(base, map)
  }
  return owners.get(base)
}

/** The server's stock with this phone's own changes on top. A change without a
 *  place is from before places, and the server puts it in the main one. */
export function withOps(base, ops, photoQueue = [], mainId = null) {
  if (!ops.length) return base
  const items = new Map(base)
  const touched = new Map()
  const added = new Map() // variant id -> product id, for sizes made here
  const known = ownersOf(base)
  const holdOf = new Map() // hold id -> variant id, for all open ones
  for (const item of base.values()) for (const v of item.variants) for (const h of v.holds) holdOf.set(h.id, v.id)

  // Copy a product before changing it, so `base` stays as it was.
  const edit = (id) => {
    if (!touched.has(id)) {
      const item = items.get(id)
      if (!item) return null
      const copy = { ...item, waiting: true, variants: item.variants.map((v) => ({ ...v, places: v.places.map((spot) => ({ ...spot })) })) }
      touched.set(id, copy)
      items.set(id, copy)
    }
    return touched.get(id)
  }
  const editVariant = (id) => edit(added.get(id) ?? known.get(id))?.variants.find((v) => v.id === id)
  const addVariant = (item, fields) => {
    if (item.variants.some((v) => v.id === fields.id)) return
    item.variants.push(newVariant(item.id, { ...fields, place_id: fields.place_id ?? mainId }))
    added.set(fields.id, item.id)
  }
  const spotOf = (variant, placeId) => {
    const place_id = placeId ?? mainId
    let spot = variant.places.find((s) => s.place_id === place_id)
    if (!spot) variant.places.push((spot = { place_id, on_hand: 0, needs_check: false }))
    return spot
  }

  for (const { op_id, op_type, payload, happened_at, effects = [] } of ops) {
    if (op_type === 'create_product') {
      if (!items.has(op_id)) {
        const { variants, place_id, ...fields } = payload
        const item = { ...fields, id: op_id, code: null, status: 'active', variants: [], photos: [] }
        addQueued(item, photoQueue)
        items.set(op_id, item)
        for (const fields of variants) addVariant(edit(op_id), { ...fields, place_id })
      }
    } else if (op_type === 'add_variant') {
      const item = edit(payload.product_id)
      if (item) addVariant(item, { ...payload, id: op_id })
    } else if (op_type === 'edit_product') {
      const { product_id, ...fields } = payload
      const item = edit(product_id)
      if (item) Object.assign(item, fields)
    } else if (op_type === 'edit_variant') {
      const { variant_id, ...fields } = payload
      const variant = editVariant(variant_id)
      if (variant) Object.assign(variant, fields)
    } else if (op_type === 'hold') {
      const variant = editVariant(payload.variant_id)
      if (variant && !holdOf.has(op_id)) {
        variant.holds = [...variant.holds, { ...payload, place_id: payload.place_id ?? mainId, id: op_id, status: 'open', happened_at }]
        holdOf.set(op_id, variant.id)
      }
    } else if (op_type === 'close_hold') {
      const variant = editVariant(holdOf.get(payload.hold_id))
      if (variant) variant.holds = variant.holds.filter((hold) => hold.id !== payload.hold_id)
    } else if (op_type === 'count_line') {
      const variant = editVariant(payload.variant_id)
      if (variant) spotOf(variant, effects[0]?.place_id).needs_check = false
    }
    for (const { variant_id, place_id, change } of effects) {
      const variant = editVariant(variant_id)
      if (!variant || !change) continue
      variant.on_hand += change
      spotOf(variant, place_id).on_hand += change
    }
  }
  for (const item of touched.values()) finish(item)
  return items
}

/** The one word or number on a picture in the grid. With a place, its count there. */
export function badge(item, placeId = null) {
  if (item.variants.some((v) => v.status === 'check')) return { kind: 'check', text: 'Check count' }
  if (placeId) return { kind: 'ok', text: `${item.variants.reduce((sum, v) => sum + countAt(v, placeId), 0)} here` }
  if (item.one_of_a_kind) return item.total ? { kind: 'ok', text: 'One of a kind' } : { kind: 'sold_out', text: 'Sold' }
  if (item.total === 0) return { kind: 'sold_out', text: 'Sold out' }
  const low = item.variants.filter((v) => v.status !== 'ok').length
  if (low) return { kind: 'low', text: item.variants.length === 1 ? `Low, ${item.total} left` : `${item.total} left, ${low} low` }
  return { kind: 'ok', text: `${item.total} left` }
}

/** "42" finds NK-0042, "men" finds men's watches. Every word typed must be in the code, name or colour. */
export function search(items, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return items
  return items.filter((item) => {
    const all = [item.code, item.name, item.kind, ...item.variants.flatMap((v) => [v.code, v.colour])].join(' ').toLowerCase()
    // Apart, because "men" is also inside "women".
    const gender = item.gender ?? ''
    return words.every((word) => all.includes(word) || gender.startsWith(word))
  })
}

const KINDS = { sale: 'sale', void_sale: 'void', return: 'return', intake: 'intake', transfer: 'transfer', count_line: 'fix' }

/**
 * One size's history, newest first: the server's moves, plus what this phone
 * has not sent. Each sale line says how many of its pieces are still out.
 */
export function history(moves, ops, variantId) {
  const seen = new Set(moves.map((m) => `${m.kind} ${Date.parse(m.happened_at)}`))
  const mine = []
  for (const op of ops) {
    const kind = KINDS[op.op_type]
    if (!kind || seen.has(`${kind} ${Date.parse(op.happened_at)}`)) continue
    for (const effect of op.effects ?? []) {
      if (effect.variant_id !== variantId || !effect.change) continue
      mine.push({
        id: op.op_id,
        kind,
        change: effect.change,
        place_id: effect.place_id,
        reason: op.payload.reason ?? null,
        ref_id: op.payload.sale_id ?? op.op_id,
        happened_at: op.happened_at,
        waiting: true,
      })
    }
  }
  const all = [...moves, ...mine]
  const out = new Map()
  const undone = new Set()
  for (const { kind, ref_id, change } of all) {
    if (!['sale', 'void', 'return'].includes(kind)) continue
    out.set(ref_id, (out.get(ref_id) ?? 0) - change)
    if (kind === 'void') undone.add(ref_id)
  }
  return all
    .map((move) =>
      move.kind === 'sale'
        ? { ...move, still_out: out.get(move.ref_id), undone: undone.has(move.ref_id) }
        : move,
    )
    .sort((a, b) => Date.parse(b.happened_at) - Date.parse(a.happened_at))
}
