// Find a piece by its photo. The phone sends one small photo (about 20 KB), the
// server's photo model looks at it, and the phone asks until the answer is
// there. Needs the internet. Nothing here changes a piece or a count.
import { useSyncExternalStore } from 'react'
import { isNetwork } from '../api/client.js'

const PAUSES = [300, 400, 500, 700, 1000] // then every second
const PATIENCE = 30_000

const pause = (ms) => new Promise((done) => setTimeout(done, ms))

/** Send a photo, and ask until there is an answer. `calls` has start and get.
 *  The answer is still "waiting" when nobody answered in time. */
export async function askAboutPhoto(calls, photo, { gone = () => false, wait = pause } = {}) {
  const id = crypto.randomUUID()
  let answer = await calls.start(id, photo)
  for (let waited = 0, turn = 0; answer.status === 'waiting' && !gone() && waited <= PATIENCE; turn += 1) {
    const ms = PAUSES[Math.min(turn, PAUSES.length - 1)]
    await wait(ms)
    waited += ms
    answer = await calls.get(id)
  }
  return { ...answer, id }
}

/** Gives { id, matches }, the closest first. Throws words for her to read. */
export async function findByPhoto(api, photo, options) {
  try {
    const answer = await askAboutPhoto(api.searches, photo, options)
    if (answer.status === 'waiting' && !options?.gone?.()) throw new Error('This is taking too long. Try again, or search by code or name')
    if (answer.status === 'failed') throw new Error('This photo could not be used. Take another one')
    return { id: answer.id, matches: answer.matches }
  } catch (error) {
    if (isNetwork(error)) throw new Error('Finding by photo needs the internet. Search by code or name for now', { cause: error })
    throw error
  }
}

/** Tell the server which piece it was, or null for none of them. It only
 *  measures how good the model is, so she never waits for it. */
export function tellAnswer(api, id, productId) {
  api.searches.answer(id, productId).catch(() => {})
}

// ---- The search on the screen ----
// Kept outside the screen, so that Back from a piece shows the same matches.

const NOTHING = { state: 'start', photo: null, id: null, matches: [], error: null }

export function createFinder(api) {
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
        const found = await findByPhoto(api, photo, { gone: old })
        if (!old()) show({ ...NOTHING, ...found, state: 'ready', photo })
      } catch (error) {
        if (!old()) show({ ...NOTHING, state: 'failed', photo, error: error.message })
      }
    },
    pick(productId) {
      if (now.id) tellAnswer(api, now.id, productId)
    },
  }
}
