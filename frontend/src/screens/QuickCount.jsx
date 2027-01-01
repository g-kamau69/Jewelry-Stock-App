import { useState } from 'react'
import { createOnce } from '../lib/once.js'
import { go } from '../lib/router.js'
import { countAt, keptAt, mainOf } from '../lib/places.js'
import { compareCodes } from '../lib/stock.js'
import { useDraft } from '../hooks/useDraft.js'
import { useShop } from '../shop.js'
import { Thumb } from '../components/Photos.jsx'
import { Choice } from '../components/Choice.jsx'
import { Notice } from '../components/Notice.jsx'
import { PlaceChoice } from '../components/PlaceChoice.jsx'
import { Page } from '../components/Page.jsx'
import { SureButton } from '../components/SureButton.jsx'
import { Tag } from '../components/Tag.jsx'
import { DifferentForm } from './FixCount.jsx'

const NONE = { countId: null }

export default function QuickCount() {
  const { db, isOwner, loading } = useShop()
  // Kept on the phone, so she can stop for a customer and carry on.
  const [count, setCount, ready] = useDraft(db, 'count', NONE)
  const [summary, setSummary] = useState(null)
  if (!isOwner) return <Page title="Quick count" backTo="/more"><p>Only the owner can count.</p></Page>
  if (!ready || loading) return <Page title="Quick count" backTo="/more" />
  if (summary) return <Summary {...summary} />
  if (!count.countId) return <Start onStart={setCount} />
  return <Walk count={count} setCount={setCount} onEnd={setSummary} />
}

function Start({ onStart }) {
  const { items, categories, places, here, actions, waiting, sync } = useShop()
  const [placeId, setPlaceId] = useState(here?.id)
  const place = places.find((p) => p.id === placeId) ?? here
  const [category, setCategory] = useState('all')
  const [warned, setWarned] = useState(false)
  const [busy, setBusy] = useState(false)

  const list = [...items.values()]
    .filter((item) => item.status === 'active' && (category === 'all' || item.category_id === category))
    .sort((a, b) => compareCodes(a.code, b.code))
    .flatMap((item) => item.variants.filter((variant) => !place || keptAt(variant, place)).map((variant) => variant.id))

  const start = async () => {
    setBusy(true)
    // The counts should be fresh before she compares them.
    if (!warned && !(await sync.run())) {
      setWarned(true)
      setBusy(false)
      return
    }
    const categoryId = category === 'all' ? null : category
    const countId = await actions.startCount(categoryId, place?.id)
    onStart({
      countId,
      placeId: place?.id,
      name: [categoryId ? categories.find((c) => c.id === categoryId).name : 'All items', places.length > 1 && place.name].filter(Boolean).join(', '),
      list, at: 0, counted: 0, fixed: 0, net: 0,
    })
  }

  return (
    <Page title="Quick count" backTo="/more">
      <p>Look at each piece and say if the app’s number is right. You can stop and carry on later.</p>
      <PlaceChoice label="Where you are counting" value={place?.id} onChange={setPlaceId} />
      <Choice label="What to count" options={[['all', 'All items'], ...categories.map((c) => [c.id, c.name])]} value={category} onChange={setCategory} />
      {warned && (
        <Notice>
          This phone is offline{waiting > 0 && ` and has ${waiting === 1 ? '1 change' : `${waiting} changes`} not sent yet`}. Sales on
          other phones may be missing from these numbers.
        </Notice>
      )}
      <button className="button button-wide" disabled={busy || !list.length} onClick={start}>
        {!list.length ? 'Nothing to count here' : warned ? 'Count anyway' : `Start counting ${list.length}`}
      </button>
    </Page>
  )
}

function Walk({ count, setCount, onEnd }) {
  const { items, allPlaces, actions } = useShop()
  // A count from before places is for the main one.
  const placeId = count.placeId ?? mainOf(allPlaces)?.id
  // The number on the screen when she said "Different". A sale that syncs in
  // while she types must not change what she is comparing with.
  const [different, setDifferent] = useState(null)
  const [once] = useState(() => createOnce())

  const found = new Map()
  for (const item of items.values()) for (const variant of item.variants) found.set(variant.id, { item, variant })
  const id = count.list[count.at]
  const here = found.get(id)
  const says = here && countAt(here.variant, placeId)

  const end = async (state) => {
    await actions.finishCount(state.countId)
    onEnd(state)
    setCount(NONE)
  }
  const next = (changes = {}) => {
    const state = { ...count, ...changes, at: count.at + 1 }
    setDifferent(null)
    if (state.at >= state.list.length) return end(state)
    return setCount(state)
  }
  const save = async (expected, counted, reason) => {
    const { item, variant } = here
    await actions.countLine({ countId: count.countId, placeId, variant, name: variant.code ?? item.name, expected, counted, reason })
    const fixed = counted !== expected
    await next({ counted: count.counted + 1, fixed: count.fixed + fixed, net: count.net + counted - expected })
  }

  const place = `${count.at + 1} of ${count.list.length}`
  return (
    <Page title={`Count: ${count.name}`} backTo="/more">
      <div className="progress" role="progressbar" aria-valuenow={count.at} aria-valuemax={count.list.length} aria-label={place}>
        <span style={{ transform: `scaleX(${count.at / count.list.length})` }} />
      </div>
      <p className="hint">{place}</p>
      {here ? (
        <div className="count-card" key={id}>
          <Thumb photo={here.item.photos[0]} code={here.item.code} />
          <div className="item-title">
            <Tag code={here.variant.code} />
            <h2>{here.item.name}, {here.variant.label}</h2>
          </div>
          <p className="app-says">The app says <strong>{different ?? says}</strong></p>
          {different === null ? (
            <div className="pair">
              <button className="button" disabled={says < 0} onClick={() => once(() => save(says, says, null))}>Matches</button>
              <button className="button button-quiet" onClick={() => setDifferent(says)}>Different</button>
            </div>
          ) : (
            <DifferentForm expected={different} button="Save and go on" onSave={(counted, reason) => once(() => save(different, counted, reason))} />
          )}
        </div>
      ) : (
        <p>This item is no longer in the list.</p>
      )}
      <div className="pair">
        <button className="button button-quiet" onClick={() => once(() => next())}>Skip</button>
        <SureButton sure="Yes, end here" onSure={() => end(count)}>End the count</SureButton>
      </div>
    </Page>
  )
}

function Summary({ counted, fixed, net, list }) {
  const left = list.length - counted
  return (
    <Page title="Count finished" backTo="/more">
      <dl className="summary">
        <div><dt>Counted</dt><dd>{counted}</dd></div>
        <div><dt>Fixed</dt><dd>{fixed}</dd></div>
        <div><dt>Pieces</dt><dd>{net > 0 ? `+${net}` : net < 0 ? `−${-net}` : '0'}</dd></div>
      </dl>
      {left > 0 && <p className="hint">{left} not counted.</p>}
      <button className="button button-wide" onClick={() => go('/items')}>Back to items</button>
    </Page>
  )
}
