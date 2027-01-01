import { useState } from 'react'
import { newId } from '../../lib/actions.js'
import { useOnline } from '../../hooks/useOnline.js'
import { useShop } from '../../shop.js'
import { say } from '../../components/Toast.jsx'
import { TextField } from '../../components/fields.jsx'

export default function Categories({ categories }) {
  const { api } = useShop()
  const online = useOnline()
  const [name, setName] = useState('')
  const [prefix, setPrefix] = useState('')
  const add = async (event) => {
    event.preventDefault()
    if (!name.trim() || prefix.length < 2) return say('Type a name and 2 to 4 letters')
    if (await online(() => api.lists.addCategory({ id: newId(), name, code_prefix: prefix }), 'Category added')) {
      setName('')
      setPrefix('')
    }
  }
  return (
    <section>
      <h2>Categories</h2>
      <ul className="plain">{categories.map((c) => <li key={c.id}><span>{c.name}</span><strong>{c.code_prefix}</strong></li>)}</ul>
      <form className="add-row" onSubmit={add}>
        <TextField label="New category" value={name} onChange={setName} maxLength={120} />
        <TextField label="Code letters" placeholder="BC" value={prefix} onChange={(t) => setPrefix(t.replace(/[^a-z]/gi, '').toUpperCase())} maxLength={4} />
        <button className="button button-quiet">Add</button>
      </form>
    </section>
  )
}
