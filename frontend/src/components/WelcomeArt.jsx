import { Pendant } from './Pendant.jsx'

/** The top of the welcome page: the shop's photo, or a drawing. */
export function WelcomeArt({ photo }) {
  return photo ? <img className="welcome-art" src={photo} alt="" /> : <div className="welcome-art welcome-plain"><Pendant /></div>
}
