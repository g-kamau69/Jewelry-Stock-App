import { useId } from 'react'

export function Field({ label, hint, error, children }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {error ? <p className="error">{error}</p> : hint && <p className="hint">{hint}</p>}
    </div>
  )
}

export function TextField({ label, hint, error, value, onChange, ...input }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(id) => (
        <input
          id={id}
          value={value}
          aria-invalid={Boolean(error)}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
          {...input}
        />
      )}
    </Field>
  )
}

export const MoneyField = (props) => <TextField inputMode="decimal" placeholder="KSh" {...props} />

/** Only digits, as text, so the box can be empty while typing. */
export const NumberField = ({ onChange, ...props }) => (
  <TextField
    inputMode="numeric"
    maxLength={5}
    onChange={(text) => onChange(text.replace(/\D/g, ''))}
    {...props}
  />
)
