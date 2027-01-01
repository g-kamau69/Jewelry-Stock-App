// Find a piece by its photo. The phone sends one small photo (about 20 KB), the
// server's photo model looks at it, and the phone asks until the answer is
// there. Needs the internet. Nothing here changes a piece or a count.
import { useSyncExternalStore } from 'react'
import { isNetwork } from './api.js'

const PAUSES = [300, 400, 500, 700, 1000] // then every second
const PATIENCE = 30_000

const pause = (ms) => new Promise((done) => setTimeout(done, ms))

/** Gives { id, matches }, the closest first. Throws words for her to read. */
export async function findByPhoto(call, photo, { gone = () => false, wait = pause } = {}) {
  const id = crypto.randomUUID()
  const path = `/photo-searches/${id}`
  try {
    let answer = await call('PUT', path, photo)
    for (let waited = 0, turn = 0; answer.status === 'waiting' && !gone(); turn += 1) {
      if (waited > PATIENCE) throw new Error('This is taking too long. Try again, or search by code or name')
      const ms = PAUSES[Math.min(turn, PAUSES.length - 1)]
      await wait(ms)
      waited += ms
      answer = await call('GET', path)
    }
    if (answer.status === 'failed') throw new Error('This photo could not be used. Take another one')
    return { id, matches: answer.matches }
  } catch (error) {
    if (isNetwork(error)) throw new Error('Finding by photo needs the internet. Search by code or name for now', { cause: error })
    throw error
  }
}

/** Tell the server which piece it was, or null for none of them. It only
 *  measures how good the model is, so she never waits for it. */
export function tellAnswer(call, id, productId) {
  call('POST', `/photo-searches/${id}/answer`, { product_id: productId }).catch(() => {})
}

// ---- The search on the screen ----
// Kept outside the screen, so that Back from a piece shows the same matches.

const NOTHING = { state: 'start', photo: null, id: null, matches: [], error: null }

export function createFinder(call) {
  let now = NOTHING
  let run = 0
  const listeners = new Set()
  const show = (next) => {
    now = next
    listeners.forEach((listener) => listener())
  }
  const subscribe = (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  return {
    get: () => now,
    use: () => useSyncExternalStore(subscribe, () => now),
    clear() {
      run += 1
      show(NOTHING)
    },
    async start(photo) {
      const mine = ++run
      const old = () => mine !== run
      show({ ...NOTHING, state: 'looking', photo })
      try {
        const found = await findByPhoto(call, photo, { gone: old })
        if (!old()) show({ ...NOTHING, ...found, state: 'ready', photo })
      } catch (error) {
        if (!old()) show({ ...NOTHING, state: 'failed', photo, error: error.message })
      }
    },
    pick(productId) {
      if (now.id) tellAnswer(call, now.id, productId)
    },
  }
}
