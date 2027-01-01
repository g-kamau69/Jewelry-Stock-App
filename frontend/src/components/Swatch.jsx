import { lookOf } from '../lib/colours.js'

/** A dot in the colour of the piece, when we know that colour. */
export function Swatch({ colour }) {
  const look = lookOf(colour)
  return look && <span className="swatch" style={{ background: look }} aria-hidden />
}
