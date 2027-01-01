import { useDeferredValue, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { search } from '../lib/stock.js'
import { useShop } from '../shop.js'
import { Thumb } from './Photos.jsx'
import { Tag } from './ui.jsx'

/**
 * Find an item by code or name and tap a size.
 * Photo search and invoice lines can later offer their matches in this list.
 */
export function ItemPicker({ onPick, picked, start = '' }) {
  const { items } = useShop()
  const [text, setText] = useState(start)
  const typed = useDeferredValue(text)
  const found = useMemo(() => {
    if (!typed.trim()) return []
    return search([...items.values()].filter((item) => item.status === 'active'), typed).slice(0, 12)
  }, [items, typed])

  return (
    <div className="picker">
      <SearchBox value={text} onChange={setText} />
      {found.map((item) => (
        <div className="picker-row" key={item.id}>
          <Thumb photo={item.photos[0]} code={item.code} />
          <div>
            <Tag code={item.code} /> <span className="name">{item.name}</span>
            <div className="chips">
              {item.variants.map((variant) => (
                <button
                  type="button"
                  className="chip"
                  key={variant.id}
                  aria-pressed={picked.has(variant.id)}
                  onClick={() => onPick(item, variant)}
                >
                  {variant.label} <small>{variant.on_hand} left</small>
                </button>
              ))}
            </div>
          </div>
        </div>
      ))}
      {typed.trim() && !found.length && <p className="hint">No item matches “{typed.trim()}”.</p>}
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
