import { useState } from 'react'
import { newId } from '../../lib/actions.js'
import { useOnline } from '../../hooks/useOnline.js'
import { useShop } from '../../shop.js'
import { say } from '../../components/Toast.jsx'
import { TextField } from '../../components/fields.jsx'

export default function Channels({ channels }) {
  const { api } = useShop()
  const online = useOnline()
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null)
  const add = async (event) => {
    event.preventDefault()
    if (!name.trim()) return say('Type a name')
    if (await online(() => api.lists.addChannel({ id: newId(), name }), 'Channel added')) setName('')
  }
  const rename = async (event) => {
    event.preventDefault()
    if (!editing.name.trim()) return say('Type a name')
    if (await online(() => api.lists.editChannel(editing.id, { name: editing.name }), 'Channel renamed')) setEditing(null)
  }
  return (
    <section>
      <h2>Sales channels</h2>
      <p className="hint">A hidden channel stays on old sales.</p>
      <ul className="plain">
        {channels.map((c) => (
          <li key={c.id} className={c.active ? '' : 'faded'}>
            {editing?.id === c.id ? (
              <form className="add-row" onSubmit={rename}>
                <TextField label="Name" value={editing.name} onChange={(text) => setEditing({ ...editing, name: text })} maxLength={120} autoFocus />
                <button className="button button-quiet">Save</button>
              </form>
            ) : (
              <>
                <button className="text-button" onClick={() => setEditing({ id: c.id, name: c.name })} aria-label={`Rename ${c.name}`}>{c.name}</button>
                <button className="text-button" onClick={() => online(() => api.lists.editChannel(c.id, { active: !c.active }), c.active ? `${c.name} hidden` : `${c.name} is back`)}>
                  {c.active ? 'Hide' : 'Show'}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="add-row" onSubmit={add}>
        <TextField label="New channel" value={name} onChange={setName} maxLength={120} />
        <button className="button button-quiet">Add</button>
      </form>
    </section>
  )
}
