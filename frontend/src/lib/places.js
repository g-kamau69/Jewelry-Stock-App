// Where stock is kept: one or more shops, and maybe a storage room. With one
// place, nothing about places shows in the app.

export const mainOf = (places) => places.find((place) => place.is_main) ?? null

/** The main one first, then by name. Hidden ones are left out. */
export const inUse = (places) =>
  places.filter((place) => place.active).sort((a, b) => b.is_main - a.is_main || a.name.localeCompare(b.name))

/** The place this device works in, or the main one when that one is gone. */
export const placeHere = (places, id) => inUse(places).find((place) => place.id === id) ?? mainOf(places)

export const countAt = (variant, placeId) =>
  variant.places.find((spot) => spot.place_id === placeId)?.on_hand ?? 0

export const reservedAt = (variant, placeId) =>
  variant.holds.reduce((sum, hold) => sum + (hold.place_id === placeId ? hold.qty : 0), 0)

export const freeAt = (variant, placeId) => countAt(variant, placeId) - reservedAt(variant, placeId)

/** Here when there is some here, else the first place that has it. */
export function placeWith(variant, places, here, count = countAt) {
  if (!here || count(variant, here.id) > 0) return here
  return places.find((place) => count(variant, place.id) > 0) ?? here
}

/** Is this size kept there? One that never had a count belongs to the main place. */
export const keptAt = (variant, place) =>
  variant.places.some((spot) => spot.place_id === place.id) || (!variant.places.length && place.is_main)

/** [["Shop A", 10], ["Storage", 3]], without the places that have none. */
export const spread = (variant, places) =>
  places.map((place) => [place.name, countAt(variant, place.id)]).filter(([, count]) => count !== 0)
