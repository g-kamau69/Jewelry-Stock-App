import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { createActions } from '../src/lib/actions.js'
import { getMeta, openDb } from '../src/lib/db.js'
import { freeAt, inUse, keptAt, placeHere, placeWith, spread } from '../src/lib/places.js'
import { badge, history, serverStock, withOps } from '../src/lib/stock.js'

const A = { id: 'a', name: 'Shop A', is_main: true, active: true }
const B = { id: 'b', name: 'Shop B', is_main: false, active: true }
const STORE = { id: 's', name: 'Storage', is_main: false, active: true }
const PLACES = [A, B, STORE]

const product = { id: 'p1', code: 'NK-0042', name: 'Chain', price_mode: 'piece', price_cents: 100000, status: 'active' }
const spot = (place_id, on_hand, needs_check = false) => ({ place_id, on_hand, needs_check })
const size = (places, more = {}) => ({
  id: 'v1', product_id: 'p1', code: 'NK-0042', label: 'Standard', low_level: 1, price_cents: null, status: 'ok',
  on_hand: places.reduce((sum, p) => sum + p.on_hand, 0), places, ...more,
})
const stock = (variant, { item = {}, holds = [] } = {}) =>
  serverStock({ products: [{ ...product, ...item }], variants: [variant], photos: [], photoQueue: [], holds, mainId: 'a' })
const first = (items) => items.get('p1').variants[0]
const ten = () => stock(size([spot('a', 10), spot('b', 5), spot('s', 3)]))

const open = []
afterEach(async () => {
  for (const db of open.splice(0)) await db.delete()
})
function phone(hereId = () => 'b') {
  const db = openDb(crypto.randomUUID())
  open.push(db)
  const actions = createActions({ db, user: { id: 'u1' }, deviceId: 'd', poke: () => {}, hereId })
  return { db, actions, ops: () => db.outbox.toArray() }
}

describe('one product in several places', () => {
  it('shows the count of each place and the sum', () => {
    const variant = first(ten())
    expect(variant.on_hand).toBe(18)
    expect(spread(variant, PLACES)).toEqual([['Shop A', 10], ['Shop B', 5], ['Storage', 3]])
    expect(badge(ten().get('p1'), 'b').text).toBe('5 here')
  })

  it('sells from the place this device works in', async () => {
    const { actions, ops } = phone()
    const base = ten()
    const saleId = await actions.sell({ variant: first(base), name: 'x', price: 1, channelId: null })
    expect((await ops())[0].payload.place_id).toBe('b')
    expect(spread(first(withOps(base, await ops(), [], 'a')), PLACES)).toEqual([['Shop A', 10], ['Shop B', 4], ['Storage', 3]])
    await actions.undoSale({ saleId, variantId: 'v1', qty: 1, name: 'x' })
    expect(spread(first(withOps(base, await ops(), [], 'a')), PLACES)[1]).toEqual(['Shop B', 5])
    expect(spread(first(base), PLACES)[1]).toEqual(['Shop B', 5]) // the server's answer is not touched
  })

  it('moves pieces without changing the sum', async () => {
    const { actions, ops } = phone()
    await actions.transfer({ from: A, to: STORE, lines: [{ variant_id: 'v1', qty: 4 }] })
    const after = first(withOps(ten(), await ops(), [], 'a'))
    expect([after.on_hand, ...spread(after, PLACES).map(([, n]) => n)]).toEqual([18, 6, 5, 7])
    const lines = history([], await ops(), 'v1')
    expect(lines.map((l) => [l.kind, l.place_id, l.change])).toEqual([['transfer', 'a', -4], ['transfer', 's', 4]])
  })

  it('asks for a check when one place is below zero', async () => {
    const { actions, ops } = phone()
    const base = stock(size([spot('a', 5)]))
    await actions.sell({ variant: first(base), name: 'x', price: 1, channelId: null })
    const after = first(withOps(base, await ops(), [], 'a'))
    expect([after.on_hand, after.status]).toEqual([4, 'check'])
  })

  it('clears the check only in the place that was counted', async () => {
    const { actions, ops } = phone()
    const base = stock(size([spot('a', 5, true), spot('b', 2, true)]))
    const line = { variant: first(base), name: 'x', expected: 2, counted: 2 }
    await actions.fixCount({ categoryId: null, ...line })
    expect(first(withOps(base, await ops(), [], 'a')).status).toBe('check')
    await actions.fixCount({ categoryId: null, ...line, expected: 5, counted: 5, placeId: 'a' })
    expect(first(withOps(base, await ops(), [], 'a')).status).toBe('ok')
  })

  it('puts a new piece where the device is', async () => {
    const { actions, ops } = phone()
    const id = await actions.addProduct({ product: { name: 'Ring', price_mode: 'piece', variants: [{ id: 'n1', opening_count: 2 }] }, photos: [] })
    const made = withOps(new Map(), await ops(), [], 'a').get(id)
    expect(made.variants[0].places).toEqual([spot('b', 2)])
    expect(made.place_id).toBe(undefined)
  })

  it('reserves in one place', () => {
    const holds = [{ id: 'h', variant_id: 'v1', place_id: 'b', qty: 5, status: 'open' }]
    const variant = first(stock(size([spot('a', 10), spot('b', 5)]), { holds }))
    expect([freeAt(variant, 'a'), freeAt(variant, 'b')]).toEqual([10, 0])
    expect(placeWith(variant, PLACES, B, freeAt)).toBe(A)
    expect(placeWith(variant, PLACES, B)).toBe(B)
  })
})

describe('places', () => {
  it('falls back to the main place', () => {
    const gone = { ...B, active: false }
    expect(placeHere(PLACES, 'b')).toBe(B)
    expect(placeHere([A, gone], 'b')).toBe(A)
    expect(placeHere([], 'b')).toBe(null)
    expect(inUse([gone, STORE, A])).toEqual([A, STORE])
  })

  it('counts a piece where it is kept', () => {
    const variant = first(stock(size([spot('b', 0)])))
    expect([keptAt(variant, A), keptAt(variant, B)]).toEqual([false, true])
    expect(keptAt(first(stock(size([]))), A)).toBe(true)
  })
})

describe('from before places', () => {
  it('reads counts and changes that name no place', () => {
    const { places: _places, ...old } = size([spot('a', 5)])
    const sale = { op_id: 'o', op_type: 'sale', payload: {}, happened_at: '', effects: [{ variant_id: 'v1', change: -1 }] }
    expect(first(withOps(stock(old), [sale], [], 'a')).places).toEqual([spot('a', 4)])
  })

  it('fetches everything again after the update, and keeps what was not sent', async () => {
    const shop = crypto.randomUUID()
    const before = new Dexie(`stock-${shop}`)
    before.version(1).stores({ categories: 'id', channels: 'id', products: 'id', variants: 'id', photos: 'id', thumbs: 'id', outbox: '++seq, state', problems: 'op_id', photoQueue: 'id', drafts: 'key', meta: 'key' })
    before.version(2).stores({ holds: 'id' })
    await before.table('meta').bulkPut([{ key: 'since', value: 90 }, { key: 'user_id', value: 'u1' }])
    await before.table('outbox').add({ op_id: 'o', state: 'waiting' })
    before.close()
    const db = openDb(shop)
    open.push(db)
    expect(await getMeta(db, 'since')).toBe(undefined)
    expect(await getMeta(db, 'user_id')).toBe('u1')
    expect(await db.outbox.count()).toBe(1)
  })
})

describe('one of a kind', () => {
  it('is never low, and says so', () => {
    const one = stock(size([spot('a', 1)]), { item: { one_of_a_kind: true } })
    expect([first(one).status, badge(one.get('p1')).text]).toEqual(['ok', 'One of a kind'])
    const sold = stock(size([spot('a', 0)]), { item: { one_of_a_kind: true } })
    expect([first(sold).status, badge(sold.get('p1')).text]).toEqual(['sold_out', 'Sold'])
    expect(first(stock(size([spot('a', 1)]))).status).toBe('low')
  })
})
