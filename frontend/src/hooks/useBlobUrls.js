import { useEffect, useState } from 'react'

/** Addresses for pictures that are still only on this phone. */
export function useBlobUrls(photos) {
  const [urls, setUrls] = useState({})
  useEffect(() => {
    const made = Object.fromEntries(photos.map((p) => [p.id, URL.createObjectURL(p.thumb)]))
    setUrls(made)
    return () => Object.values(made).forEach((url) => URL.revokeObjectURL(url))
  }, [photos])
  return urls
}
