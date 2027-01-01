import { useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { openDb, welcome } from '../lib/db.js'
import { session } from '../lib/local.js'
import { keepLook, look } from '../lib/look.js'
import { Field, TextField } from '../components/fields.jsx'
import { Logo } from '../components/Logo.jsx'
import { WelcomeArt } from '../components/WelcomeArt.jsx'

export default function Login({ api }) {
  // Someone who has used this phone before goes straight to the form.
  const [started, setStarted] = useState(() => Boolean(session.get().user))
  return started ? <Form api={api} /> : <Welcome onStart={() => setStarted(true)} />
}

function Welcome({ onStart }) {
  const { name, welcome: photo } = look.use()
  return (
    <main className="welcome">
      <WelcomeArt photo={photo} />
      <div className="welcome-words">
        <h1>{name}</h1>
        <p>Know what is left of every piece.</p>
        <button className="button button-light button-wide" onClick={onStart}>Log in</button>
      </div>
    </main>
  )
}

function Form({ api }) {
  const [phone, setPhone] = useState(() => session.get().user?.phone ?? '')
  const [pin, setPin] = useState('')
  const [seePin, setSeePin] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => setSlow(true), 5_000)
    return () => {
      clearTimeout(timer)
      setSlow(false)
    }
  }, [busy])

  const logIn = async (event) => {
    event.preventDefault()
    if (!phone.trim()) return setError('Type your phone number')
    if (!/^\d{4,8}$/.test(pin)) return setError('A PIN is 4 to 8 digits')
    setBusy(true)
    setError(null)
    try {
      const { token, user, shop } = await api.people.logIn(phone, pin)
      const db = openDb(shop.id)
      await welcome(db, user)
      db.close()
      session.set({ token, user, shop })
      keepLook(api, shop)
    } catch (problem) {
      setError(problem.status === 0 ? 'No connection. You need the internet to log in.' : problem.message)
      setBusy(false)
    }
  }

  return (
    <main className="login">
      <header>
        <Logo />
        <h1>Log in to your shop</h1>
      </header>
      <form onSubmit={logIn} noValidate>
        <TextField label="Phone number" type="tel" autoComplete="username" placeholder="0712 345 678" value={phone} onChange={setPhone} />
        <Field label="PIN">
          {(id) => (
            <div className="with-button">
              <input
                id={id}
                type={seePin ? 'text' : 'password'}
                inputMode="numeric"
                autoComplete="current-password"
                placeholder="Your PIN"
                maxLength={8}
                value={pin}
                onChange={(event) => setPin(event.target.value)}
              />
              <button type="button" className="icon-button" aria-label={seePin ? 'Hide PIN' : 'Show PIN'} onClick={() => setSeePin(!seePin)}>
                {seePin ? <Eye size={20} aria-hidden /> : <EyeOff size={20} aria-hidden />}
              </button>
            </div>
          )}
        </Field>
        <button type="button" className="text-button forgot" aria-expanded={forgot} onClick={() => setForgot(!forgot)}>
          Forgot your PIN?
        </button>
        {forgot && <p className="hint">The shop’s owner can give you a new one, under More, then Staff.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {slow && <p className="hint" role="status">The server was resting and is starting up. This can take a minute.</p>}
        <button className="button button-wide" disabled={busy}>
          {busy ? 'Logging in' : 'Log in'}
        </button>
      </form>
    </main>
  )
}
