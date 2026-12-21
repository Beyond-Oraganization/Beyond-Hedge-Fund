import { describe, expect, it } from 'vitest'
import { DOTS, dotAt, join, placeOf } from './pattern.ts'

const drawn = (dots: string) => [...dots].reduce(join, '')

describe('joining dots', () => {
  it.each([
    ['along a row', '13', '123'],
    ['down a column', '28', '258'],
    ['corner to corner', '19', '159'],
    ['an L by its corners', '179', '14789'],
    ['a knight’s move crosses nothing', '16', '16'],
    ['neighbours', '1245', '1245'],
    ['a dot in it already is passed over', '213', '213'],
    ['a dot joined twice', '1221', '12'],
    ['back over the middle', '4561', '4561'],
  ])('%s: %s is %s', (_, dots, pattern) => expect(drawn(dots)).toBe(pattern))

  it('gives the same pattern slow or fast, whichever way it is drawn', () => {
    for (const from of DOTS) for (const to of DOTS) if (from !== to) expect([...drawn(from + to)].reverse().join('')).toBe(drawn(to + from))
  })
})

describe('finding the dot under a finger', () => {
  it('finds each at its own place', () => {
    expect(DOTS.map((dot) => dotAt(placeOf(dot).x, placeOf(dot).y))).toEqual([...DOTS])
  })

  it('finds none between them, at the corners of their squares, or beside the pad', () => {
    expect([dotAt(1 / 3, 1 / 3), dotAt(1 / 3, 1 / 6), dotAt(0.01, 0.01), dotAt(-0.1, 0.5), dotAt(0.5, 1)]).toEqual([null, null, null, null, null])
  })

  it('does not pick up neighbours on the way from corner to corner', () => {
    const touched = Array.from({ length: 101 }, (_, i) => dotAt(1 / 6 + (i / 100) * (2 / 3), 1 / 6 + (i / 100) * (2 / 3)))
    expect([...new Set(touched.filter(Boolean))]).toEqual(['1', '5', '9'])
  })
})
