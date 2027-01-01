import { Minus, Plus } from 'lucide-react'
import { Field } from './fields.jsx'

export function Stepper({ label, value, onChange, min = 1 }) {
  const number = Number(value) || 0
  return (
    <Field label={label}>
      {(id) => (
        <div className="stepper">
          <button type="button" aria-label="One less" disabled={number <= min} onClick={() => onChange(String(number - 1))}>
            <Minus size={20} aria-hidden />
          </button>
          <input
            id={id}
            inputMode="numeric"
            maxLength={5}
            autoComplete="off"
            value={value}
            onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
          />
          <button type="button" aria-label="One more" onClick={() => onChange(String(number + 1))}>
            <Plus size={20} aria-hidden />
          </button>
        </div>
      )}
    </Field>
  )
}
