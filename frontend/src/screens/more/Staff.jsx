import { useEffect, useState } from 'react'
import { newId } from '../../lib/actions.js'
import { useOnline } from '../../hooks/useOnline.js'
import { useShop } from '../../shop.js'
import { say } from '../../components/Toast.jsx'
import { NumberField, TextField } from '../../components/fields.jsx'
import { Notice } from '../../components/Notice.jsx'
import { Page } from '../../components/Page.jsx'
import { SureButton } from '../../components/SureButton.jsx'

const NEW = { name: '', phone: '', pin: '' }

export default function Staff() {
  const { api } = useShop()
  const online = useOnline()
  const [people, setPeople] = useState(null)
  const [error, setError] = useState(null)
  const [form, setForm] = useState(NEW)
  const [pinFor, setPinFor] = useState(null)
  const set = (field) => (text) => setForm((old) => ({ ...old, [field]: text }))

  const load = () => api.people.staff().then(setPeople, setError)
  useEffect(() => {
    api.people.staff().then(setPeople, setError)
  }, [api])

  const add = async (event) => {
    event.preventDefault()
    if (!form.name.trim() || !form.phone.trim() || !/^\d{4,8}$/.test(form.pin)) return say('Type a name, a phone number and a PIN of 4 to 8 digits')
    if (await online(() => api.people.addStaff({ id: newId(), ...form }), `${form.name} can log in now`)) {
      setForm(NEW)
      load()
    }
  }
  const edit = async (person, body, done) => {
    if (await online(() => api.people.editStaff(person.id, body), done)) {
      setPinFor(null)
      load()
    }
  }

  return (
    <Page title="Staff" backTo="/more">
      <p>Staff can sell, restock and add items. They cannot fix counts, change prices or see buying prices.</p>
      {error && <Notice>{error.status === 0 ? 'The staff list needs a connection.' : error.message}</Notice>}
      <ul className="lines">
        {people?.map((person) => (
          <li key={person.id} className={person.active ? '' : 'faded'}>
            <div>
              <strong>{person.name}</strong>
              <small>{person.phone}, {!person.active ? 'removed' : person.role}</small>
              {person.role === 'staff' && (
                <div className="line-actions">
                  {person.active ? (
                    <>
                      <button className="button button-quiet" onClick={() => setPinFor({ id: person.id, pin: '' })}>New PIN</button>
                      <SureButton sure="Yes, remove" onSure={() => edit(person, { active: false }, `${person.name} is logged out and removed`)}>Remove</SureButton>
                    </>
                  ) : (
                    <button className="button button-quiet" onClick={() => edit(person, { active: true }, `${person.name} is back`)}>Bring back</button>
                  )}
                </div>
              )}
              {pinFor?.id === person.id && (
                <form
                  className="add-row"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (!/^\d{4,8}$/.test(pinFor.pin)) return say('A PIN is 4 to 8 digits')
                    edit(person, { pin: pinFor.pin }, 'New PIN saved')
                  }}
                >
                  <NumberField label="New PIN" maxLength={8} value={pinFor.pin} onChange={(pin) => setPinFor({ ...pinFor, pin })} autoFocus />
                  <button className="button button-quiet">Save</button>
                </form>
              )}
            </div>
          </li>
        ))}
      </ul>
      <form className="size-box" onSubmit={add}>
        <h2>Add a person</h2>
        <TextField label="Name" value={form.name} onChange={set('name')} maxLength={120} />
        <TextField label="Phone number" type="tel" value={form.phone} onChange={set('phone')} maxLength={40} />
        <NumberField label="PIN" hint="4 to 8 digits. Tell it to them yourself." maxLength={8} value={form.pin} onChange={set('pin')} />
        <button className="button button-wide">Add</button>
      </form>
    </Page>
  )
}
