import 'fake-indexeddb/auto'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { ApiError } from '../src/api/client.js'
import { createActions } from '../src/lib/actions.js'
import { dropProblem, openDb, retryProblems, welcome } from '../src/lib/db.js'
import { money, priceByWeight, readGrams, readMoney } from '../src/lib/money.js'
import { badge, history, search, serverStock, withOps } from '../src/lib/stock.js'
import { createSync } from '../src/lib/sync.js'

describe('money', () => {
  it('shows and reads whole cents', () => {
    expect(money(125000)).toBe('KSh 1,250')
    expect(money(123456750)).toBe('KSh 1,234,567.50')
    expect(readMoney('1,250.5')).toBe(125050)
    expect(readMoney('0.29')).toBe(29)
    expect(readMoney('')).toBe(null)
    expect(readMoney('12.345')).toBe(undefined)
    expect(readMoney('-5')).toBe(undefined)
    expect(readGrams('3.5')).toBe('3.5')
    expect(readGrams('0')).toBe(undefined)
  })
  it('prices by weight with no floats', () => {
    expect(priceByWeight(650000, '3.500')).toBe(2275000)
    expect(priceByWeight(333, '1.5')).toBe(500) // 499.5 goes up
    expect(priceByWeight(100_000_000_000, '10')).toBe(1_000_000_000_000)
  })
})

// A small stand-in for the server. It keeps the same promises: each change is
// done once, and a pull returns every count.
function fakeServer() {
  const server = {
    counts: { v1: 5 },
    done: new Map(),
    refuse: new Set(),
    crash: new Set(),
    loseReply: false,
    down: false,
    storage: true,
    photos: new Map(),
    calls: [],
    now: () => new Date().toISOString(),
  }
  const apply = (op) => {
    if (server.crash.has(op.op_id)) throw new ApiError(500, 'boom')
    if (server.done.has(op.op_id)) return { op_id: op.op_id, status: 'duplicate' }
    if (server.refuse.has(op.op_type)) return { op_id: op.op_id, status: 'rejected', reason: 'No' }
    server.done.set(op.op_id, op)
    if (op.op_type === 'sale') for (const i of op.payload.items) server.counts[i.variant_id] -= i.qty
    if (op.op_type === 'void_sale') server.counts.v1 += 1
    return { op_id: op.op_id, status: 'ok' }
  }
  server.call = async (method, path, body) => {
    server.calls.push(path)
    if (server.down) throw new ApiError(0, 'No connection')
    if (path === '/me') return {}
    if (path === '/sync/push') {
      const results = body.ops.map(apply)
      if (server.loseReply) {
        server.loseReply = false
        throw new ApiError(0, 'No connection')
      }
      return { server_time: server.now(), results }
    }
    if (path.startsWith('/sync/pull')) {
      return {
        server_time: server.now(),
        next_since: 7,
        categories: [], channels: [], photos: [],
        products: [{ id: 'p1', code: 'NK-0042', name: 'Gold chain', price_mode: 'piece', price_cents: 100000, status: 'active' }],
        variants: [variant('v1', server.counts.v1)],
      }
    }
    if (path === '/photos/upload-url') {
      if (!server.storage) throw new ApiError(503, 'Photo storage is not set up yet')
      const before = server.photos.get(body.id)
      if (before?.status === 'uploaded') throw new ApiError(409, 'This photo is already saved')
      server.photos.set(body.id, { id: body.id, product_id: 'p1', is_cover: true, sort_order: 0, status: 'pending', colour: body.colour })
      return { upload_url: 'full', thumb_upload_url: 'thumb', content_type: 'image/jpeg' }
    }
    if (path.endsWith('/confirm')) {
      const photo = server.photos.get(path.split('/')[2])
      photo.status = 'uploaded'
      if (server.loseReply) {
        server.loseReply = false
        throw new ApiError(0, 'No connection')
      }
      return { ...photo }
    }
    if (method === 'PATCH' && path.startsWith('/photos/')) {
      if (body.colour === 'Gone') throw new ApiError(422, 'This piece does not come in that colour')
      return { ...Object.assign(server.photos.get(path.split('/')[2]), body) }
    }
    throw new Error(path)
  }
  return server
}

const variant = (id, on_hand, more = {}) => ({
  id, product_id: 'p1', code: 'NK-0042', label: 'S', size: 'S', on_hand,
  low_level: 1, price_cents: null, status: on_hand < 0 ? 'check' : 'ok', ...more,
})

let db, server, sync, act, uploads
const user = { id: 'u1', role: 'owner' }

async function look() {
  const read = (name) => db[name].toArray()
  const [products, variants, photos, photoQueue, ops] = await Promise.all(
    ['products', 'variants', 'photos', 'photoQueue', 'outbox'].map(read),
  )
  return withOps(serverStock({ products, variants, photos, photoQueue }), ops, photoQueue)
}
const count = async () => (await look()).get('p1').variants[0].on_hand
const sell = () => act.sell({ variant: { id: 'v1' }, name: 'NK-0042', price: 100000, channelId: 'c1' })

beforeEach(async () => {
  db = openDb(crypto.randomUUID())
  server = fakeServer()
  uploads = []
  sync = createSync({ db, call: server.call, put: async (url) => void uploads.push(url) })
  act = createActions({ db, user, deviceId: 'd1', poke: () => {} })
  await sync.run()
})
afterEach(async () => {
  sync.stop()
  await db.delete()
})

describe('sync', () => {
  it('shows a sale at once, and the same count after it is sent', async () => {
    await sell()
    expect(await count()).toBe(4)
    expect(server.counts.v1).toBe(5)
    expect(await sync.run()).toBe(true)
    expect(await count()).toBe(4)
    expect(server.counts.v1).toBe(4)
    expect(await db.outbox.count()).toBe(0)
  })

  it('sends again after a lost reply, and nothing doubles', async () => {
    await sell()
    await sell()
    server.loseReply = true
    expect(await sync.run()).toBe(false)
    expect(sync.get().offline).toBe(true)
    expect(await count()).toBe(3)
    expect(await sync.run()).toBe(true)
    expect(server.counts.v1).toBe(3)
    expect(await count()).toBe(3)
  })

  it('counts a sale once when the push worked and the pull did not', async () => {
    await sell()
    const call = server.call
    let blocked = true
    const flaky = createSync({
      db,
      call: (m, path, body) =>
        blocked && path.startsWith('/sync/pull') ? Promise.reject(new ApiError(0, '')) : call(m, path, body),
    })
    await flaky.run()
    expect(await count()).toBe(4)
    blocked = false
    await flaky.run()
    flaky.stop()
    expect(await count()).toBe(4)
    expect(await db.outbox.count()).toBe(0)
  })

  it('works through more than one batch', async () => {
    server.counts.v1 = 200
    await sync.run()
    for (let i = 0; i < 120; i++) await sell()
    await sync.run()
    expect(server.counts.v1).toBe(80)
    expect(await count()).toBe(80)
  })

  it('puts a refused change aside, keeps the rest, and can send it again', async () => {
    server.refuse.add('sale')
    await sell()
    await act.undoSale({ saleId: 'old', variantId: 'v1', qty: 1, name: 'x' })
    await sync.run()
    expect(await count()).toBe(6)
    expect((await db.problems.toArray())[0].reason).toBe('No')
    server.refuse.clear()
    await retryProblems(db)
    expect(await count()).toBe(5)
    await sync.run()
    expect(await count()).toBe(5)
    expect(await db.problems.count()).toBe(0)
  })

  it('sends a sale again after one server error', async () => {
    const id = await sell()
    server.crash.add(id)
    expect(await sync.run()).toBe(false)
    expect(await count()).toBe(4)
    expect(await db.problems.count()).toBe(0)
    server.crash.clear()
    expect(await sync.run()).toBe(true)
    expect(server.counts.v1).toBe(4)
    expect(await db.outbox.count()).toBe(0)
  })

  it('a change that always breaks the server does not hold up the others for ever', async () => {
    server.crash.add(await sell())
    await sell()
    for (let i = 0; i < 3; i++) expect(await sync.run()).toBe(false)
    expect(await db.problems.count()).toBe(0)
    expect(await sync.run()).toBe(true)
    expect(server.counts.v1).toBe(4)
    expect(await db.problems.count()).toBe(1)
  })

  it('keeps everything when the whole server is broken', async () => {
    await sell()
    const broken = createSync({ db, call: () => Promise.reject(new ApiError(500, 'boom')) })
    expect(await broken.run()).toBe(false)
    broken.stop()
    expect(await db.outbox.count()).toBe(1)
    expect(await db.problems.count()).toBe(0)
  })

  it('logs out on 401 and keeps what was not sent', async () => {
    await sell()
    let out = false
    const old = createSync({ db, call: () => Promise.reject(new ApiError(401, '')), onLoggedOut: () => (out = true) })
    await old.run()
    expect(out).toBe(true)
    expect(await db.outbox.count()).toBe(1)
  })

  it('warns when the phone clock is far off', async () => {
    server.now = () => new Date(Date.now() - 20 * 60_000).toISOString()
    await sync.run()
    expect(sync.get().clockOff).toBe(true)
  })

  it('hides buying prices from the next person', async () => {
    await db.variants.update('v1', { avg_cost_cents: 500 })
    await welcome(db, { id: 'u2' })
    expect((await db.variants.get('v1')).avg_cost_cents).toBe(null)
    expect((await db.meta.get('since')).value).toBe(0)
  })
})

describe('photos', () => {
  const photo = (id) => ({ id, full: new Blob(['full']), thumb: new Blob(['t']), taken_at: null })

  it('wait for storage, then go up small one first', async () => {
    server.storage = false
    await act.addPhotos('p1', [photo('a')], 0)
    await sync.uploadPhotos()
    expect(sync.get().photos).toBe('not_set_up')
    expect((await look()).get('p1').photos).toHaveLength(1)
    server.storage = true
    await sync.uploadPhotos()
    expect(uploads).toEqual(['thumb', 'full'])
    expect(await db.photoQueue.count()).toBe(0)
    expect(await db.thumbs.count()).toBe(1)
    expect((await look()).get('p1').photos).toHaveLength(1)
  })

  it('wait until their product has reached the server', async () => {
    await act.addPhotos('new', [photo('a')], 0)
    await sync.uploadPhotos()
    expect(uploads).toEqual([])
    expect(await db.photoQueue.count()).toBe(1)
  })

  it('take their colour along', async () => {
    await act.addPhotos('p1', [{ ...photo('a'), colour: 'Gold' }], 0)
    expect((await look()).get('p1').photos[0].colour).toBe('Gold')
    expect(await act.setQueuedColour('a', 'Silver')).toBe(true)
    await sync.uploadPhotos()
    expect((await look()).get('p1').photos[0]).toMatchObject({ colour: 'Silver', status: 'uploaded' })
    expect(server.calls.filter((path) => path === '/photos/a')).toEqual([]) // no extra call
    expect(await act.setQueuedColour('a', 'Gold')).toBe(false)
  })

  it('keep a colour that was picked while they were on their way', async () => {
    const put = async () => void (await act.setQueuedColour('a', 'Gold'))
    const slow = createSync({ db, call: server.call, put })
    await act.addPhotos('p1', [photo('a')], 0)
    await slow.uploadPhotos()
    slow.stop()
    expect(server.photos.get('a').colour).toBe('Gold')
    expect((await db.photos.get('a')).colour).toBe('Gold')
  })

  it('keep a colour that was picked after a lost answer', async () => {
    await act.addPhotos('p1', [photo('a')], 0)
    server.loseReply = true
    await sync.uploadPhotos()
    expect(await db.photoQueue.count()).toBe(1)
    await act.setQueuedColour('a', 'Gold')
    await sync.uploadPhotos()
    expect(server.photos.get('a').colour).toBe('Gold')
    expect(await db.photoQueue.count()).toBe(0)
  })

  it('are saved even when their colour is gone', async () => {
    await act.addPhotos('p1', [photo('a')], 0)
    const slow = createSync({ db, call: server.call, put: async () => void (await act.setQueuedColour('a', 'Gone')) })
    await slow.uploadPhotos()
    slow.stop()
    expect(await db.photoQueue.count()).toBe(0)
    expect((await db.photos.get('a')).status).toBe('uploaded')
  })
})

describe('what she sees', () => {
  const product = {
    category_id: 'c', name: 'Ring', price_mode: 'piece', price_cents: 80000,
    variants: [
      { id: 'l', size: 'L', opening_count: 0, price_cents: 120000 },
      { id: 's', size: 'S', opening_count: 3 },
    ],
  }

  it('a product made offline can be sold, and dropped if refused', async () => {
    const id = await act.addProduct({ product, photos: [{ id: 'x', full: new Blob(), thumb: new Blob() }] })
    await act.sell({ variant: { id: 's' }, name: 'Ring', price: 80000 })
    const item = (await look()).get(id)
    expect(item.code).toBe(null)
    expect(item.photos).toHaveLength(1)
    expect(item.variants.map((v) => [v.label, v.on_hand, v.price, v.status])).toEqual([
      ['S', 2, 80000, 'ok'],
      ['L', 0, 120000, 'sold_out'],
    ])
    server.refuse.add('create_product').add('sale')
    await sync.run()
    expect((await look()).has(id)).toBe(false)
    await dropProblem(db, id)
    expect(await db.photoQueue.count()).toBe(0)
  })

  it('a new price reaches sizes that have none of their own', async () => {
    await act.editProduct('p1', 'x', { price_cents: 90000 })
    expect((await look()).get('p1').variants[0].price).toBe(90000)
  })

  it('flags below zero, and a count clears the flag', async () => {
    server.counts.v1 = 0
    await sync.run()
    await sell()
    let item = (await look()).get('p1')
    expect(badge(item)).toEqual({ kind: 'check', text: 'Check count' })
    await act.fixCount({ categoryId: 'c', variant: { id: 'v1' }, name: 'x', expected: -1, counted: 2, reason: 'Found extra' })
    item = (await look()).get('p1')
    expect(badge(item)).toEqual({ kind: 'ok', text: '2 left' })
  })

  it('says how many sizes are low next to the whole count', () => {
    const item = (...status) => ({ total: 6, variants: status.map((s) => ({ status: s })) })
    expect(badge(item('low')).text).toBe('Low, 6 left')
    expect(badge(item('ok', 'low')).text).toBe('6 left, 1 low')
    expect(badge(item('ok', 'ok')).text).toBe('6 left')
  })

  it('finds by part of the code or name', async () => {
    const items = [...(await look()).values()]
    expect(search(items, '42')).toHaveLength(1)
    expect(search(items, 'chain gold')).toHaveLength(1)
    expect(search(items, 'silver')).toHaveLength(0)
  })

  it('history joins sent and unsent moves without repeats', async () => {
    const at = '2027-01-09T10:00:00.000Z'
    const moves = [{ id: 'm', kind: 'sale', change: -2, ref_id: 's1', happened_at: '2027-01-09T10:00:00Z' }]
    const ops = [
      { op_id: 's1', op_type: 'sale', payload: {}, effects: [{ variant_id: 'v1', change: -2 }], happened_at: at },
      { op_id: 'r1', op_type: 'return', payload: { sale_id: 's1' }, effects: [{ variant_id: 'v1', change: 1 }], happened_at: '2027-01-09T11:00:00Z' },
    ]
    const lines = history(moves, ops, 'v1')
    expect(lines.map((l) => l.kind)).toEqual(['return', 'sale'])
    expect(lines[1]).toMatchObject({ still_out: 1, undone: false })
  })
})
