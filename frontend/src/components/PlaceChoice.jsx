import { useShop } from '../shop.js'
import { Choice } from './Choice.jsx'

/** Which place. Not shown while the shop has only one. `count` says how many are
 *  in each place. */
export function PlaceChoice({ label, value, onChange, count, without }) {
  const { places } = useShop()
  if (places.length < 2) return null
  const options = places
    .filter((place) => place.id !== without)
    .map((place) => [place.id, count ? `${place.name}, ${count(place.id)}` : place.name])
  return <Choice label={label} options={options} value={value} onChange={onChange} />
}
