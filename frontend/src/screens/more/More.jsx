import { useState, useSyncExternalStore } from 'react'
import { ArrowLeftRight, ChartNoAxesColumn, ChevronRight, ClipboardCheck, Download, FileSpreadsheet, LogOut, MapPin, Palette, Settings as Gear, TriangleAlert, Users } from 'lucide-react'
import { unsent } from '../../lib/db.js'
import { look } from '../../lib/look.js'
import { lastSale, session } from '../../lib/local.js'
import { giveFile } from '../../lib/native.js'
import { go } from '../../lib/router.js'
import { useShop } from '../../shop.js'
import { say } from '../../components/Toast.jsx'
import { Badge } from '../../components/Badge.jsx'
import { Notice } from '../../components/Notice.jsx'
import { Page } from '../../components/Page.jsx'
import Look from './Look.jsx'
import Places from './Places.jsx'
import Problems from './Problems.jsx'
import Settings from './Settings.jsx'
import Staff from './Staff.jsx'

export default function More({ page }) {
  const { isOwner } = useShop()
  if (page === 'problems') return <Problems />
  if (page === 'settings') return <Settings />
  if (page === 'staff' && isOwner) return <Staff />
  if (page === 'look' && isOwner) return <Look />
  if (page === 'places') return <Places />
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
  const { user, isOwner, places, problems, api, db, sync, photoQueue } = useShop()
  const { photos } = useSyncExternalStore(sync.subscribe, sync.get)
  const { name } = look.use()
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState(null)

  const exportFile = async () => {
    setBusy(true)
    try {
      await sync.run() // so the file has everything from this phone
      const file = await api.files.everything()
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
    await api.people.logOut().catch(() => {}) // offline is fine
    // Nothing waiting: leave no stock behind on this phone.
    if (!leaving.total) await db.delete()
    lastSale.set(null)
    session.set(null)
    go('/items', { replace: true })
  }

  const waitingPhotos = photoQueue.length
  return (
    <Page title={name}>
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
        {places.length > 1 && <Row icon={ArrowLeftRight} onClick={() => go('/move')}>Move stock</Row>}
        {isOwner && <Row icon={ChartNoAxesColumn} onClick={() => go('/sales')}>Sales</Row>}
        {isOwner && <Row icon={FileSpreadsheet} onClick={() => go('/import')}>Load from a spreadsheet</Row>}
        {isOwner && <Row icon={Download} onClick={exportFile} disabled={busy} end={<span />}>{busy ? 'Making the Excel file' : 'Export to Excel'}</Row>}
        {(isOwner || places.length > 1) && <Row icon={MapPin} onClick={() => go('/more/places')}>Places</Row>}
        {isOwner && <Row icon={Users} onClick={() => go('/more/staff')}>Staff</Row>}
        {isOwner && <Row icon={Palette} onClick={() => go('/more/look')}>Shop look</Row>}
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
