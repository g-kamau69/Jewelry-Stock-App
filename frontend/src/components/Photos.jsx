import { useEffect, useState } from 'react'
import { Camera, Images } from 'lucide-react'
import { MOST_PHOTOS, readyThumb, shrinkAll, thumbUrl } from '../lib/photos.js'
import { useShop } from '../shop.js'
import { say } from './Toast.jsx'

/** The small picture of an item. A plain box with the code until it is here. */
export function Thumb({ photo, code, alt = '' }) {
  const { db, api } = useShop()
  const [found, setFound] = useState({ id: null, url: null })
  const id = photo?.id
  const url = readyThumb(photo) ?? (found.id === id ? found.url : null)
  const link = photo?.thumb_url

  useEffect(() => {
    if (!photo || readyThumb(photo)) return
    let gone = false
    thumbUrl(db, api, photo).then((address) => {
      if (!gone) setFound({ id, url: address })
    })
    return () => {
      gone = true
    }
    // The object is new on every sync, but the picture is the same.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id, link, db, api])

  if (url) return <img className="thumb" src={url} alt={alt} />
  return <span className="thumb thumb-none">{photo ? code : 'No photo'}</span>
}

/** Take or pick photos. They come out already made small. Find by photo needs
 *  a `single` one. `full` is said when there are more than fit. */
export function PhotoButtons({ room, single, full, onPhotos }) {
  const [busy, setBusy] = useState(false)

  const read = async (event) => {
    const files = [...event.target.files]
    event.target.value = '' // so the same photo can be picked again
    if (!files.length) return
    setBusy(true)
    const { photos, failed } = await shrinkAll(files.slice(0, room))
    setBusy(false)
    if (files.length > room) say(full ?? `An item can have ${MOST_PHOTOS} photos. The extra ones were left out.`)
    else if (failed) say(failed === 1 ? '1 photo could not be read' : `${failed} photos could not be read`)
    if (photos.length) onPhotos(photos)
  }

  if (room <= 0) return null
  return (
    <div className="photo-buttons" aria-busy={busy}>
      <label className="button button-quiet">
        <Camera size={20} aria-hidden /> Take a photo
        <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={read} />
      </label>
      <label className="button button-quiet">
        <Images size={20} aria-hidden /> {single ? 'Pick a photo' : 'Pick photos'}
        <input type="file" accept="image/*" multiple={!single} disabled={busy} onChange={read} />
      </label>
    </div>
  )
}
