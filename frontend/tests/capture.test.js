import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client.js'
import { change, createLooker, fillIn, joinUp, missing, nameOf, newPiece, toProduct } from '../src/lib/capture.js'

const categories = [
  { id: 'nk', name: 'Necklaces', code_prefix: 'NK' }, { id: 'er', name: 'Earrings', code_prefix: 'ER' },
  { id: 'br', name: 'Bracelets', code_prefix: 'BR' }, { id: 'wt', name: 'Watches', code_prefix: 'WT' },
  { id: 'ot', name: 'Other', code_prefix: 'OT' },
]
const seen = { id: 's1', status: 'ready', category_id: 'nk', style: 'Pendant', design: 'Heart', metal: 'Gold-coloured', colour: 'Gold' }
const fresh = () => newPiece('photo1')
const filled = (more) => fillIn(fresh(), { ...seen, ...more }, categories)

describe('what the photo suggests', () => {
  it('fills in the piece and gives it a name', () => {
    expect(filled()).toMatchObject({ state: 'seen', category_id: 'nk', colour: 'Gold', metal: 'Gold-coloured', name: 'Gold heart pendant necklace' })
  })

  it('makes names that sound right', () => {
    const name = (fields) => nameOf({ ...fresh(), ...fields }, categories)
    expect(name({ category_id: 'er', colour: 'Blue', style: 'Stud' })).toBe('Blue stud earrings')
    expect(name({ category_id: 'br', colour: 'Gold', style: 'Bangle' })).toBe('Gold bangle')
    expect(name({ category_id: 'wt', colour: 'Black', style: 'Digital' })).toBe('Black digital watch')
    expect(name({ category_id: 'ot', colour: 'Silver', design: 'Flower' })).toBe('Silver flower piece')
    expect(name({ colour: 'Gold' })).toBe('')
  })

  it('never changes what she typed while it was looking', () => {
    const typed = change(change(fresh(), { name: 'Mama Njeri set' }, categories), { colour: 'Rose gold' }, categories)
    expect(fillIn(typed, seen, categories)).toMatchObject({ name: 'Mama Njeri set', colour: 'Rose gold', category_id: 'nk' })
  })

  it('a style goes when the category changes, and the name follows', () => {
    expect(change(filled(), { category_id: 'er' }, categories)).toMatchObject({ style: null, name: 'Gold heart earrings' })
    const picked = change(fresh(), { category_id: 'er' }, categories)
    expect(fillIn(picked, seen, categories).style).toBe(null)
  })

  it('leaves the piece to her when the photo could not be read', () => {
    const alone = fillIn(fresh(), { status: 'failed' }, categories)
    expect(alone).toMatchObject({ state: 'alone', category_id: null })
    expect(missing(alone)).toBe('Pick a category')
  })
})

describe('saving', () => {
  it('sends what is on the screen, and no karat or weight', () => {
    const piece = change(filled(), { price: '1,500', count: '3', cost: '700' }, categories)
    const product = toProduct(piece, categories, 2)
    expect(product).toMatchObject({ category_id: 'nk', price_cents: 150000, metal: 'Gold-coloured', purity: null, weight_g: null, kind: null, photo_details_id: 's1' })
    expect(product.variants).toEqual([expect.objectContaining({ size: 'One size', colour: 'Gold', opening_count: 3, unit_cost_cents: 70000, low_level: 2 })])
  })

  it('a watch keeps its type', () => {
    expect(toProduct(filled({ category_id: 'wt', style: 'Smart' }), categories, 1).kind).toBe('Smart')
  })

  it('says what is missing', () => {
    expect(missing(filled())).toBe(null)
    expect(missing(change(filled(), { price: 'abc' }, categories))).toMatch('price')
    expect(missing(change(filled(), { name: ' ' }, categories))).toMatch('name')
  })

  it('joins two photos of the same piece', () => {
    const [a, b, c] = ['1', '2', '3'].map(newPiece)
    expect(joinUp([a, b, c], b.id)).toEqual([{ ...a, photos: ['1', '2'] }, c])
    expect(joinUp([a, b], a.id)).toEqual([a, b])
  })
})

describe('asking about the photos', () => {
  const settle = () => new Promise((done) => setTimeout(done))
  const setup = (start) => {
    let list = ['1', '2', '3', '4'].map(newPiece)
    const calls = { start: vi.fn(start), get: vi.fn(async () => ({ status: 'waiting' })) }
    const looker = createLooker({
      calls, wait: async () => {},
      onSeen: (id, answer) => {
        list = list.map((p) => (p.id === id ? fillIn(p, answer, categories) : p))
      },
    })
    const look = () => looker.look(list, () => 'photo', look)
    return { calls, looker, look, states: () => list.map((p) => p.state) }
  }

  it('asks two at a time, and each only once', async () => {
    const waiting = []
    const { calls, look, states } = setup(() => new Promise((done) => waiting.push(done)))
    look()
    look()
    expect(calls.start).toHaveBeenCalledTimes(2)
    for (let i = 0; i < 4; i += 1) {
      waiting[i](seen)
      await settle()
    }
    expect(calls.start).toHaveBeenCalledTimes(4)
    expect(states()).toEqual(['seen', 'seen', 'seen', 'seen'])
  })

  it('does not ask again when the screen is a moment behind', async () => {
    const list = ['1', '2', '3'].map(newPiece) // never updated
    const start = vi.fn(async () => seen)
    const looker = createLooker({ calls: { start }, onSeen: () => {}, wait: async () => {} })
    const look = () => looker.look(list, () => 'photo', look)
    look()
    await settle()
    expect(start).toHaveBeenCalledTimes(3)
  })

  it('stops asking when nobody answers', async () => {
    const { calls, look, states } = setup(async () => ({ status: 'waiting' }))
    look()
    await settle()
    expect(states()).toEqual(['alone', 'alone', 'alone', 'alone'])
    expect(calls.start).toHaveBeenCalledTimes(2)
  })

  it('without internet it waits, and asks again later', async () => {
    let online = false
    const { calls, looker, look, states } = setup(async () => {
      if (!online) throw new ApiError(0, 'No connection')
      return seen
    })
    look()
    await settle()
    expect(states()).toEqual(['new', 'new', 'new', 'new'])
    expect(calls.start).toHaveBeenCalledTimes(2)
    online = true
    looker.online()
    look()
    await settle()
    expect(states()).toEqual(['seen', 'seen', 'seen', 'seen'])
  })
})
