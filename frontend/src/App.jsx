import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Boxes, ChartNoAxesColumn, CirclePlus, Ellipsis, PackagePlus } from 'lucide-react'
import { makeCall } from './api/client.js'
import { createApi } from './api/index.js'
import { keep, restore } from './lib/keepsafe.js'
import { appReady, buzz, isNative, textFile } from './lib/native.js'
import { createActions } from './lib/actions.js'
import { getMeta, openDb } from './lib/db.js'
import { createFinder } from './lib/find.js'
import { useWide } from './hooks/useWide.js'
import { useLeaving } from './lib/leaving.js'
import { keepLook } from './lib/look.js'
import { deviceId, mayUpload, session, settings } from './lib/local.js'
import { inUse, mainOf, placeHere } from './lib/places.js'
import { go, useRoute } from './lib/router.js'
import { serverStock, withOps } from './lib/stock.js'
import { createSync } from './lib/sync.js'
import { Shop } from './shop.js'
import { Logo } from './components/Logo.jsx'
import { Toast, say } from './components/Toast.jsx'
import Login from './screens/Login.jsx'
import Items from './screens/Items.jsx'
import ItemSheet from './screens/ItemSheet.jsx'
import AddItem from './screens/AddItem.jsx'
import Restock from './screens/Restock.jsx'
import MoveStock from './screens/MoveStock.jsx'
import ImportPieces from './screens/ImportPieces.jsx'
import FindByPhoto from './screens/FindByPhoto.jsx'
import QuickCount from './screens/QuickCount.jsx'
import More from './screens/more/More.jsx'
import Sales from './screens/Sales.jsx'

const call = makeCall(() => session.get().token)
const api = createApi(call)

export default function App() {
  const { token, user, shop } = session.use()
  useEffect(appReady, [])
  return (
    <>
      {token ? <OpenShop key={`${shop.id} ${user.id}`} user={user} shop={shop} /> : <Login api={api} />}
      <Toast />
      <NewVersion />
    </>
  )
}

const NONE = []

function useTable(db, name) {
  return useLiveQuery(() => db[name].toArray(), [db, name])
}

function OpenShop({ user, shop }) {
  const [db] = useState(() => openDb(shop.id))
  const [sync, setSync] = useState(null)
  const [finder] = useState(() => createFinder(api))

  useEffect(() => {
    const engine = createSync({
      db,
      call,
      mayUpload,
      onShop: (fresh) => keepLook(api, fresh),
      onLoggedOut: () => {
        session.set({ token: null })
        say('Log in again. Your unsent changes are safe on this device.')
      },
    })
    setSync(engine)
    let unwatch = () => {}
    let gone = false
    const start = async () => {
      if (isNative) {
        const file = textFile(`unsent-${db.name}.json`)
        try {
          await restore(db, file)
          if (!gone) unwatch = keep(db, file)
        } catch {
          // The file can not be read, so leave it as it is.
        }
      }
      if (!gone) engine.run()
    }
    start()
    navigator.storage?.persist?.() // asks the phone not to clear our data
    const wake = () => document.hidden || engine.run()
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      gone = true
      unwatch()
      engine.stop()
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [db])

  const categories = useTable(db, 'categories')
  const channels = useTable(db, 'channels')
  const products = useTable(db, 'products')
  const variants = useTable(db, 'variants')
  const photos = useTable(db, 'photos')
  const photoQueue = useTable(db, 'photoQueue')
  const holds = useTable(db, 'holds')
  const places = useTable(db, 'places')
  const outbox = useTable(db, 'outbox')
  const problems = useTable(db, 'problems')
  const photoSearch = useLiveQuery(() => getMeta(db, 'photo_search'), [db])
  const since = useLiveQuery(async () => (await getMeta(db, 'last_sync')) ?? 0, [db])

  const { placeId } = settings.use()
  const mainId = mainOf(places ?? NONE)?.id ?? null
  const here = placeHere(places ?? NONE, placeId)

  // A sale only changes the outbox, so only the second step runs again.
  const base = useMemo(
    () =>
      products && variants && photos && photoQueue && holds && places
        ? serverStock({ products, variants, photos, photoQueue, holds, mainId })
        : null,
    [products, variants, photos, photoQueue, holds, places, mainId],
  )
  const items = useMemo(
    () => (base && outbox ? withOps(base, outbox, photoQueue, mainId) : null),
    [base, outbox, photoQueue, mainId],
  )

  const actions = useMemo(
    () =>
      createActions({
        db,
        user,
        deviceId: deviceId(),
        hereId: () => here?.id ?? null,
        poke: () => sync?.run(),
        onFail: () => say('Not saved. This device may be full. Free some space and try again.'),
      }),
    [db, user, sync, here?.id],
  )

  const value = {
    db, api, sync, user, actions, finder,
    photoSearch: Boolean(photoSearch),
    isOwner: user.role === 'owner',
    items: items ?? new Map(),
    loading: !items || since === undefined || (since === 0 && !items.size),
    lastSync: since,
    categories: [...(categories ?? NONE)].sort((a, b) => a.name.localeCompare(b.name)),
    channels: [...(channels ?? NONE)].sort(
      (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
    ),
    places: inUse(places ?? NONE), // the main one first
    allPlaces: [...(places ?? NONE)].sort((a, b) => b.is_main - a.is_main || a.name.localeCompare(b.name)),
    here, // the place this device works in
    outbox: outbox ?? NONE,
    waiting: (outbox ?? NONE).filter((op) => op.state === 'waiting').length,
    photoQueue: photoQueue ?? NONE,
    problems: problems ?? NONE,
  }
  if (!sync) return null
  return (
    <Shop.Provider value={value}>
      <Screens problems={value.problems.length} isOwner={value.isOwner} />
    </Shop.Provider>
  )
}

function Screens({ problems, isOwner }) {
  const [tab, ...rest] = useRoute()
  useScrollPlace(tab === 'items' ? 'items' : [tab, ...rest].join('/'))
  return (
    <div className="app">
      <main>
        {/* Items stays in place under its sheet, so the search is not lost. */}
        <div hidden={tab !== 'items'}>
          <Items />
        </div>
        {tab === 'items' && <OpenItem path={rest.join('/')} />}
        {tab === 'add' && <AddItem savedId={rest[1]} />}
        {tab === 'restock' && <Restock key={rest[0] ?? ''} itemId={rest[0]} />}
        {tab === 'move' && <MoveStock key={rest[0] ?? ''} itemId={rest[0]} />}
        {tab === 'find' && <FindByPhoto />}
        {tab === 'count' && <QuickCount />}
        {tab === 'sales' && <Sales />}
        {tab === 'import' && <ImportPieces />}
        {tab === 'more' && <More page={rest[0]} />}
      </main>
      <Tabs tab={tab} problems={problems} isOwner={isOwner} />
    </div>
  )
}

/** The open item. It stays a moment after closing, to slide away. */
function OpenItem({ path }) {
  const [shown, leaving] = useLeaving(path, 280)
  if (!shown) return null
  const [id, ...view] = shown.split('/')
  return <ItemSheet key={id} id={id} view={view} leaving={leaving} />
}

/** A new screen starts at the top. Items comes back where she left it. */
function useScrollPlace(screen) {
  const itemsAt = useRef(0)
  useLayoutEffect(() => {
    window.scrollTo(0, screen === 'items' ? itemsAt.current : 0)
    if (screen !== 'items') return
    const keep = () => {
      itemsAt.current = window.scrollY
    }
    window.addEventListener('scroll', keep, { passive: true })
    return () => window.removeEventListener('scroll', keep)
  }, [screen])
}

const TABS = [
  ['items', 'Items', Boxes],
  ['add', 'Add', CirclePlus],
  ['restock', 'Restock', PackagePlus],
  ['more', 'More', Ellipsis],
]

const SALES = ['sales', 'Sales', ChartNoAxesColumn]

function Tabs({ tab, problems, isOwner }) {
  // A laptop has room for the sales page. On a phone it is under More.
  const withSales = useWide() && isOwner
  const tabs = withSales ? [...TABS.slice(0, 3), SALES, TABS[3]] : TABS
  const under = { find: 'items', count: 'more', move: 'more', import: 'more', sales: withSales ? 'sales' : 'more' }
  const at = tabs.findIndex(([id]) => id === (under[tab] ?? tab))
  return (
    <nav className="tabs">
      <Logo className="tabs-logo" />
      <span className="glider" style={{ '--at': Math.max(0, at) }} aria-hidden />
      {tabs.map(([id, name, Icon]) => (
        <a
          key={id}
          href={`#/${id}`}
          aria-current={tab === id ? 'page' : undefined}
          onClick={(event) => {
            event.preventDefault()
            if (location.hash === `#/${id}`) window.scrollTo({ top: 0, behavior: 'smooth' })
            else {
              buzz('tick')
              go(`/${id}`, { by: 'tab' })
            }
          }}
        >
          <Icon size={22} strokeWidth={1.75} aria-hidden />
          {name}
          {id === 'more' && problems > 0 && <b className="dot" aria-label={`${problems} need a look`} />}
        </a>
      ))}
    </nav>
  )
}

function NewVersion() {
  const { needRefresh, updateServiceWorker } = useRegisterSW()
  if (!needRefresh[0]) return null
  return (
    <div className="new-version">
      <span>There is a newer version of the app.</span>
      <button className="button" onClick={() => updateServiceWorker(true)}>
        Update now
      </button>
    </div>
  )
}
