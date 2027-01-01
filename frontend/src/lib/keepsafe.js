// A second copy of the changes that have not been sent yet.
//
// An iPhone may clear a web database when it runs low on space. Everything else
// can be fetched again, but an unsent sale exists only here, so the phone app
// also keeps it in a file. Photos that wait to upload are too big for this.
import { liveQuery } from 'dexie'

const waiting = (db) => db.outbox.where('state').equals('waiting').toArray()

/** Put back what the database lost. Sending a change twice is harmless. */
export async function restore(db, file) {
  const text = await file.read()
  if (!text) return 0
  return db.transaction('rw', db.outbox, db.problems, async () => {
    const known = new Set([
      ...(await db.outbox.toArray()).map((op) => op.op_id),
      ...(await db.problems.toCollection().primaryKeys()),
    ])
    const lost = JSON.parse(text).filter((op) => !known.has(op.op_id))
    await db.outbox.bulkAdd(lost.map(({ seq: _seq, ...op }) => op))
    return lost.length
  })
}

/** Keep the file the same as the database. Returns a way to stop. */
export function keep(db, file) {
  let last = Promise.resolve()
  const watching = liveQuery(() => waiting(db)).subscribe({
    next: (ops) => {
      last = last.then(() => file.write(JSON.stringify(ops))).catch(() => {})
    },
    error: () => {},
  })
  return () => watching.unsubscribe()
}
