import { Swatch } from './Swatch.jsx'

/** Which colour a photo shows. The phone's own list opens, so it takes two taps. */
export function PhotoColour({ colours, value, number, disabled, onPick }) {
  return (
    <label className="photo-colour">
      <Swatch colour={value} />
      <select aria-label={`Colour in photo ${number}`} value={value ?? ''} disabled={disabled} onChange={(event) => onPick(event.target.value || null)}>
        <option value="">Any colour</option>
        {colours.map((colour) => <option key={colour}>{colour}</option>)}
      </select>
    </label>
  )
}
