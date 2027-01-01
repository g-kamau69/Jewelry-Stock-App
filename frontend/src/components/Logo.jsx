import { look } from '../lib/look.js'

/** The shop's logo, or its name when it has none. */
export function Logo({ className = '' }) {
  const { logo, darkLogo, name } = look.use()
  if (!logo) return <strong className={`logo-name ${className}`}>{name}</strong>
  return <img className={`${darkLogo ? 'logo-dark' : ''} ${className}`} src={logo} alt={name} />
}
