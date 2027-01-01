import { useMemo } from 'react'
import { useBlobUrls } from '../hooks/useBlobUrls.js'
import { useShop } from '../shop.js'
import { PhotoButtons } from './Photos.jsx'

/** Take a photo and see the pieces that look most like it. `children` draws
 *  one piece. She always picks it herself. */
export function PhotoFinder({ finder, children }) {
  const { items } = useShop()
  const { state, photo, matches, error } = finder.use()
  const { asked: address } = useBlobUrls(useMemo(() => (photo ? [{ id: 'asked', thumb: photo }] : []), [photo]))
  // A piece that came in on another phone may not be on this one yet.
  const found = matches.map((match) => items.get(match.product_id)).filter(Boolean)
  const buttons = <PhotoButtons room={1} single onPhotos={([taken]) => finder.start(taken.thumb)} />

  if (state === 'start') return buttons
  return (
    <div className="finder">
      <div className="finder-asked" data-looking={state === 'looking' || undefined}>
        <span className="finder-photo">{address && <img className="thumb" src={address} alt="Your photo" />}</span>
        <div role="status">
          {state === 'looking' && <h2>Looking for it</h2>}
          {state === 'failed' && <p className="error">{error}</p>}
          {state === 'ready' && (
            <>
              <h2>{found.length ? 'Which one is it?' : 'No match yet'}</h2>
              <p className="hint">{found.length ? 'The closest is first. Check it, then tap it.' : 'Only pieces that have a photo in the app can be found.'}</p>
            </>
          )}
        </div>
      </div>
      {state === 'looking' && (
        <ul className="finder-matches" aria-hidden>{[1, 2, 3].map((n) => <li key={n}><span className="skeleton" /></li>)}</ul>
      )}
      {found.length > 0 && <ol className="finder-matches">{found.map((item) => <li key={item.id}>{children(item)}</li>)}</ol>}
      {state === 'ready' && found.length > 0 && (
        <button type="button" className="button button-quiet button-wide" onClick={() => { finder.pick(null); finder.clear() }}>None of these</button>
      )}
      {(state === 'failed' || (state === 'ready' && !found.length)) && buttons}
    </div>
  )
}
