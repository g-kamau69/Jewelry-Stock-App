import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client.js'
import { createApi } from '../src/api/index.js'
import { createFinder, findByPhoto } from '../src/lib/find.js'

const wait = async () => {}
const photo = new Blob(['x'])
const match = { product_id: 'p1', score: 0.9 }

/** A server that gives these answers, one after the other. */
const server = (...answers) =>
  vi.fn(async () => {
    const next = answers.length > 1 ? answers.shift() : answers[0]
    if (next instanceof Error) throw next
    return next
  })

describe('find by photo', () => {
  it('sends the photo once, then asks until the answer is there', async () => {
    const call = server({ status: 'waiting' }, { status: 'waiting' }, { status: 'ready', matches: [match] })
    const found = await findByPhoto(createApi(call), photo, { wait })
    expect(found.matches).toEqual([match])
    expect(call.mock.calls.map(([method]) => method)).toEqual(['PUT', 'GET', 'GET'])
    expect(call.mock.calls[0]).toEqual(['PUT', `/photo-searches/${found.id}`, photo])
  })

  it('says what is wrong in plain words', async () => {
    const message = (...answers) => findByPhoto(createApi(server(...answers)), photo, { wait }).catch((error) => error.message)
    expect(await message(new ApiError(0, 'No connection'))).toMatch('needs the internet')
    expect(await message({ status: 'failed' })).toMatch('Take another one')
    expect(await message({ status: 'waiting' })).toMatch('taking too long')
    expect(await message(new ApiError(503, 'Finding by photo is not turned on'))).toMatch('not turned on')
  })

  it('a new photo replaces the one before it', async () => {
    let slow
    const call = vi
      .fn()
      .mockImplementationOnce(() => new Promise((done) => (slow = done)))
      .mockResolvedValue({ status: 'ready', matches: [match] })
    const finder = createFinder(createApi(call))
    const first = finder.start(photo)
    await finder.start(photo)
    slow({ status: 'ready', matches: [] })
    await first
    expect(finder.get()).toMatchObject({ state: 'ready', matches: [match] })
  })

  it('a lost answer never bothers her', async () => {
    const call = vi
      .fn()
      .mockResolvedValueOnce({ status: 'ready', matches: [match] })
      .mockRejectedValue(new ApiError(0, 'No connection'))
    const finder = createFinder(createApi(call))
    await finder.start(photo)
    finder.pick('p1')
    expect(call).toHaveBeenLastCalledWith('POST', expect.stringMatching('/answer$'), { product_id: 'p1' })
  })
})
