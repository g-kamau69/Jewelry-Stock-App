import { ChevronRight } from 'lucide-react'
import { go } from '../lib/router.js'
import { badge } from '../lib/stock.js'
import { useShop } from '../shop.js'
import { PhotoFinder } from '../components/PhotoFinder.jsx'
import { Thumb } from '../components/Photos.jsx'
import { Badge } from '../components/Badge.jsx'
import { Empty } from '../components/Empty.jsx'
import { Page } from '../components/Page.jsx'
import { Tag } from '../components/Tag.jsx'

export default function FindByPhoto() {
  const { finder, photoSearch, items } = useShop()
  const { state } = finder.use()
  if (!photoSearch) {
    return (
      <Page title="Find by photo" backTo="/items">
        <Empty title="Not turned on yet"><p>Search by code or name for now.</p></Empty>
      </Page>
    )
  }
  const withPhoto = [...items.values()].filter((item) => item.status === 'active' && item.photos.length).length
  return (
    <Page title="Find by photo" backTo="/items">
      {state === 'start' && (
        <p>Take a photo of one piece, or pick one a customer sent you. Fill the picture with the piece, on a plain background.</p>
      )}
      <PhotoFinder finder={finder}>
        {(item) => <Match item={item} onOpen={() => { finder.pick(item.id); go(`/items/${item.id}`) }} />}
      </PhotoFinder>
      {state === 'start' && <p className="hint">{withPhoto === 1 ? '1 piece has' : `${withPhoto} pieces have`} a photo in the app and can be found.</p>}
      {state !== 'start' && state !== 'looking' && (
        <button type="button" className="text-button" onClick={finder.clear}>Start again</button>
      )}
    </Page>
  )
}

function Match({ item, onOpen }) {
  const { kind, text } = badge(item)
  return (
    <button type="button" className="finder-match" onClick={onOpen}>
      <Thumb photo={item.photos[0]} code={item.code} />
      <span>
        <Tag code={item.code} />
        <strong>{item.name}</strong>
        <Badge kind={kind}>{text}</Badge>
      </span>
      <ChevronRight size={20} aria-hidden />
    </button>
  )
}
