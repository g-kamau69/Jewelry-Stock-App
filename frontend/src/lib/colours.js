// The colours a piece can come in. Each size in each colour is counted apart.
import { newId } from './actions.js'

/** The usual ones, as quick picks, and what each looks like. */
export const COLOURS = {
  Gold: '#d4a93c', Silver: '#c3c7cc', 'Rose gold': '#dda18d', Black: '#1d1b1f', White: '#ffffff',
  Blue: '#2f5fa8', Green: '#3f7a4d', Red: '#b3263a', Pink: '#e79ab5', Brown: '#7a4f34',
}
const MORE = { purple: '#7b56a5', yellow: '#edc93f', orange: '#de7b2d', grey: '#8b8d92', gray: '#8b8d92', beige: '#dcc9a8', cream: '#f2e8cf', maroon: '#6d1f2f', turquoise: '#3fb3b0', navy: '#1f2f56' }
const LOOKS = { ...Object.fromEntries(Object.entries(COLOURS).map(([k, v]) => [k.toLowerCase(), v])), ...MORE }

/** What a typed colour looks like, or null: "Dark blue" is close to blue. */
export function lookOf(colour) {
  const text = (colour ?? '').trim().toLowerCase()
  return LOOKS[text] ?? LOOKS[text.split(/\s+/).at(-1)] ?? null
}

/** "S Gold". "One size" says nothing next to a colour, so it is left out. */
export function labelOf({ size, colour, metal }) {
  const plain = size?.toLowerCase() === 'one size' && colour
  return [plain ? null : size, colour, metal].filter(Boolean).join(' ') || 'Standard'
}

// ---- Photos of one colour ----

const sameColour = (a, b) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase()

/** The list's own spelling of a colour, or null when it is not there. */
export const colourIn = (colours, colour) =>
  (colour && colours.find((known) => sameColour(known, colour))) || null

/** Every colour of a piece once, also when several sizes come in it. */
export function coloursOf(variants) {
  const colours = []
  for (const { colour } of variants) if (colour && !colourIn(colours, colour)) colours.push(colour)
  return colours
}

/** The colours that have photos. The piece's own order, then any old names. */
export function photoColours(item) {
  const used = coloursOf(item.photos)
  const known = coloursOf(item.variants).filter((colour) => colourIn(used, colour))
  return [...known, ...used.filter((colour) => !colourIn(known, colour))]
}

export const photosIn = (photos, colour) =>
  colour ? photos.filter((photo) => sameColour(photo.colour, colour)) : photos

// ---- The boxes on "Add an item": one for each size in each colour ----

export const newLine = (size, colour = '') => {
  const id = newId()
  return { id, group: id, size, count: '', price: '', cost: '', colour, low: '', grams: '' }
}
const groupOf = (line) => line.group ?? line.id

export function addSize(lines, colours, size) {
  // One size and S, M, L do not go together.
  const kept = lines.filter((line) => (line.size === 'One size') === (size === 'One size'))
  if (size && kept.some((line) => line.size === size)) return kept
  const first = newLine(size, colours[0])
  return [...kept, first, ...colours.slice(1).map((colour) => ({ ...newLine(size, colour), group: first.id }))]
}

export function addColour(lines, colours, colour) {
  // The first colour names what is already typed. The next ones get new boxes.
  if (!colours.length) return lines.map((line) => ({ ...line, colour }))
  return lines.flatMap((line, i) => {
    const last = !lines.slice(i + 1).some((other) => groupOf(other) === groupOf(line))
    return last ? [line, { ...line, id: newId(), group: groupOf(line), colour, count: '' }] : [line]
  })
}

export function removeColour(lines, colours, colour) {
  if (colours.length > 1) return lines.filter((line) => line.colour !== colour)
  return lines.map((line) => ({ ...line, colour: '' }))
}

/** A typed size name belongs to every colour of that size. */
export const renameSize = (lines, line, size) =>
  lines.map((other) => (groupOf(other) === groupOf(line) ? { ...other, size } : other))

export const isFirstOfSize = (lines, line) => lines.find((other) => groupOf(other) === groupOf(line)) === line
