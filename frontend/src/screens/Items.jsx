import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, CloudUpload, LayoutGrid, List } from 'lucide-react'
import { useWide } from '../hooks/useWide.js'
import { look } from '../lib/look.js'
import { settings } from '../lib/local.js'
import { money } from '../lib/money.js'
import { countAt } from '../lib/places.js'
import { go } from '../lib/router.js'
import { badge, compareCodes, search } from '../lib/stock.js'
import { useSyncLine } from '../hooks/useSyncLine.js'
import { GENDERS } from './itemFields.jsx'
import { useShop } from '../shop.js'
import { SearchBox } from '../components/ItemPicker.jsx'
import { Thumb } from '../components/Photos.jsx'
import { Badge } from '../components/Badge.jsx'
import { Empty } from '../components/Empty.jsx'
import { Notice } from '../components/Notice.jsx'
import { Swatch } from '../components/Swatch.jsx'
import { Tag } from '../components/Tag.jsx'

const STATUS = [['sold_out', 'Sold out'], ['low', 'Low'], ['check', 'Check'], ['reserved', 'Reserved'], ['no_photo', 'No photo']]
const PAGE = 30 // pictures are only fetched for what is on the screen

const has = (status) => {
  if (status === 'reserved') return (item) => item.reserved > 0
  if (status === 'no_photo') return (item) => !item.photos.length
  return (item) => item.variants.some((v) => v.status === status)
}

export default function Items() {
  const shop = useShop()
  const { name } = look.use()
  const { items, categories, places, isOwner, loading } = shop
  const line = useSyncLine(shop)
  const [text, setText] = useState('')
  const [category, setCategory] = useState(null)
  const [status, setStatus] = useState(null)
  const [pickedPlace, setPlace] = useState(null)
  const placeId = places.some((place) => place.id === pickedPlace) ? pickedPlace : null
  const typed = useDeferredValue(text)
  const wide = useWide()
  const asList = settings.use().view === 'list' && wide

  const all = useMemo(
    () =>
      [...items.values()].sort((a, b) => {
        if (!a.code || !b.code) return a.code ? 1 : b.code ? -1 : 0 // new ones first
        return compareCodes(a.code, b.code)
      }),
    [items],
  )
  const active = useMemo(() => all.filter((item) => item.status === 'active'), [all])
  const low = useMemo(() => active.filter(has('low')).length, [active])
  const archived = all.length - active.length

  const shown = useMemo(() => {
    let list = status === 'archived' ? all.filter((item) => item.status === 'archived') : active
    if (category) list = list.filter((item) => item.category_id === category)
    if (status && status !== 'archived') list = list.filter(has(status))
    if (placeId) list = list.filter((item) => item.variants.some((v) => countAt(v, placeId) !== 0))
    return search(list, typed)
  }, [all, active, category, status, placeId, typed])

  const pick = (value, current, set) => set(value === current ? null : value)

  return (
    <section className="items">
      <header className="items-head">
        <h1>{name}</h1>
        <div className="sync-line">
          <button onClick={() => shop.sync.run()} aria-label={`${line.text}. Sync now`}>
            {line.text}
          </button>
          {low > 0 && (
            <button aria-pressed={status === 'low'} onClick={() => pick('low', status, setStatus)}>
              {low} low
            </button>
          )}
        </div>
        <div className="search-row">
          <SearchBox value={text} onChange={setText} />
          {shop.photoSearch && (
            <button className="icon-button search-photo" aria-label="Find by photo" title="Find by photo" onClick={() => go('/find')}>
              <Camera size={22} aria-hidden />
            </button>
          )}
        </div>
        {wide && (
          <div className="view-switch" role="group" aria-label="Show as">
            <button aria-pressed={asList} aria-label="List" title="List" onClick={() => settings.set({ view: 'list' })}><List size={20} aria-hidden /></button>
            <button aria-pressed={!asList} aria-label="Photos" title="Photos" onClick={() => settings.set({ view: 'photos' })}><LayoutGrid size={18} aria-hidden /></button>
          </div>
        )}
        <div className="chips chips-scroll" role="group" aria-label="Category">
          <button className="chip" aria-pressed={!category} onClick={() => setCategory(null)}>All</button>
          {categories.map(({ id, name }) => (
            <button key={id} className="chip" aria-pressed={category === id} onClick={() => pick(id, category, setCategory)}>
              {name}
            </button>
          ))}
        </div>
        {places.length > 1 && (
          <div className="chips chips-scroll" role="group" aria-label="Place">
            <button className="chip" aria-pressed={!placeId} onClick={() => setPlace(null)}>All places</button>
            {places.map(({ id, name }) => (
              <button key={id} className="chip" aria-pressed={placeId === id} onClick={() => pick(id, placeId, setPlace)}>{name}</button>
            ))}
          </div>
        )}
        <div className="chips chips-scroll chips-status" role="group" aria-label="Status">
          {[...STATUS, ...(isOwner && archived ? [['archived', 'Archived']] : [])].map(([id, name]) => (
            <button key={id} className="chip" aria-pressed={status === id} onClick={() => pick(id, status, setStatus)}>
              {name}
            </button>
          ))}
        </div>
      </header>

      {line.clockOff && <Notice>This device’s clock is wrong. Set the right time, or sales will show at the wrong hour.</Notice>}
      {line.trouble && <Notice>Your changes are safe, but not sent yet. {line.trouble}.</Notice>}

      {loading ? (
        line.offline ? (
          <Empty title="No connection yet">
            <p>This device needs the internet once, to get your stock. After that it works offline.</p>
          </Empty>
        ) : (
          <div className="grid" aria-label="Getting your stock">
            {Array.from({ length: 12 }, (_, i) => <span className="skeleton" key={i} />)}
          </div>
        )
      ) : shown.length ? (
        <Grid items={shown} asList={asList} categories={categories} placeId={placeId} key={`${category} ${status} ${placeId}`} />
      ) : all.length ? (
        <Empty title="Nothing here">
          <p>No item matches what you picked.</p>
        </Empty>
      ) : (
        <Empty title="Add your first piece">
          <p>Take its photo, then type the price and how many you have.</p>
          <button className="button" onClick={() => go('/add')}>Add an item</button>
        </Empty>
      )}
    </section>
  )
}

function Grid({ items, asList, categories, placeId }) {
  const [limit, setLimit] = useState(PAGE)
  const end = useRef(null)
  const more = items.length > limit
  useEffect(() => {
    if (!more) return
    const watcher = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setLimit((n) => n + PAGE),
      { rootMargin: '400px' },
    )
    watcher.observe(end.current)
    return () => watcher.disconnect()
  }, [more, limit])
  return (
    <>
      {asList ? (
        <ItemTable items={items.slice(0, limit)} categories={categories} placeId={placeId} />
      ) : (
        <ul className="grid">
          {items.slice(0, limit).map((item) => <Cell key={item.id} item={item} placeId={placeId} />)}
        </ul>
      )}
      {more && <div ref={end} className="grid-end" />}
    </>
  )
}

function ItemTable({ items, categories, placeId }) {
  const names = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories])
  return (
    <table className="item-table">
      <thead>
        <tr><th scope="col">Item</th><th scope="col">Category</th><th scope="col">Sizes and colours</th><th scope="col" className="number">Price</th><th scope="col">In stock</th></tr>
      </thead>
      <tbody>
        {items.map((item) => <Row key={item.id} item={item} category={names.get(item.category_id)} placeId={placeId} />)}
      </tbody>
    </table>
  )
}

function priceOf(item) {
  const prices = item.variants.map((v) => v.price).filter((price) => price != null)
  if (!prices.length) return 'No price'
  const [low, high] = [Math.min(...prices), Math.max(...prices)]
  return low === high ? money(low) : `${money(low)} to ${money(high)}`
}

const KINDS_SHOWN = 4

const Row = memo(function Row({ item, category, placeId }) {
  const { kind, text } = badge(item, placeId)
  const kinds = item.variants.filter((v) => v.size || v.colour)
  return (
    <tr onClick={() => go(`/items/${item.id}`)}>
      <td>
        <div className="item-table-name">
          <Thumb photo={item.photos[0]} code={null} />
          <div>
            <button onClick={(event) => { event.stopPropagation(); go(`/items/${item.id}`) }}>{item.name}</button>
            <small>{item.code ?? 'New'}{item.waiting && ', not sent yet'}</small>
          </div>
        </div>
      </td>
      <td>{category}{(item.kind || item.gender) && <small className="block">{[item.kind, GENDERS[item.gender]].filter(Boolean).join(', ')}</small>}</td>
      <td>
        <span className="kinds">
          {kinds.slice(0, KINDS_SHOWN).map((v) => <span key={v.id}><Swatch colour={v.colour} />{v.label}</span>)}
          {kinds.length > KINDS_SHOWN && <span>and {kinds.length - KINDS_SHOWN} more</span>}
        </span>
      </td>
      <td className="number">{priceOf(item)}</td>
      <td><Badge kind={kind}>{text}</Badge>{item.reserved > 0 && <small className="block">{item.reserved} reserved</small>}</td>
    </tr>
  )
})

const Cell = memo(function Cell({ item, placeId }) {
  const { kind, text } = badge(item, placeId)
  return (
    <li>
      <button className="cell" onClick={() => go(`/items/${item.id}`)}>
        <span className="cell-photo">
          <Thumb photo={item.photos[0]} code={item.code} />
          {item.waiting && <CloudUpload className="cloud" size={18} aria-label="Not sent yet" />}
        </span>
        <Tag code={item.code} />
        <span className="hidden">{item.name}</span>
        <Badge kind={kind}>{text}</Badge>
        {item.reserved > 0 && <small>{item.reserved} reserved</small>}
      </button>
    </li>
  )
})
