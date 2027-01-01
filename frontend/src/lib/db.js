// What lives on the phone. Each shop has its own database, so two shops can
// never mix, even when they share a phone.
import Dexie from 'dexie'

export function openDb(shopId) {
  const db = new Dexie(`stock-${shopId}`)
  db.version(1).stores({
    // The local copy of what the server has told us.
    categories: 'id',
    channels: 'id',
    products: 'id',
    variants: 'id',
    photos: 'id',
    thumbs: 'id', // small pictures, kept so they are downloaded once
    // Changes made here. "waiting" is not sent yet. "done" has reached the
    // server but its new counts have not come back yet.
    outbox: '++seq, state',
    problems: 'op_id', // changes the server refused
    photoQueue: 'id', // photos waiting to upload, apart from the outbox
    drafts: 'key', // half-finished forms, in case the phone closes the app
    meta: 'key',
  })
  db.version(2).stores({ holds: 'id' }) // pieces reserved for a customer
  // An older app got no places with its counts, so fetch everything once more.
  db.version(3).stores({ places: 'id' }).upgrade((tx) => tx.table('meta').delete('since'))
  return db
}

export const SERVER_TABLES = ['categories', 'channels', 'products', 'variants', 'photos', 'holds', 'places']

export async function getMeta(db, key) {
  return (await db.meta.get(key))?.value
}

/**
 * Save changes made on this phone, all together or not at all.
 * `also` runs in the same transaction, for example to clear a draft.
 */
export function saveOps(db, ops, { photos = [], clearDrafts = [] } = {}) {
  return db.transaction('rw', db.outbox, db.photoQueue, db.drafts, async () => {
    await db.outbox.bulkAdd(ops.map((op) => ({ ...op, state: 'waiting' })))
    if (photos.length) await db.photoQueue.bulkAdd(photos)
    if (clearDrafts.length) await db.drafts.bulkDelete(clearDrafts)
  })
}

/** Send refused changes again, oldest first, with the same ids. */
export function retryProblems(db) {
  return db.transaction('rw', db.outbox, db.problems, async () => {
    const rows = await db.problems.toArray()
    rows.sort((a, b) => a.seq - b.seq)
    await db.outbox.bulkAdd(
      rows.map(({ reason: _reason, seq: _seq, ...op }) => ({ ...op, state: 'waiting' })),
    )
    await db.problems.clear()
  })
}

/** Give up on a refused change. A new product takes its photos with it. */
export function dropProblem(db, opId) {
  return db.transaction('rw', db.problems, db.photoQueue, async () => {
    const op = await db.problems.get(opId)
    if (op?.op_type === 'create_product') {
      await db.photoQueue.filter((photo) => photo.product_id === opId).delete()
    }
    await db.problems.delete(opId)
  })
}

/**
 * Get the local copy ready for whoever just logged in. Buying prices are only
 * for the owner, so a change of person fetches everything again.
 */
export function welcome(db, user) {
  return db.transaction('rw', db.meta, db.variants, async () => {
    if ((await getMeta(db, 'user_id')) === user.id) return
    await db.variants.toCollection().modify({ avg_cost_cents: null })
    await db.meta.bulkPut([
      { key: 'user_id', value: user.id },
      { key: 'since', value: 0 },
    ])
  })
}

export async function unsent(db) {
  const [ops, photos, problems] = await Promise.all([
    db.outbox.where('state').equals('waiting').count(),
    db.photoQueue.count(),
    db.problems.count(),
  ])
  return { ops, photos, problems, total: ops + photos + problems }
}
