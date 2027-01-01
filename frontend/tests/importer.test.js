import { describe, expect, it } from 'vitest'
import { moment } from '../src/lib/dates.js'
import { guessColumns, readPieces } from '../src/lib/importer.js'
import { search, serverStock, withOps } from '../src/lib/stock.js'

const categories = [
  { id: 'n', name: 'Necklaces', code_prefix: 'NK' },
  { id: 'w', name: 'Watches', code_prefix: 'WT' },
  { id: 'o', name: 'Other', code_prefix: 'OT' },
]
const load = (rows, headings = ['Name', 'Category', 'Selling price', 'Buying price', 'How many', 'Size', 'Colour', 'Type', 'Gender'], items = []) =>
  readPieces({ rows, columns: guessColumns(headings), categories, items, lowLevel: 1 })

describe('the spreadsheet', () => {
  it('guesses the columns', () => {
    expect(guessColumns(['Item name', 'Cost price', 'Price (KSh)', 'Qty', 'Color', 'Category'])).toEqual({ name: 0, cost: 1, price: 2, count: 3, colour: 4, category: 5 })
  })
  it('puts colours of one piece together', () => {
    const { pieces, wrong, sizes, stock } = load([
      ['Slim watch', 'watch', 'KSh 2,500', '1400', '3', '', 'Gold', 'Chain', 'Ladies'],
      ['slim watch', 'Watches', '2700/=', '', '1', '', 'Black', '', ''],
      ['Bow necklace', 'NK', '1500', '', '', '', '', 'x', 'men'],
    ])
    expect(wrong).toEqual([])
    expect([pieces.length, sizes, stock]).toEqual([2, 3, 4])
    expect(pieces[0]).toMatchObject({ category_id: 'w', kind: 'Chain', gender: 'women', price_cents: 250000 })
    expect(pieces[0].variants.map((v) => [v.colour, v.price_cents, v.unit_cost_cents])).toEqual([['Gold', null, 140000], ['Black', 270000, null]])
    expect(pieces[1]).toMatchObject({ kind: null, gender: null })
    expect(pieces[1].variants[0].size).toBe('One size')
  })
  it('says which rows are wrong, and leaves out what is here', () => {
    const found = load([
      ['', 'Watches', '1'], ['Ring', 'Hats', '10'], ['Ring', 'Hats', '10'], ['X', 'Watches', 'ten'], ['Y', 'Watches', '1', '', '2.5'], ['Chain', 'Necklaces', '5'],
    ], undefined, [{ category_id: 'n', name: 'chain' }])
    expect(found.wrong.map((w) => w.row)).toEqual([2, 4, 5, 6])
    expect([found.pieces.length, found.other, found.already]).toEqual([1, 2, 1])
  })
})

describe('reserved pieces', () => {
  const variants = [{ id: 'v', product_id: 'p', code: 'WT-0001', size: null, colour: 'Gold', on_hand: 3, low_level: 1, status: 'ok' }]
  const products = [{ id: 'p', code: 'WT-0001', name: 'Slim watch', price_mode: 'piece', price_cents: 100, status: 'active', gender: 'women', kind: 'Chain' }]
  const stock = (holds, ops) => withOps(serverStock({ products, variants, photos: [], photoQueue: [], holds }), ops).get('p')
  const hold = { op_id: 'h', op_type: 'hold', payload: { variant_id: 'v', qty: 2, customer: 'Mary' }, happened_at: 'x' }

  it('are counted apart and never twice', () => {
    expect(stock([], [hold])).toMatchObject({ total: 3, reserved: 2 })
    expect(stock([{ id: 'h', variant_id: 'v', qty: 2, status: 'open' }], [hold]).reserved).toBe(2)
    expect(stock([{ id: 'h', variant_id: 'v', qty: 2, status: 'sold' }], []).reserved).toBe(0)
  })
  it('end when they are let go or sold, also offline', () => {
    const end = { op_id: 'e', op_type: 'close_hold', payload: { hold_id: 'h', sold: false } }
    expect(stock([], [hold, end]).reserved).toBe(0)
    expect(stock([{ id: 'h', variant_id: 'v', qty: 2, status: 'open' }], [end]).reserved).toBe(0)
  })
  it('men does not find women', () => {
    const items = [stock([], [])]
    expect(search(items, 'men')).toEqual([])
    expect(search(items, 'women chain')).toHaveLength(1)
  })
  it('says days simply', () => {
    const now = new Date(2027, 0, 8, 10)
    expect(moment(new Date(2027, 0, 9, 23), now)).toBe('tomorrow')
    expect(moment(new Date(2027, 0, 11), now)).toBe('Mon 11 Jan')
  })
})
