// Photos are made small on the phone, so they cost little data. Drawing them
// again also drops hidden details such as where the photo was taken.
const FULL = 1280
const THUMB = 320

async function draw(bitmap, longest) {
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const pen = canvas.getContext('2d')
  pen.fillStyle = '#fff' // behind see-through pictures
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.7))
  canvas.width = canvas.height = 0 // gives the memory back at once
  if (!blob) throw new Error('This photo could not be read')
  return blob
}

/** A picked file -> { id, full, thumb, taken_at }. */
export async function shrink(file) {
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('This photo could not be read')
  }
  try {
    return {
      id: crypto.randomUUID(),
      full: await draw(bitmap, FULL),
      thumb: await draw(bitmap, THUMB),
      taken_at: file.lastModified ? new Date(file.lastModified).toISOString() : null,
    }
  } finally {
    bitmap.close()
  }
}

/** One at a time: a cheap phone cannot hold six big photos in memory. */
export async function shrinkAll(files) {
  const photos = []
  let failed = 0
  for (const file of files) {
    try {
      photos.push(await shrink(file))
    } catch {
      failed += 1
    }
  }
  return { photos, failed }
}

// ---- Showing small pictures ----

const urls = new Map() // photo id -> address of the picture in memory
const asked = new Map()

/** The small picture of a photo. Downloaded once, then kept on the phone. */
export function thumbUrl(db, call, photo) {
  if (urls.has(photo.id)) return Promise.resolve(urls.get(photo.id))
  if (!asked.has(photo.id)) {
    asked.set(
      photo.id,
      loadThumb(db, call, photo)
        .then((blob) => {
          if (!blob) return null
          urls.set(photo.id, URL.createObjectURL(blob))
          return urls.get(photo.id)
        })
        .finally(() => asked.delete(photo.id)),
    )
  }
  return asked.get(photo.id)
}

export const readyThumb = (photo) => urls.get(photo?.id) ?? null

async function loadThumb(db, call, photo) {
  const kept = (await db.thumbs.get(photo.id))?.blob ?? (await db.photoQueue.get(photo.id))?.thumb
  if (kept) return kept
  if (!photo.thumb_url) return null
  try {
    let answer = await fetch(photo.thumb_url)
    if (!answer.ok) {
      // Links last a week. Ask for a new one.
      const product = await call('GET', `/products/${photo.product_id}`)
      const fresh = product.photos.find((p) => p.id === photo.id)
      if (!fresh?.thumb_url) return null
      answer = await fetch(fresh.thumb_url)
    }
    if (!answer.ok) return null
    const blob = await answer.blob()
    await db.thumbs.put({ id: photo.id, blob })
    return blob
  } catch {
    return null // no network: the grey box with the code stays
  }
}
