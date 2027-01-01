import { describe, expect, it } from 'vitest'
import { addColour, addSize, colourIn, coloursOf, isFirstOfSize, labelOf, lookOf, photoColours, photosIn, removeColour, renameSize } from '../src/lib/colours.js'

const kinds = (lines) => lines.map((l) => `${l.size}/${l.colour}/${l.count}`)

describe('sizes and colours', () => {
  it('gives every size in every colour its own box', () => {
    let lines = addSize(addSize([], [], 'S'), [], 'M')
    lines = lines.map((l) => ({ ...l, count: '3', price: '900' }))
    lines = addColour(lines, [], 'Gold')
    expect(kinds(lines)).toEqual(['S/Gold/3', 'M/Gold/3'])
    lines = addColour(lines, ['Gold'], 'Silver')
    expect(kinds(lines)).toEqual(['S/Gold/3', 'S/Silver/', 'M/Gold/3', 'M/Silver/'])
    expect(lines[1].price).toBe('900')
    expect(new Set(lines.map((l) => l.id)).size).toBe(4)
    lines = addSize(lines, ['Gold', 'Silver'], 'L')
    expect(kinds(lines).slice(4)).toEqual(['L/Gold/', 'L/Silver/'])
    expect(kinds(removeColour(lines, ['Gold', 'Silver'], 'Gold'))).toEqual(['S/Silver/', 'M/Silver/', 'L/Silver/'])
  })
  it('keeps the numbers when the only colour goes', () => {
    const lines = addColour(addSize([], [], 'One size').map((l) => ({ ...l, count: '5' })), [], 'Gold')
    expect(kinds(removeColour(lines, ['Gold'], 'Gold'))).toEqual(['One size//5'])
  })
  it('names a typed size once for all its colours', () => {
    let lines = addSize([], ['Gold', 'Silver'], '')
    lines = renameSize(lines, lines[0], '18 inch')
    expect(kinds(lines)).toEqual(['18 inch/Gold/', '18 inch/Silver/'])
    expect(lines.map((l) => isFirstOfSize(lines, l))).toEqual([true, false])
  })
  it('writes and shows colours', () => {
    expect(labelOf({ size: 'One size', colour: 'Gold' })).toBe('Gold')
    expect(labelOf({ size: 'S', colour: 'Gold' })).toBe('S Gold')
    expect(labelOf({ size: 'One size' })).toBe('One size')
    expect(labelOf({})).toBe('Standard')
    expect(lookOf('Dark Blue')).toBe(lookOf('blue'))
    expect(lookOf('mystery')).toBe(null)
  })
})

describe('photos by colour', () => {
  const item = {
    variants: [{ colour: 'Gold' }, { colour: 'gold' }, { colour: null }, { colour: 'Silver' }, { colour: 'Blue' }],
    photos: [{ id: 1, colour: 'Blue' }, { id: 2 }, { id: 3, colour: 'Gold' }, { id: 4, colour: 'Old name' }, { id: 5, colour: 'gold' }],
  }
  it('names each colour once, in the order of the piece', () => {
    expect(coloursOf(item.variants)).toEqual(['Gold', 'Silver', 'Blue'])
    expect(photoColours(item)).toEqual(['Gold', 'Blue', 'Old name'])
    expect(photoColours({ variants: item.variants, photos: [{ id: 1 }] })).toEqual([])
  })
  it('shows the photos of one colour, or all of them', () => {
    expect(photosIn(item.photos, 'Gold').map((p) => p.id)).toEqual([3, 5])
    expect(photosIn(item.photos, null)).toHaveLength(5)
  })
  it('only knows a colour the piece has', () => {
    expect(colourIn(['Gold'], 'gold')).toBe('Gold')
    expect(colourIn(['Gold'], 'Pink')).toBe(null)
    expect(colourIn(['Gold'], undefined)).toBe(null)
  })
})
