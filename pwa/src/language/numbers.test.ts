import { describe, expect, it } from 'vitest'
import { fmtRatio, fmtShort } from './numbers.ts'

const LANGUAGES = ['en', 'de', 'pl', 'uk'] as const

/** The same made-up numbers on every run, so a failure can be repeated (a linear congruential generator). */
function numbers(seed: number) {
  let state = seed
  return () => (state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296) / 4_294_967_296
}

describe('a plain figure', () => {
  it('is written in English exactly as toFixed always wrote it', () => {
    const next = numbers(7)
    const figures = [1.005, 2.675, -0.001, 0, -0, 1234.5, 1e6, 0.285, 8.345, -1.005, Number.NaN, Infinity, ...Array.from({ length: 2000 }, () => (next() - 0.5) * 1e5), ...Array.from({ length: 2000 }, () => (next() - 0.5) * 10)]
    const different = figures.flatMap((value) => [0, 1, 2, 3, 4].filter((digits) => fmtRatio(value, digits) !== value.toFixed(digits)).map((digits) => [value, digits]))
    expect(different).toEqual([])
  })

  it('has the language’s decimal mark, and no mark between thousands', () => {
    expect(LANGUAGES.map((language) => fmtRatio(1234.567, 2, language))).toEqual(['1234.57', '1234,57', '1234,57', '1234,57'])
  })

  it('is a dash without a value, like every other figure', () => {
    expect([fmtRatio(null, 2), fmtRatio(undefined, 2)]).toEqual(['–', '–'])
  })

  it('can go without the zeros that say nothing', () => {
    expect([8.75, 17.5, 50, 1500, 33.333, -0.001].map((value) => fmtShort(value, 2))).toEqual(['8.75', '17.5', '50', '1500', '33.33', '0'])
    expect(fmtShort(17.5, 2, 'pl')).toBe('17,5')
  })
})
