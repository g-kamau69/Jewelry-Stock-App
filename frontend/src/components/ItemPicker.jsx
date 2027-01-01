import { useDeferredValue, useMemo, useState } from 'react'
import { Camera, Search, X } from 'lucide-react'
import { createFinder } from '../lib/find.js'
import { countAt } from '../lib/places.js'
import { compareCodes, search } from '../lib/stock.js'
import { useShop } from '../shop.js'
import { PhotoFinder } from './PhotoFinder.jsx'
import { Thumb } from './Photos.jsx'
import { Swatch } from './Swatch.jsx'
import { Tag } from './Tag.jsx'

const PAGE = 12 // pictures are only fetched for what is on the screen

/**
 * Find a piece by its photo, code or name, and tap a size.
 * With `placeId`, the numbers are for that place.
 * Invoice lines can later offer their matches in this list.
 */
export function ItemPicker({ onPick, picked, start = '', placeId = null }) {
  const { items, categories, api, photoSearch } = useShop()
  const [finder] = useState(() => createFinder(api))
  const [byPhoto, setByPhoto] = useState(false)
  const [text, setText] = useState(start)
  const [category, setCategory] = useState(null)
  const [limit, setLimit] = useState(PAGE)
  const [openId, setOpenId] = useState(null)
  const typed = useDeferredValue(text)
  const active = useMemo(
    () => [...items.values()].filter((item) => item.status === 'active').sort((a, b) => compareCodes(a.code, b.code)),
    [items],
  )
  const inCategory = category ? active.filter((item) => item.category_id === category) : active
  const found = typed.trim() ? search(active, typed).slice(0, 12) : []
  const open = !typed.trim() && active.find((item) => item.id === openId)

  const tap = (item) => {
    if (item.variants.length === 1) onPick(item, item.variants[0])
    else setOpenId(item.id)
  }

  return (
    <div className="picker">
      <div className="search-row">
        <SearchBox value={text} onChange={setText} />
        {photoSearch && (
          <button type="button" className="icon-button search-photo" aria-label="Find by photo" title="Find by photo" aria-pressed={byPhoto} onClick={() => { finder.clear(); setByPhoto(!byPhoto) }}>
            <Camera size={22} aria-hidden />
          </button>
        )}
      </div>
      {byPhoto && (
        <PhotoFinder finder={finder}>
          {(item) => (
            <PickerRow
              item={item}
              picked={picked}
              placeId={placeId}
              onPick={(piece, variant) => {
                finder.pick(piece.id)
                finder.clear() // ready for the next piece
                onPick(piece, variant)
              }}
            />
          )}
        </PhotoFinder>
      )}
      {found.map((item) => <PickerRow key={item.id} item={item} onPick={onPick} picked={picked} placeId={placeId} />)}
      {typed.trim() && !found.length && <p className="hint">No item matches “{typed.trim()}”.</p>}
      {open && (
        <div className="picker-open">
          <PickerRow item={open} onPick={onPick} picked={picked} placeId={placeId} />
          <button type="button" className="icon-button" aria-label="Close" onClick={() => setOpenId(null)}><X size={20} aria-hidden /></button>
        </div>
      )}
      {!typed.trim() && active.length > 0 && (
        <>
          <div className="chips chips-scroll" role="group" aria-label="Category">
            <button type="button" className="chip" aria-pressed={!category} onClick={() => setCategory(null)}>All</button>
            {categories.filter((c) => active.some((item) => item.category_id === c.id)).map((c) => (
              <button type="button" key={c.id} className="chip" aria-pressed={category === c.id} onClick={() => { setCategory(c.id); setLimit(PAGE) }}>{c.name}</button>
            ))}
          </div>
          <ul className="picker-photos">
            {inCategory.slice(0, limit).map((item) => (
              <li key={item.id}>
                <button type="button" aria-label={`${item.name}, ${item.code ?? 'new'}`} aria-pressed={item.variants.some((v) => picked.has(v.id))} onClick={() => tap(item)}>
                  <Thumb photo={item.photos[0]} code={item.code} />
                  <small>{item.name}</small>
                </button>
              </li>
            ))}
          </ul>
          {inCategory.length > limit && <button type="button" className="button button-quiet" onClick={() => setLimit(limit + PAGE)}>Show more</button>}
        </>
      )}
    </div>
  )
}

function PickerRow({ item, onPick, picked, placeId }) {
  return (
    <div className="picker-row">
      <Thumb photo={item.photos[0]} code={item.code} />
      <div>
        <Tag code={item.code} /> <span className="name">{item.name}</span>
        <div className="chips">
          {item.variants.map((variant) => (
            <button type="button" className="chip" key={variant.id} aria-pressed={picked.has(variant.id)} onClick={() => onPick(item, variant)}>
              <Swatch colour={variant.colour} />{variant.label} <small>{placeId ? `${countAt(variant, placeId)} there` : `${variant.on_hand} left`}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function SearchBox({ value, onChange }) {
  return (
    <label className="search">
      <Search size={20} aria-hidden />
      <input
        type="search"
        enterKeyHint="search"
        placeholder="Search code or name"
        aria-label="Search code or name"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}
