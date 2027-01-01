import { useState } from 'react'
import { newId } from '../../lib/actions.js'
import { settings } from '../../lib/local.js'
import { useOnline } from '../../hooks/useOnline.js'
import { useShop } from '../../shop.js'
import { Choice } from '../../components/Choice.jsx'
import { Page } from '../../components/Page.jsx'
import { PlaceChoice } from '../../components/PlaceChoice.jsx'
import { TextField } from '../../components/fields.jsx'
import { say } from '../../components/Toast.jsx'

const KINDS = { shop: 'Shop', storage: 'Storage' }

export default function Places() {
  const { isOwner, places, here } = useShop()
  return (
    <Page title="Places" backTo="/more">
      {places.length > 1 ? (
        <>
          <PlaceChoice label="This device works in" value={here.id} onChange={(placeId) => settings.set({ placeId })} />
          <p className="hint">Sales, restocks and new pieces from this device are counted there. You can pick another place each time.</p>
        </>
      ) : (
        <p>Everything is in one place now. Add another shop or a storage room, and each piece shows how many are in each one.</p>
      )}
      {isOwner && <Manage />}
    </Page>
  )
}

function Manage() {
  const { api, allPlaces } = useShop()
  const online = useOnline()
  const [name, setName] = useState('')
  const [kind, setKind] = useState('shop')
  const [editing, setEditing] = useState(null)

  const add = async (event) => {
    event.preventDefault()
    if (!name.trim()) return say('Type a name')
    if (await online(() => api.lists.addPlace({ id: newId(), name, kind }), 'Place added')) setName('')
  }
  const rename = async (event) => {
    event.preventDefault()
    if (!editing.name.trim()) return say('Type a name')
    if (await online(() => api.lists.editPlace(editing.id, { name: editing.name }), 'Place renamed')) setEditing(null)
  }
  const hide = (place) =>
    online(() => api.lists.editPlace(place.id, { active: !place.active }), place.active ? `${place.name} hidden` : `${place.name} is back`)

  return (
    <section>
      <h2>Your places</h2>
      <ul className="plain">
        {allPlaces.map((place) => (
          <li key={place.id} className={place.active ? '' : 'faded'}>
            {editing?.id === place.id ? (
              <form className="add-row" onSubmit={rename}>
                <TextField label="Name" value={editing.name} onChange={(text) => setEditing({ ...editing, name: text })} maxLength={120} autoFocus />
                <button className="button button-quiet">Save</button>
              </form>
            ) : (
              <>
                <button className="text-button" onClick={() => setEditing({ id: place.id, name: place.name })} aria-label={`Rename ${place.name}`}>
                  {place.name}
                  {place.kind === 'storage' && <small className="block">{KINDS.storage}</small>}
                </button>
                {place.is_main
                  ? <span className="hint">Main place</span>
                  : <button className="text-button" onClick={() => hide(place)}>{place.active ? 'Hide' : 'Show'}</button>}
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="place-form" onSubmit={add}>
        <TextField label="New place" placeholder="Shop B" value={name} onChange={setName} maxLength={120} />
        <Choice label="What it is" options={Object.entries(KINDS)} value={kind} onChange={setKind} />
        <button className="button button-quiet">Add place</button>
      </form>
    </section>
  )
}
