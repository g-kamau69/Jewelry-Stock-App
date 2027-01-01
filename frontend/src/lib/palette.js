// One colour of the shop -> every shade the screens need. Words stay readable
// whatever colour she picks: a light one is made darker until they are.
import { PLAIN } from '../brand/index.js'

const WHITE = '#ffffff'
const BLACK = '#000000'
const NIGHT = '#131015' // the ground in dark mode
const STEP = 0.04

const parts = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

/** `amount` of 0 is all `a`, and 1 is all `b`. */
function mix(a, b, amount) {
  const other = parts(b)
  const mixed = parts(a).map((part, i) => Math.round(part + (other[i] - part) * amount))
  return `#${mixed.map((part) => part.toString(16).padStart(2, '0')).join('')}`
}

function brightness(hex) {
  const [r, g, b] = parts(hex).map((part) => {
    const light = part / 255
    return light <= 0.04045 ? light / 12.92 : ((light + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** How well one colour can be read on the other. 4.5 is enough for small words. */
export function contrast(a, b) {
  const [dark, light] = [brightness(a), brightness(b)].sort((x, y) => x - y)
  return (light + 0.05) / (dark + 0.05)
}

function until(colour, towards, ground, enough) {
  let shade = colour
  for (let amount = STEP; contrast(shade, ground) < enough && amount <= 1; amount += STEP) {
    shade = mix(colour, towards, amount)
  }
  return shade
}

// Picked by hand for the first shop, before there were others.
const BY_HAND = {
  '#47593a': { deep: '#47593a', mist: '#f1f4ec', line: '#d9dfd1', soft: '#5d6457', light: '#c5ddbb', 'on-light': '#1c2716' },
}

export function palette(colour) {
  const picked = colour ?? PLAIN.colour
  if (BY_HAND[picked]) return BY_HAND[picked]
  const deep = until(picked, BLACK, WHITE, 5.5)
  return {
    deep,
    mist: mix(WHITE, deep, 0.07),
    line: mix(WHITE, deep, 0.2),
    soft: mix('#63606a', deep, 0.3),
    light: until(picked, WHITE, NIGHT, 12),
    'on-light': mix(deep, BLACK, 0.55),
  }
}

/** Colour the whole app. */
export function paint(colour) {
  const shades = palette(colour)
  for (const [name, shade] of Object.entries(shades)) {
    document.documentElement.style.setProperty(`--shop-${name}`, shade)
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', shades.deep)
}
