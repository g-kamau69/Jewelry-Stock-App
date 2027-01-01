import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { openDb, saveOps } from '../src/lib/db.js'
import { keep, restore } from '../src/lib/keepsafe.js'

const op = (op_id) => ({ op_id, op_type: 'sale', payload: { qty: 1 }, user_id: 'u', device_id: 'd', happened_at: 'now' })
const memory = () => {
  let text = null
  return { read: async () => text, write: async (data) => { text = data }, ops: () => JSON.parse(text ?? '[]').map((o) => o.op_id) }
}
const until = async (check) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 10))
  expect(check()).toBe(true)
}

it('gets unsent sales back after the phone cleared the database', async () => {
  const file = memory()
  let db = openDb('lost')
  const stop = keep(db, file)
  await saveOps(db, [op('a'), op('b')])
  await until(() => file.ops().length === 2)
  stop()
  await db.delete()

  db = openDb('lost')
  expect(await restore(db, file)).toBe(2)
  const rows = await db.outbox.orderBy('seq').toArray()
  expect(rows.map((r) => [r.op_id, r.state])).toEqual([['a', 'waiting'], ['b', 'waiting']])
  expect(await restore(db, file)).toBe(0) // never twice
  await db.delete()
})

it('does not bring back what was sent or refused', async () => {
  const file = memory()
  const db = openDb('sent')
  const stop = keep(db, file)
  await saveOps(db, [op('a'), op('b')])
  await until(() => file.ops().length === 2)
  const [a] = await db.outbox.toArray()
  await db.outbox.update(a.seq, { state: 'done' })
  await until(() => file.ops().join() === 'b')
  await db.problems.put({ ...op('b'), reason: 'no' })
  await db.outbox.clear()
  expect(await restore(db, file)).toBe(0)
  stop()
  await db.delete()
})
