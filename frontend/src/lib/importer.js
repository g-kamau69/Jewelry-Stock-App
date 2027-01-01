// Turns the rows of a spreadsheet into new pieces. Rows with the same name and
// category are one piece in several sizes or colours.
import { newId } from './actions.js'
import { labelOf } from './colours.js'
import { readMoney } from './money.js'

export const FIELDS = [
  ['name', 'Name', /^(item|product|piece)?\s*(name|item|product|piece|description|title)s?$/],
  ['category', 'Category', /categor|^kind$/],
  ['price', 'Selling price', /sell|^price|retail|^amount|price \(/],
  ['cost', 'Buying price', /buy|cost|wholesale/],
  ['count', 'How many', /how many|count|qty|quantity|stock|pieces|^no\.?$|number/],
  ['size', 'Size', /size/],
  ['colour', 'Colour', /colou?r/],
  ['kind', 'Type', /type|style/],
  ['gender', 'Gender', /gender|sex/],
  ['metal', 'Metal', /metal|material/],
]

/** Which column holds what: { name: 0, price: 3, ... }. Each column is used once. */
export function guessColumns(headings) {
  const columns = {}
  const used = new Set()
  // Buying price first: "Cost price" must not be taken for the selling price.
  const order = ['cost', ...FIELDS.map(([key]) => key).filter((key) => key !== 'cost')]
  for (const key of order) {
    const test = FIELDS.find(([name]) => name === key)[2]
    const at = headings.findIndex((text, i) => !used.has(i) && test.test(text.trim().toLowerCase()))
    if (at >= 0) {
      columns[key] = at
      used.add(at)
    }
  }
  return columns
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
const stem = (text) => text.trim().toLowerCase().replace(/(es|s)$/, '')
const GENDERS = { women: /^(w|women|woman|womens|women's|ladies|lady|female|f)$/, men: /^(m|men|man|mens|men's|gents|male)$/, unisex: /^(unisex|u|both|all)$/ }

export const isWatch = (category) => category?.code_prefix === 'WT' || /watch/i.test(category?.name ?? '')

function readPrice(text) {
  return readMoney(text.replace(/^(ksh|kes|sh)s?\.?/i, '').replace(/\/[-=]?$/, ''))
}

/**
 * { pieces, wrong, already, other, sizes, stock }. `wrong` lists rows that can
 * not be added and why. `already` counts pieces the app has, so loading the
 * same file twice adds nothing twice.
 */
export function readPieces({ rows, columns, categories, items, lowLevel }) {
  const fallback = categories.find((c) => same(c.name, 'Other')) ?? categories[0]
  const here = new Set([...items].map((item) => `${item.category_id} ${item.name.toLowerCase()}`))
  const found = new Map()
  const wrong = []
  const already = new Set()
  let other = 0

  rows.forEach((row, i) => {
    const cell = (key) => (columns[key] === undefined ? '' : (row[columns[key]] ?? '').trim())
    const bad = (why) => wrong.push({ row: i + 2, name: cell('name'), why })
    const name = cell('name').slice(0, 120)
    if (!name) return bad('It has no name')
    const typed = cell('category')
    const category = categories.find((c) => stem(c.name) === stem(typed) || same(c.code_prefix, typed))
    const price = readPrice(cell('price'))
    const cost = readPrice(cell('cost'))
    if (price === undefined) return bad(`The selling price “${cell('price')}” is not a number`)
    if (cost === undefined) return bad(`The buying price “${cell('cost')}” is not a number`)
    if (!/^\d{0,5}$/.test(cell('count'))) return bad(`“${cell('count')}” is not a number of pieces`)

    const into = category ?? fallback
    const key = `${into.id} ${name.toLowerCase()}`
    if (here.has(key)) return already.add(key)
    if (!category) other += 1
    if (!found.has(key)) {
      const gender = Object.keys(GENDERS).find((g) => GENDERS[g].test(cell('gender').toLowerCase())) ?? null
      found.set(key, {
        category_id: into.id, name, price_mode: 'piece', price_cents: price,
        metal: cell('metal').slice(0, 40) || null, weight_g: null, purity: null,
        kind: isWatch(into) ? cell('kind').slice(0, 40) || null : null,
        gender: isWatch(into) ? gender : null,
        variants: [],
      })
    }
    const piece = found.get(key)
    const variant = {
      id: newId(),
      size: cell('size').slice(0, 40) || null,
      colour: cell('colour').slice(0, 40) || null,
      low_level: lowLevel,
      price_cents: price === piece.price_cents ? null : price,
      weight_g_override: null,
      opening_count: Number(cell('count')) || 0,
      unit_cost_cents: cost,
    }
    if (!variant.size && !variant.colour) variant.size = 'One size'
    if (piece.variants.some((v) => same(labelOf(v), labelOf(variant)))) return bad(`${name}, ${labelOf(variant)} is in the file twice`)
    if (piece.variants.length >= 50) return bad('One piece can have at most 50 sizes and colours')
    piece.variants.push(variant)
  })

  const pieces = [...found.values()]
  const variants = pieces.flatMap((piece) => piece.variants)
  return {
    pieces, wrong, already: already.size, other, fallback: fallback?.name,
    sizes: variants.length,
    stock: variants.reduce((sum, v) => sum + v.opening_count, 0),
  }
}
