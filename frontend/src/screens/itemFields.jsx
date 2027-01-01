// The form parts that Add an item and Edit share.
import { useMemo } from 'react'
import { isWatch } from '../lib/importer.js'
import { readGrams, readMoney } from '../lib/money.js'
import { useShop } from '../shop.js'
import { Choice } from '../components/Choice.jsx'
import { MoneyField, TextField } from '../components/fields.jsx'

/** Colours, metals and purities she typed before, offered again. */
export function useRecent() {
  const { items } = useShop()
  return useMemo(() => {
    const found = { colour: new Set(), metal: new Set(), purity: new Set(), kind: new Set(['Analogue', 'Digital', 'Smart', 'Chain', 'Leather']) }
    for (const item of items.values()) {
      if (item.metal) found.metal.add(item.metal)
      if (item.kind) found.kind.add(item.kind)
      if (item.purity) found.purity.add(item.purity)
      for (const v of item.variants) {
        if (v.colour) found.colour.add(v.colour)
        if (v.metal) found.metal.add(v.metal)
      }
    }
    return Object.fromEntries(Object.entries(found).map(([key, set]) => [key, [...set].sort()]))
  }, [items])
}

export function RecentLists() {
  const recent = useRecent()
  return Object.entries(recent).map(([key, words]) => (
    <datalist id={`recent-${key}`} key={key}>
      {words.map((word) => <option value={word} key={word} />)}
    </datalist>
  ))
}

export const HOW_MANY = [[false, 'Several the same'], [true, 'One of a kind']]

export const GENDERS = { women: 'Women', men: 'Men', unisex: 'Unisex' }

/** Category, name and price. Weight and purity are only ever typed by hand. */
export function DetailFields({ value, onChange, errors }) {
  const { categories } = useShop()
  const set = (field) => (text) => onChange({ [field]: text })
  const byWeight = value.price_mode === 'weight'
  const watch = isWatch(categories.find((c) => c.id === value.category_id))
  return (
    <>
      <Choice label="Category" options={categories.map((c) => [c.id, c.name])} value={value.category_id} onChange={set('category_id')} />
      {errors.category_id && <p className="error">{errors.category_id}</p>}
      <TextField label="Name" value={value.name} onChange={set('name')} error={errors.name} maxLength={120} placeholder={watch ? 'Slim watch' : 'Gold chain necklace'} />
      {watch && (
        <>
          <TextField label="Type (optional)" list="recent-kind" value={value.kind ?? ''} onChange={set('kind')} maxLength={40} placeholder="Digital, chain, leather" />
          <Choice label="Who it is for" options={Object.entries(GENDERS)} value={value.gender ?? null} onChange={set('gender')} />
        </>
      )}
      <Choice label="Priced" options={[['piece', 'By piece'], ['weight', 'By weight']]} value={value.price_mode} onChange={set('price_mode')} />
      <MoneyField
        label={byWeight ? 'Price for one gram' : 'Selling price'}
        hint={byWeight ? undefined : 'Used for every size that has no price of its own'}
        value={value.price}
        onChange={set('price')}
        error={errors.price}
      />
      {byWeight && (
        <div className="pair">
          <TextField label="Weight in grams" inputMode="decimal" value={value.weight_g} onChange={set('weight_g')} error={errors.weight_g} />
          <TextField label="Purity" placeholder="18K" list="recent-purity" value={value.purity} onChange={set('purity')} error={errors.purity} maxLength={40} />
        </div>
      )}
      <TextField label="Metal (optional)" list="recent-metal" value={value.metal} onChange={set('metal')} maxLength={40} />
    </>
  )
}

export function readDetails(value, categories) {
  const watch = isWatch(categories.find((c) => c.id === value.category_id))
  const errors = {}
  if (!value.category_id) errors.category_id = 'Pick a category. It sets the letters of the code'
  if (!value.name.trim()) errors.name = 'Give it a name'
  const price_cents = readMoney(value.price)
  if (price_cents === undefined) errors.price = 'Type a price like 1200'
  const byWeight = value.price_mode === 'weight'
  const weight_g = readGrams(value.weight_g)
  if (byWeight && !weight_g) errors.weight_g = 'Type the weight, like 3.5'
  if (byWeight && !value.purity.trim()) errors.purity = 'Type the purity'
  return {
    errors,
    fields: {
      category_id: value.category_id,
      name: value.name.trim(),
      price_mode: value.price_mode,
      price_cents,
      metal: value.metal.trim() || null,
      kind: (watch && value.kind?.trim()) || null,
      gender: (watch && value.gender) || null,
      weight_g: byWeight ? weight_g : null,
      purity: byWeight ? value.purity.trim() : null,
    },
  }
}
