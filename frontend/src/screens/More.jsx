import { useEffect, useState, useSyncExternalStore } from 'react'
import { ChartNoAxesColumn, ChevronRight, ClipboardCheck, Download, FileSpreadsheet, LogOut, Settings as Gear, TriangleAlert, Users } from 'lucide-react'
import { dropProblem, retryProblems, unsent } from '../lib/db.js'
import { knowsWifi, lastSale, session, settings } from '../lib/local.js'
import { giveFile } from '../lib/native.js'
import { newId } from '../lib/actions.js'
import { go } from '../lib/router.js'
import { useShop } from '../shop.js'
import { say } from '../components/Toast.jsx'
import { Badge, NumberField, Notice, Page, SureButton, TextField } from '../components/ui.jsx'

export default function More({ page }) {
  const { isOwner } = useShop()
  if (page === 'problems') return <Problems />
  if (page === 'settings') return <Settings />
  if (page === 'staff' && isOwner) return <Staff />
  return <Menu />
}

function Row({ icon: Icon, onClick, children, end, disabled }) {
  return (
    <li>
      <button className="row" onClick={onClick} disabled={disabled}>
        <Icon size={22} strokeWidth={1.75} aria-hidden />
        <span>{children}</span>
        {end ?? <ChevronRight size={20} aria-hidden />}
      </button>
    </li>
  )
}

function Menu() {
  const { shop, user, isOwner, problems, call, db, sync, photoQueue } = useShop()
  const { photos } = useSyncExternalStore(sync.subscribe, sync.get)
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState(null)

  const exportFile = async () => {
    setBusy(true)
    try {
      await sync.run() // so the file has everything from this phone
      const file = await call('GET', '/export.xlsx', undefined, { blob: true })
      const saved = await giveFile(file, `stock-${new Date().toLocaleDateString('en-CA')}.xlsx`)
      if (saved) say(saved)
    } catch (error) {
      say(error.status === 0 ? 'The Excel file needs a connection' : error.message)
    }
    setBusy(false)
  }

  const askToLeave = async () => {
    await sync.run()
    setLeaving(await unsent(db))
  }
  const leave = async () => {
    sync.stop()
    await call('POST', '/auth/logout').catch(() => {}) // offline is fine
    // Nothing waiting: leave no stock behind on this phone.
    if (!leaving.total) await db.delete()
    lastSale.set(null)
    session.set(null)
    go('/items', { replace: true })
  }

  const waitingPhotos = photoQueue.length
  return (
    <Page title={shop.name}>
      <p className="hint">{user.name}, {isOwner ? 'owner' : 'staff'}</p>
      {waitingPhotos > 0 && (
        <Notice>
          {waitingPhotos === 1 ? '1 photo is' : `${waitingPhotos} photos are`} waiting on this device.{' '}
          {photos === 'not_set_up' && 'Photo storage is not set up yet, so other phones cannot see them.'}
          {photos === 'wifi' && 'They go up when you are on Wi-Fi.'}
        </Notice>
      )}
      <ul className="rows">
        {problems.length > 0 && (
          <Row icon={TriangleAlert} onClick={() => go('/more/problems')} end={<Badge kind="low">{problems.length}</Badge>}>Needs a look</Row>
        )}
        {isOwner && <Row icon={ClipboardCheck} onClick={() => go('/count')}>Quick count</Row>}
        {isOwner && <Row icon={ChartNoAxesColumn} onClick={() => go('/sales')}>Sales</Row>}
        {isOwner && <Row icon={FileSpreadsheet} onClick={() => go('/import')}>Load from a spreadsheet</Row>}
        {isOwner && <Row icon={Download} onClick={exportFile} disabled={busy} end={<span />}>{busy ? 'Making the Excel file' : 'Export to Excel'}</Row>}
        {isOwner && <Row icon={Users} onClick={() => go('/more/staff')}>Staff</Row>}
        <Row icon={Gear} onClick={() => go('/more/settings')}>Settings</Row>
        <Row icon={LogOut} onClick={askToLeave} end={<span />}>Log out</Row>
      </ul>
      {leaving && (
        <div className="size-box" role="alert">
          <p>
            {leaving.total
              ? `${leaving.total} ${leaving.total === 1 ? 'thing has' : 'things have'} not been sent. They stay on this device, and go when someone from this shop logs in here again.`
              : 'Everything is sent. The stock will be cleared from this device.'}
          </p>
          <div className="pair">
            <button className="button" onClick={leave}>Log out</button>
            <button className="button button-quiet" onClick={() => setLeaving(null)}>Stay</button>
          </div>
        </div>
      )}
    </Page>
  )
}

function Problems() {
  const { db, problems, sync } = useShop()
  const again = async () => {
    await retryProblems(db)
    const ok = await sync.run()
    if (!ok) return say('No connection. They will be sent later.')
    const left = await db.problems.count()
    say(left ? 'Some still could not be saved' : 'All saved now')
  }
  return (
    <Page title="Needs a look" backTo="/more">
      {problems.length ? (
        <>
          <p>The server did not accept these, so they are not in your counts.</p>
          <ul className="lines">
            {[...problems].sort((a, b) => a.seq - b.seq).map((op) => (
              <li key={op.op_id}>
                <div>
                  <strong>{op.label}</strong>
                  <small>{new Date(op.happened_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</small>
                  <p>{op.reason}</p>
                  <SureButton sure="Yes, remove it" onSure={() => dropProblem(db, op.op_id)}>Remove</SureButton>
                </div>
              </li>
            ))}
          </ul>
          <button className="button button-wide" onClick={again}>Try all again</button>
        </>
      ) : (
        <p>Everything was accepted.</p>
      )}
    </Page>
  )
}

/** Lists that only change online: saved on the server, then synced back. */
function useOnline() {
  const { call, sync } = useShop()
  return async (method, path, body, done) => {
    try {
      const answer = await call(method, path, body)
      sync.run()
      say(done)
      return answer
    } catch (error) {
      say(error.status === 0 ? 'This needs a connection' : error.message)
      return null
    }
  }
}

function Settings() {
  const { isOwner, categories, channels, sync } = useShop()
  const { wifiOnly, lowLevel } = settings.use()
  const [low, setLow] = useState(String(lowLevel))
  return (
    <Page title="Settings" backTo="/more">
      <label className="switch">
        <span>Send photos on Wi-Fi only</span>
        <input
          type="checkbox"
          role="switch"
          checked={wifiOnly}
          disabled={!knowsWifi()}
          onChange={(event) => {
            settings.set({ wifiOnly: event.target.checked })
            sync.uploadPhotos()
          }}
        />
      </label>
      {!knowsWifi() && <p className="hint">This browser cannot tell Wi-Fi from mobile data. Chrome on Android can.</p>}
      <NumberField
        label="Show Low at"
        hint="For new items added on this device"
        value={low}
        onChange={(value) => {
          setLow(value)
          if (value) settings.set({ lowLevel: Number(value) })
        }}
      />
      {isOwner && <Categories categories={categories} />}
      {isOwner && <Channels channels={channels} />}
    </Page>
  )
}

function Categories({ categories }) {
  const online = useOnline()
  const [name, setName] = useState('')
  const [prefix, setPrefix] = useState('')
  const add = async (event) => {
    event.preventDefault()
    if (!name.trim() || prefix.length < 2) return say('Type a name and 2 to 4 letters')
    if (await online('POST', '/categories', { id: newId(), name, code_prefix: prefix }, 'Category added')) {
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

function Channels({ channels }) {
  const online = useOnline()
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null)
  const add = async (event) => {
    event.preventDefault()
    if (!name.trim()) return say('Type a name')
    if (await online('POST', '/channels', { id: newId(), name }, 'Channel added')) setName('')
  }
  const rename = async (event) => {
    event.preventDefault()
    if (!editing.name.trim()) return say('Type a name')
    if (await online('PATCH', `/channels/${editing.id}`, { name: editing.name }, 'Channel renamed')) setEditing(null)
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
                <button className="text-button" onClick={() => online('PATCH', `/channels/${c.id}`, { active: !c.active }, c.active ? `${c.name} hidden` : `${c.name} is back`)}>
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

const NEW = { name: '', phone: '', pin: '' }

function Staff() {
  const { call } = useShop()
  const online = useOnline()
  const [people, setPeople] = useState(null)
  const [error, setError] = useState(null)
  const [form, setForm] = useState(NEW)
  const [pinFor, setPinFor] = useState(null)
  const set = (field) => (text) => setForm((old) => ({ ...old, [field]: text }))

  const load = () => call('GET', '/staff').then(setPeople, setError)
  useEffect(() => {
    call('GET', '/staff').then(setPeople, setError)
  }, [call])

  const add = async (event) => {
    event.preventDefault()
    if (!form.name.trim() || !form.phone.trim() || !/^\d{4,8}$/.test(form.pin)) return say('Type a name, a phone number and a PIN of 4 to 8 digits')
    if (await online('POST', '/staff', { id: newId(), ...form }, `${form.name} can log in now`)) {
      setForm(NEW)
      load()
    }
  }
  const edit = async (person, body, done) => {
    if (await online('PATCH', `/staff/${person.id}`, body, done)) {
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
