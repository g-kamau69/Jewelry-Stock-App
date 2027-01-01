// The sync loop: send what this phone did, then fetch what changed.
//
// The phone acts first and tells the server later. Every change carries an id
// made here, so sending it twice is harmless.
import { SERVER_TABLES, getMeta } from './db.js'
import { ApiError, isNetwork } from '../api/client.js'

const BATCH = 50
const RETRY = [5_000, 15_000, 60_000, 300_000]
const MOST_CRASHES = 4 // the server fails on the same change this often before it is put aside
const REGULAR = 300_000 // how often to look for changes from other phones
const CLOCK_LIMIT = 10 * 60_000

const wire = ({ op_id, op_type, payload, user_id, device_id, happened_at }) => ({
  op_id, op_type, payload, user_id, device_id, happened_at,
})

export function createSync({ db, call, onLoggedOut, onShop, mayUpload = () => true, put = putFile }) {
  let state = { busy: false, offline: false, trouble: null, lastSync: null, clockOff: false, photos: null }
  let running = null
  let again = false
  let uploading = null
  let fails = 0
  let timer = null
  let stopped = false
  const listeners = new Set()

  const set = (changes) => {
    state = { ...state, ...changes }
    listeners.forEach((listener) => listener())
  }

  // Two open tabs must not sync at once.
  const alone = (name, work) =>
    globalThis.navigator?.locks
      ? navigator.locks.request(`${name}-${db.name}`, work)
      : work()

  // ---- Sending ----

  async function push() {
    for (;;) {
      const ops = await db.outbox.where('state').equals('waiting').limit(BATCH).toArray()
      if (!ops.length) return
      await send(ops)
    }
  }

  async function send(ops) {
    let answer
    try {
      answer = await call('POST', '/sync/push', { ops: ops.map(wire) })
    } catch (error) {
      if (![400, 413, 422, 500].includes(error.status)) throw error
      // One bad change must not hold up the rest, so send them one by one.
      if (ops.length > 1) {
        for (const op of ops) await send([op])
        return
      }
      const [op] = ops
      if (error.status === 500) {
        // Usually the server's own trouble, and the next try works. The changes
        // after this one wait too, because they can depend on it.
        const crashes = (op.crashes ?? 0) + 1
        await db.outbox.update(op.seq, { crashes })
        if (crashes < MOST_CRASHES) throw error
      }
      // If the server answers this, it is well, and the change is the problem.
      await call('GET', '/me')
      await settle(ops, [{ op_id: op.op_id, status: 'rejected', reason: error.message }])
      return
    }
    checkClock(answer.server_time)
    await settle(ops, answer.results)
  }

  function settle(ops, results) {
    const byId = new Map(results.map((result) => [result.op_id, result]))
    return db.transaction('rw', db.outbox, db.problems, async () => {
      for (const op of ops) {
        const result = byId.get(op.op_id)
        if (!result) throw new ApiError(502, 'The server left out an answer')
        if (result.status === 'rejected') {
          await db.problems.put({ ...op, crashes: 0, reason: result.reason })
          await db.outbox.delete(op.seq)
        } else {
          // Stays on top of the old counts until the new ones arrive.
          await db.outbox.update(op.seq, { state: 'done' })
        }
      }
    })
  }

  // ---- Fetching ----

  async function pull() {
    const since = (await getMeta(db, 'since')) ?? 0
    // These are on the server already, so this answer will include them.
    const done = await db.outbox.where('state').equals('done').primaryKeys()
    const data = await call('GET', `/sync/pull?since=${since}`)
    checkClock(data.server_time)
    const tables = SERVER_TABLES.map((name) => db[name])
    await db.transaction('rw', [...tables, db.thumbs, db.outbox, db.meta], async () => {
      for (const name of SERVER_TABLES) if (data[name]?.length) await db[name].bulkPut(data[name])
      const removed = data.photos.filter((p) => p.status === 'removed').map((p) => p.id)
      if (removed.length) {
        await db.photos.bulkDelete(removed)
        await db.thumbs.bulkDelete(removed)
      }
      await db.outbox.bulkDelete(done)
      await db.meta.bulkPut([
        { key: 'since', value: data.next_since },
        { key: 'last_sync', value: Date.now() },
        { key: 'photo_search', value: Boolean(data.photo_search) },
      ])
    })
    onShop?.(data.shop)
  }

  function checkClock(serverTime) {
    set({ clockOff: Math.abs(Date.now() - Date.parse(serverTime)) > CLOCK_LIMIT })
  }

  // ---- The loop ----

  /** Sync now. Called again while busy, it goes round once more. */
  function run() {
    if (stopped) return Promise.resolve(false)
    if (running) {
      again = true
      return running
    }
    clearTimeout(timer)
    set({ busy: true })
    running = (async () => {
      let ok = false
      try {
        do {
          again = false
          await alone('sync', async () => {
            await push()
            await pull()
          })
        } while (again)
        ok = true
        fails = 0
        set({ offline: false, trouble: null, lastSync: Date.now() })
      } catch (error) {
        if (error.status === 401) {
          stop()
          onLoggedOut?.()
        } else {
          fails += 1
          set({ offline: isNetwork(error), trouble: isNetwork(error) ? null : error.message })
        }
      } finally {
        running = null
        set({ busy: false })
        plan(ok ? REGULAR : RETRY[Math.min(fails, RETRY.length) - 1])
      }
      // On its own, so a slow photo never holds up a sale.
      if (ok) uploadPhotos()
      return ok
    })()
    return running
  }

  function plan(wait) {
    clearTimeout(timer)
    if (!stopped && wait) timer = setTimeout(() => {
      if (globalThis.document?.hidden) plan(REGULAR)
      else run()
    }, wait)
  }

  // ---- Photos ----

  function uploadPhotos() {
    uploading ??= alone('photos', sendPhotos)
      .catch((error) => {
        set({ photos: error.status === 503 ? 'not_set_up' : 'retry' })
        if (error.status !== 503) plan(RETRY[2])
      })
      .finally(() => {
        uploading = null
      })
    return uploading
  }

  async function sendPhotos() {
    const queue = await db.photoQueue.toArray()
    if (!queue.length) return set({ photos: null })
    if (!mayUpload()) return set({ photos: 'wifi' })
    set({ photos: 'sending' })
    queue.sort((a, b) => a.sort_order - b.sort_order)
    for (const { id } of queue) {
      // Read again: she may have removed it or picked a colour since.
      const photo = await db.photoQueue.get(id)
      if (!photo || photo.error || stopped) continue
      // The product goes first. Its photos follow on a later round.
      if (!(await db.products.get(photo.product_id))) continue
      try {
        await sendPhoto(photo)
      } catch (error) {
        if (error.status === 404 || error.status === 422) {
          await db.photoQueue.update(photo.id, { error: error.message })
        } else throw error
      }
    }
    set({ photos: null })
  }

  async function sendPhoto(photo) {
    let saved = null
    try {
      const links = await call('POST', '/photos/upload-url', {
        id: photo.id,
        product_id: photo.product_id,
        bytes: photo.full.size,
        thumb_bytes: photo.thumb.size,
        taken_at: photo.taken_at,
        sort_order: photo.sort_order,
        colour: photo.colour ?? null,
      })
      await put(links.thumb_upload_url, photo.thumb, links.content_type)
      await put(links.upload_url, photo.full, links.content_type)
      saved = await call('POST', `/photos/${photo.id}/confirm`)
    } catch (error) {
      // 409: it was saved last time, but the answer got lost.
      if (error.status !== 409) throw error
    }
    saved = (await fixColour(photo.id, saved)) ?? saved
    await db.transaction('rw', db.photos, db.thumbs, db.photoQueue, async () => {
      if (saved) await db.photos.put(saved)
      await db.thumbs.put({ id: photo.id, blob: photo.thumb })
      await db.photoQueue.delete(photo.id)
    })
  }

  /** She can pick another colour while the photo is on its way. */
  async function fixColour(id, saved) {
    const colour = (await db.photoQueue.get(id))?.colour ?? null
    if (saved && (saved.colour ?? null) === colour) return null
    try {
      return await call('PATCH', `/photos/${id}`, { colour })
    } catch (error) {
      // The piece has no such colour any more. The photo itself is safe.
      if (error.status === 404 || error.status === 422) return null
      throw error
    }
  }

  function stop() {
    stopped = true
    clearTimeout(timer)
  }

  return {
    run,
    stop,
    uploadPhotos,
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

async function putFile(url, blob, type) {
  let answer
  try {
    answer = await fetch(url, {
      method: 'PUT',
      body: blob,
      headers: { 'Content-Type': type },
      signal: AbortSignal.timeout(180_000),
    })
  } catch {
    throw new ApiError(0, 'No connection')
  }
  if (!answer.ok) throw new ApiError(502, `The photo storage said no (${answer.status})`)
}
