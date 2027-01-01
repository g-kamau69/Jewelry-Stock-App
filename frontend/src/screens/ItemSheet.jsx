import { useRef, useState } from 'react'
import { ArrowLeftRight, Bookmark, ClipboardCheck, History as HistoryIcon, PackagePlus, Pencil } from 'lucide-react'
import { photoColours, photosIn } from '../lib/colours.js'
import { lastSale } from '../lib/local.js'
import { buzz } from '../lib/native.js'
import { money } from '../lib/money.js'
import { countAt, freeAt, placeWith, spread } from '../lib/places.js'
import { back, go } from '../lib/router.js'
import { useShop } from '../shop.js'
import { Thumb } from '../components/Photos.jsx'
import { say } from '../components/Toast.jsx'
import { Left } from '../components/Badge.jsx'
import { Empty } from '../components/Empty.jsx'
import { Sheet } from '../components/Sheet.jsx'
import { Swatch } from '../components/Swatch.jsx'
import { Tag } from '../components/Tag.jsx'
import EditItem from './EditItem.jsx'
import FixCount from './FixCount.jsx'
import { GENDERS } from './itemFields.jsx'
import History from './History.jsx'
import Reserve, { Reserved } from './Reserve.jsx'
import SellForm, { currentChannel, PAYMENTS } from './SellForm.jsx'

export default function ItemSheet({ id, view, leaving }) {
  const { items, isOwner, loading } = useShop()
  const item = items.get(id)
  const [page, variantId] = view
  const here = `/items/${id}`
  const close = () => back(page ? here : '/items')

  if (!item) {
    if (loading) return null
    return (
      <Sheet title="Item" onClose={close} leaving={leaving} view="none">
        <Empty title="This item is not on this device"><p>Sync, then look again.</p></Empty>
      </Sheet>
    )
  }
  const variant = item.variants.find((v) => v.id === variantId) ?? item.variants[0]
  let content
  if (page === 'sell') content = <SellForm item={item} variant={variant} onDone={close} />
  else if (page === 'history') content = <History item={item} />
  else if (page === 'reserve') content = <Reserve item={item} onDone={close} />
  else if (page === 'fix' && isOwner) content = <FixCount item={item} onDone={close} />
  else if (page === 'edit' && isOwner) content = <EditItem item={item} onDone={close} />
  else content = <Overview item={item} here={here} isOwner={isOwner} />
  return (
    <Sheet title={item.name} onClose={close} leaving={leaving} view={page ?? 'item'} draggable={!page || page === 'history'}>
      {content}
    </Sheet>
  )
}

function Overview({ item, here, isOwner }) {
  const { channels, places, here: place } = useShop()
  const many = places.length > 1
  const last = lastSale.use()
  const channel = currentChannel(channels, last)
  return (
    <>
      <Gallery item={item} />
      <div className="item-title">
        <Tag code={item.code} />
        <h2>{item.name}</h2>
        {(item.kind || item.gender) && <p className="hint">{[item.kind, GENDERS[item.gender]].filter(Boolean).join(', ')}</p>}
        {item.one_of_a_kind && <p className="hint">One of a kind</p>}
        {item.price_mode === 'weight' && (
          <p className="hint">{Number(item.weight_g)} g, {item.purity}, {money(item.price_cents)} a gram</p>
        )}
      </div>
      <ul className="sizes">
        {item.variants.map((variant) => (
          <SizeRow key={variant.id} item={item} variant={variant} channel={channel}  here={here} />
        ))}
      </ul>
      <Reserved item={item} channel={channel} />
      <p className="hint">
        One tap saves a sale as {channel?.name ?? 'Shop'}, {PAYMENTS.mpesa}{many && `, from ${place.name}`}. To change the
        number, price or channel, tap the size or hold the button.
      </p>
      <div className="sheet-actions">
        {!(item.one_of_a_kind && item.total > 0) && (
          <button className="button button-quiet" onClick={() => go(`/restock/${item.id}`)}>
            <PackagePlus size={20} aria-hidden /> Restock
          </button>
        )}
        {many && (
          <button className="button button-quiet" onClick={() => go(`/move/${item.id}`)}>
            <ArrowLeftRight size={20} aria-hidden /> Move
          </button>
        )}
        <button className="button button-quiet" onClick={() => go(`${here}/reserve`)}>
          <Bookmark size={20} aria-hidden /> Reserve
        </button>
        <button className="button button-quiet" onClick={() => go(`${here}/history`)}>
          <HistoryIcon size={20} aria-hidden /> History
        </button>
        {isOwner && (
          <>
            <button className="button button-quiet" onClick={() => go(`${here}/fix`)}>
              <ClipboardCheck size={20} aria-hidden /> Fix count
            </button>
            <button className="button button-quiet" onClick={() => go(`${here}/edit`)}>
              <Pencil size={20} aria-hidden /> Edit
            </button>
          </>
        )}
      </div>
    </>
  )
}

function Gallery({ item }) {
  const { api } = useShop()
  const [full, setFull] = useState({})
  const [picked, setPicked] = useState(null)
  // The big picture costs data, so it only comes when she asks for it.
  const enlarge = async (photo) => {
    if (photo.queued || full[photo.id]) return
    try {
      const { photos } = await api.products.get(item.id)
      setFull(Object.fromEntries(photos.map((p) => [p.id, p.url])))
    } catch {
      say('The big photo needs a connection')
    }
  }
  if (!item.photos.length) return null
  const colours = photoColours(item)
  const colour = colours.includes(picked) ? picked : null // its last photo can go
  const photos = photosIn(item.photos, colour)
  return (
    <>
      <div className="gallery" key={colour}>
        {photos.map((photo, i) => (
          <button key={photo.id} onClick={() => enlarge(photo)} aria-label={`Photo ${i + 1} of ${photos.length}${photo.colour ? `, ${photo.colour}` : ''}, show it sharper`}>
            {full[photo.id] ? <img className="thumb" src={full[photo.id]} alt="" /> : <Thumb photo={photo} code={item.code} />}
          </button>
        ))}
      </div>
      {colours.length > 0 && (
        <div className="chips gallery-colours" role="group" aria-label="Photos by colour">
          {[null, ...colours].map((name) => (
            <button type="button" className="chip" key={name ?? ''} aria-pressed={name === colour} onClick={() => setPicked(name)}>
              {name ? <><Swatch colour={name} /> {name}</> : 'All photos'}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

const HOLD = 500

function SizeRow({ item, variant, channel, here }) {
  const { actions, places, here: place } = useShop()
  const many = places.length > 1
  const [locked, setLocked] = useState(false)
  const hold = useRef(null)
  const held = useRef(false)
  const name = `${variant.code ?? item.name}${variant.code === item.code || !variant.code ? ` ${variant.label}` : ''}`
  const openForm = () => go(`${here}/sell/${variant.id}`)

  const sell = async () => {
    if (held.current || locked) return
    if (many && placeWith(variant, places, place) !== place) {
      say(`None at ${place.name}. Pick where it is from.`)
      return openForm()
    }
    if (variant.reserved > 0 && freeAt(variant, place?.id) <= 0) {
      say('This one is reserved. Check before you sell it.')
      return openForm()
    }
    if (variant.price == null) {
      say(`${name} has no price. Type one.`)
      return openForm()
    }
    setLocked(true) // stops a double tap
    setTimeout(() => setLocked(false), 1000)
    const saleId = await actions.sell({ variant, name, price: variant.price, channelId: channel?.id ?? null, placeId: place?.id })
    buzz('done')
    const left = many ? `${countAt(variant, place.id) - 1} left at ${place.name}` : `${variant.on_hand - 1} left`
    say(`Sold 1 ${name}. ${left}.`, () =>
      actions.undoSale({ saleId, variantId: variant.id, qty: 1, name, placeId: place?.id }),
    )
  }

  const letGo = () => clearTimeout(hold.current)
  return (
    <li>
      <button className="size-info" onClick={openForm} aria-label={`${variant.label}, ${money(variant.price)}. Sell with other details`}>
        <strong><Swatch colour={variant.colour} />{variant.label}</strong>
        <span>{money(variant.price)}</span>
        <Left key={`${variant.status} ${variant.on_hand}`} variant={variant} />
        {many && variant.on_hand !== 0 && (
          <small className="spread">{spread(variant, places).map(([name, count]) => `${name} ${count}`).join(', ')}</small>
        )}
      </button>
      <button
        className={`button sell${variant.on_hand > 0 ? '' : ' button-quiet'}`}
        disabled={locked}
        onPointerDown={() => {
          held.current = false
          hold.current = setTimeout(() => {
            held.current = true
            buzz('firm')
            openForm()
          }, HOLD)
        }}
        onPointerUp={letGo}
        onPointerLeave={letGo}
        onPointerCancel={letGo}
        onContextMenu={(event) => event.preventDefault()}
        onClick={sell}
      >
        Sold 1
      </button>
    </li>
  )
}
