import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { CloudUpload } from 'lucide-react'
import { go } from '../lib/router.js'
import { badge, compareCodes, search } from '../lib/stock.js'
import { useSyncLine } from '../hooks/useSyncLine.js'
import { useShop } from '../shop.js'
import { SearchBox } from '../components/ItemPicker.jsx'
import { Thumb } from '../components/Photos.jsx'
import { Badge, Empty, Notice, Tag } from '../components/ui.jsx'

const STATUS = [['sold_out', 'Sold out'], ['low', 'Low'], ['check', 'Check']]
const PAGE = 30 // pictures are only fetched for what is on the screen

const has = (status) => (item) => item.variants.some((v) => v.status === status)

export default function Items() {
  const shop = useShop()
  const { items, categories, isOwner, loading } = shop
  const line = useSyncLine(shop)
  const [text, setText] = useState('')
  const [category, setCategory] = useState(null)
  const [status, setStatus] = useState(null)
  const typed = useDeferredValue(text)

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
    return search(list, typed)
  }, [all, active, category, status, typed])

  const pick = (value, current, set) => set(value === current ? null : value)

  return (
    <section className="items">
      <header className="items-head">
        <h1>{shop.shop.name}</h1>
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
        <SearchBox value={text} onChange={setText} />
        <div className="chips chips-scroll" role="group" aria-label="Category">
          <button className="chip" aria-pressed={!category} onClick={() => setCategory(null)}>All</button>
          {categories.map(({ id, name }) => (
            <button key={id} className="chip" aria-pressed={category === id} onClick={() => pick(id, category, setCategory)}>
              {name}
            </button>
          ))}
        </div>
        <div className="chips chips-scroll" role="group" aria-label="Status">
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
        <Grid items={shown} key={`${category} ${status}`} />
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

function Grid({ items }) {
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
      <ul className="grid">
        {items.slice(0, limit).map((item) => <Cell key={item.id} item={item} />)}
      </ul>
      {more && <div ref={end} className="grid-end" />}
    </>
  )
}

const Cell = memo(function Cell({ item }) {
  const { kind, text } = badge(item)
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
      </button>
    </li>
  )
})
