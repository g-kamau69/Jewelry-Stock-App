// Photos are made small on the phone, so they cost little data. Drawing them
// again also drops hidden details such as where the photo was taken.
const FULL = 1280
const THUMB = 320
export const MOST_PHOTOS = 20 // for one piece. The server takes no more.

async function draw(bitmap, longest, { type = 'image/jpeg', quality = 0.7 } = {}) {
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const pen = canvas.getContext('2d')
  if (type === 'image/jpeg') {
    pen.fillStyle = '#fff' // behind see-through pictures
    pen.fillRect(0, 0, canvas.width, canvas.height)
  }
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise((done) => canvas.toBlob(done, type, quality))
  canvas.width = canvas.height = 0 // gives the memory back at once
  if (!blob) throw new Error('This photo could not be read')
  return blob
}

async function open(file) {
  try {
    return await createImageBitmap(file)
  } catch {
    throw new Error('This photo could not be read')
  }
}

/** A picked file -> { id, full, thumb, taken_at }. */
export async function shrink(file) {
  const bitmap = await open(file)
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

/** One at a time: a cheap phone cannot hold many big photos in memory. */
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

// ---- The look of the shop ----

const LOOK_BYTES = 400_000 // the server takes no more

/** The first try that is small enough. */
async function fit(file, tries) {
  const bitmap = await open(file)
  try {
    for (const [longest, options] of tries) {
      const picture = await draw(bitmap, longest, options)
      if (picture.size <= LOOK_BYTES) return picture
    }
  } finally {
    bitmap.close()
  }
  throw new Error('This picture is too big')
}

const PNG = { type: 'image/png' } // keeps a see-through background
export const shrinkLogo = (file) => fit(file, [[1000, PNG], [600, PNG], [800, {}]])
export const shrinkWelcome = (file) => fit(file, [[FULL, {}], [FULL, { quality: 0.5 }], [960, { quality: 0.5 }]])

/** A picture as text, so it can be kept next to the settings. */
export async function asText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return `data:${file.type};base64,${btoa(text)}`
}

/** Dark lines with nothing behind them can not be seen in dark mode. */
export async function isDarkLogo(file) {
  if (file.type !== 'image/png' && file.type !== 'image/webp') return false
  const bitmap = await open(file)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  pen.drawImage(bitmap, 0, 0, 64, 64)
  bitmap.close()
  const { data } = pen.getImageData(0, 0, 64, 64)
  let solid = 0
  let dark = 0
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < 128) continue
    solid += 1
    if (0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2] < 90) dark += 1
  }
  return solid < 64 * 64 * 0.95 && dark > solid * 0.25
}

// ---- Showing small pictures ----

const urls = new Map() // photo id -> address of the picture in memory
const asked = new Map()

/** The small picture of a photo. Downloaded once, then kept on the phone. */
export function thumbUrl(db, api, photo) {
  if (urls.has(photo.id)) return Promise.resolve(urls.get(photo.id))
  if (!asked.has(photo.id)) {
    asked.set(
      photo.id,
      loadThumb(db, api, photo)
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

async function loadThumb(db, api, photo) {
  const kept = (await db.thumbs.get(photo.id))?.blob ?? (await db.photoQueue.get(photo.id))?.thumb
  if (kept) return kept
  if (!photo.thumb_url) return null
  try {
    let answer = await fetch(photo.thumb_url)
    if (!answer.ok) {
      // Links last a week. Ask for a new one.
      const product = await api.products.get(photo.product_id)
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
