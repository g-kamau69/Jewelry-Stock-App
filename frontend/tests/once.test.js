import { expect, it } from 'vitest'
import { createOnce } from '../src/lib/once.js'

it('a double tap counts once, and the next real tap works', async () => {
  let time = 0
  let done = 0
  let finish
  const once = createOnce(() => time)
  const first = once(() => new Promise((resolve) => { done += 1; finish = resolve }))
  time = 2000
  await once(() => { done += 1 }) // still saving the first one
  finish()
  await first
  time = 2150
  await once(() => { done += 1 }) // the second tap, on the next piece
  expect(done).toBe(1)
  time = 2600
  await once(() => { done += 1 })
  expect(done).toBe(2)
})
