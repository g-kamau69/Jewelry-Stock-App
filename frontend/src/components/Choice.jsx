import { useId } from 'react'

/** Pick one from a few. */
export function Choice({ label, options, value, onChange, children }) {
  const id = useId()
  return (
    <div className="field" role="radiogroup" aria-labelledby={id}>
      <span className="label" id={id}>{label}</span>
      <div className="chips">
        {options.map(([key, name]) => (
          <button
            type="button"
            key={key}
            role="radio"
            aria-checked={value === key}
            className="chip"
            onClick={() => onChange(key)}
          >
            {name}
          </button>
        ))}
        {children}
      </div>
    </div>
  )
}
