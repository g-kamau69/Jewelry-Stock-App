import { beforeEach, describe, expect, it, vi } from 'vitest'

const shelf = new Map()
vi.stubGlobal('localStorage', {
  getItem: (key) => shelf.get(key) ?? null,
  setItem: (key, value) => shelf.set(key, value),
  removeItem: (key) => shelf.delete(key),
})
const painted = {}
vi.stubGlobal('document', {
  documentElement: { style: { setProperty: (name, value) => (painted[name] = value) } },
  querySelector: () => null,
})
const { keepLook, look } = await import('../src/lib/look.js')
const { contrast, palette } = await import('../src/lib/palette.js')

const sage = { id: 's1', name: 'Sage', colour: '#47593a', logo_id: 'l1', welcome_id: 'w1' }
const amani = { id: 's2', name: 'Amani', colour: null, logo_id: null, welcome_id: null }
const options = { isDark: async () => false }
let asked, api

beforeEach(() => {
  look.set(null)
  asked = []
  api = { shop: { picture: async (id) => (asked.push(id), new Blob([id], { type: 'image/png' })) } }
})

describe('the look of a shop', () => {
  it('is kept on the phone, and each picture is fetched once', async () => {
    await keepLook(api, sage, options)
    await keepLook(api, sage, options)
    expect(asked).toEqual(['l1', 'w1'])
    expect(look.get()).toMatchObject({ name: 'Sage', logo: `data:image/png;base64,${btoa('l1')}` })
    expect(JSON.parse(shelf.get('look')).welcomeId).toBe('w1')
    expect(painted['--shop-deep']).toBe('#47593a')
  })

  it('never shows one shop the pictures of another', async () => {
    await keepLook(api, sage, options)
    const waiting = keepLook(api, amani, options)
    expect(look.get()).toMatchObject({ name: 'Amani', logo: null, welcome: null })
    await waiting
    expect(look.get().logo).toBe(null)
  })

  it('drops a slow picture when another shop has logged in meanwhile', async () => {
    let arrive
    api.shop.picture = () => new Promise((done) => (arrive = done))
    const slow = keepLook(api, sage, options)
    await keepLook(api, amani, options)
    arrive(new Blob(['late']))
    await slow
    expect(look.get()).toMatchObject({ shopId: 's2', logo: null, welcome: null })
  })

  it('keeps the old picture without a network, and tries again later', async () => {
    await keepLook(api, sage, options)
    const { picture } = api.shop
    api.shop.picture = async () => { throw new Error('No connection') }
    await keepLook(api, { ...sage, logo_id: 'l2' }, options)
    expect(look.get().logoId).toBe('l1')
    api.shop.picture = picture
    await keepLook(api, { ...sage, logo_id: 'l2' }, options)
    expect(look.get().logoId).toBe('l2')
  })

  it('leaves the look alone when the server is older than this app', async () => {
    await keepLook(api, sage, options)
    await keepLook(api, undefined, options)
    await keepLook(api, { id: 's1', name: 'Sage' }, options)
    expect(look.get().logoId).toBe('l1')
  })
})

describe('the colours', () => {
  it('can be read whatever colour she picks', () => {
    const picks = [null, '#ffffff', '#000000', '#ffdd00', '#ff0000', '#00ff66', '#f7c6d0', '#0000ff', '#808080', '#47593a']
    for (const pick of picks) {
      const shade = palette(pick)
      expect(contrast(shade.deep, '#ffffff'), `${pick} deep`).toBeGreaterThan(4.5)
      expect(contrast(shade.soft, shade.mist), `${pick} soft`).toBeGreaterThan(4.5)
      expect(contrast(shade.light, '#131015'), `${pick} light`).toBeGreaterThan(7)
      expect(contrast(shade.light, shade['on-light']), `${pick} on light`).toBeGreaterThan(7)
    }
  })
  it('of the first shop stay as they were', () => {
    expect(palette('#47593a')).toEqual({
      deep: '#47593a', mist: '#f1f4ec', line: '#d9dfd1', soft: '#5d6457', light: '#c5ddbb', 'on-light': '#1c2716',
    })
  })
})
