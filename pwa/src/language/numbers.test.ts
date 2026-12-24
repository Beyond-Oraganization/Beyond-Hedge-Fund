import { describe, expect, it } from 'vitest'
import { asTyped, fmtRatio, fmtShort, readAmount, readDecimal, readList, readWhole } from './numbers.ts'

const LANGUAGES = ['en', 'de', 'pl', 'uk'] as const

/** The same made-up numbers on every run, so a failure can be repeated (a linear congruential generator). */
function numbers(seed: number) {
  let state = seed
  return () => (state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296) / 4_294_967_296
}

describe('an amount as typed', () => {
  /** What each language makes of it, in the order of LANGUAGES: the amount, the two it could be, or what is wrong. */
  const amounts = (typed: string) =>
    LANGUAGES.map((language) => {
      const { value, problem, either } = readAmount(typed, language)
      return either ?? problem ?? value
    })
  const inEvery = (answer: unknown) => LANGUAGES.map(() => answer)

  it.each([
    ['1000', 1000],
    ['1000,50', 1000.5],
    ['1000.50', 1000.5],
    ['1000,5', 1000.5],
    ['1 000,50', 1000.5],
    ['1\u00a0000,50', 1000.5],
    ['1\u202f000,50', 1000.5],
    ['1’000.50', 1000.5],
    ["1'000.50", 1000.5],
    ['1.000,50', 1000.5],
    ['1,000.50', 1000.5],
    ['1.000.000', 1_000_000],
    ['1,000,000.5', 1_000_000.5],
    ['12 345 678', 12_345_678],
    ['0,01', 0.01],
    [',50', 0.5],
    ['  250 ', 250],
  ])('“%s” is %d in every language', (typed, amount) => {
    expect(amounts(typed)).toEqual(inEvery(amount))
  })

  it.each([
    ['1000,', 1000],
    ['1000.', 1000],
    ['1,000.', 1000],
    ['1.000,', 1000],
  ])('“%s”, on the way to its cents, is %d already', (typed, amount) => {
    expect(amounts(typed)).toEqual(inEvery(amount))
  })

  it('asks where one mark before three digits could be a thousand or a decimal, unless the language writes thousands so', () => {
    expect(amounts('1.000')).toEqual([[1000, 1], 1000, [1000, 1], [1000, 1]])
    expect(amounts('1,000')).toEqual([1000, [1000, 1], [1000, 1], [1000, 1]])
    expect(amounts('12.345')).toEqual([[12_345, 12.345], 12_345, [12_345, 12.345], [12_345, 12.345]])
  })

  it.each(['0.005', '0,500', '1000,500', '1000.123', '1 000.500'])('“%s” has more decimals than an amount', (typed) => {
    expect(amounts(typed)).toEqual(inEvery('at most two decimals'))
  })

  it.each(['12.34.56', '1,00,000', '1.000,50,00', '1,000.50.00', '-5', '1e3', 'abc', '5 EUR', '.', '1 5', '10 00', '1 0000', '1000 000', '0,500.50', '0 500', '000 500', '9'.repeat(400)])('“%s” is no amount', (typed) => {
    expect(amounts(typed)).toEqual(inEvery('not a number'))
  })

  it('takes nothing typed for nothing, not for a mistake', () => {
    expect(readAmount('  ')).toEqual({ value: null, problem: null })
  })

  it('reads as English unless told otherwise', () => {
    expect(readAmount('1,000')).toEqual(readAmount('1,000', 'en'))
  })

  it.each(LANGUAGES)('reads back 5,000 amounts as they are written in %s, with cents and without', (language) => {
    const next = numbers(2026)
    const withCents = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const whole = new Intl.NumberFormat(language, { maximumFractionDigits: 0 })
    const written = Array.from({ length: 5000 }, () => Math.floor(next() ** 3 * 1e9) / 100).flatMap((amount) => [
      [withCents.format(amount), amount] as const,
      [whole.format(Math.floor(amount)), Math.floor(amount)] as const,
    ])
    expect(written.filter(([text, amount]) => readAmount(text, language).value !== amount)).toEqual([])
  })
})

describe('any other number as typed', () => {
  it.each([
    ['1,5', 1.5],
    ['1.5', 1.5],
    ['.5', 0.5],
    ['5,', 5],
    ['-0,3', -0.3],
    ['−4', -4],
    ['– 4', -4],
    ['1 000,5', 1000.5],
    // One mark is always the decimal one here.
    ['1.000', 1],
    ['1,000', 1],
  ])('“%s” is %d', (typed, value) => {
    expect(readDecimal(typed)).toBe(value)
  })

  it.each(['', '  ', 'x', '1.000,5', '1,2,3', '1e3', '1 5', '5%', '-', '.', 'Infinity', '9'.repeat(400)])('“%s” is none', (typed) => {
    expect(readDecimal(typed)).toBeNull()
  })
})

describe('a whole number as typed', () => {
  it.each([['2', 2], ['1 000', 1000], ['20.0', 20], ['-3', -3], ['0', 0]])('“%s” is %d', (typed, value) => {
    expect(readWhole(typed)).toBe(value)
  })

  it.each(['1.000', '1,000', '2,5', '', 'x'])('“%s” is none: a mark before three digits would be a thousand to some and 1 to others', (typed) => {
    expect(readWhole(typed)).toBeNull()
  })
})

describe('several numbers as typed', () => {
  it.each(['10, 20, 30', '10 20 30', '10,20,30', '10 , 20, 30', '10 ,20 ,30', '10;20;30', '10, 20 30;', '10,20,30,'])('“%s” is 10, 20 and 30', (typed) => {
    expect(readList(typed)).toEqual({ values: [10, 20, 30], problem: null })
  })

  it.each(['0,5; 1,5', '0,5;1,5', '0,5, 1,5', '0,5 1,5', '0.5, 1.5', '0.5,1.5'])('“%s” is 0.5 and 1.5', (typed) => {
    expect(readList(typed)).toEqual({ values: [0.5, 1.5], problem: null })
  })

  it('asks whether one comma alone makes one number or two', () => {
    expect(readList('0,5')).toEqual({ values: [], problem: null, either: [0.5, [0, 5]] })
    expect(readList('10,20')).toEqual({ values: [], problem: null, either: [10.2, [10, 20]] })
  })

  it('leaves the spaces between thousands alone where semicolons separate', () => {
    expect(readList('1 500; 2 000').values).toEqual([1500, 2000])
    expect(readList('10, 20 30;40').values).toEqual([10, 20, 30, 40])
  })

  it('takes one number, negative ones, and nothing', () => {
    expect(readList('5').values).toEqual([5])
    expect(readList('−4; -2').values).toEqual([-4, -2])
    expect(readList(' ')).toEqual({ values: [], problem: null })
  })

  it.each(['a, b', '10, x', ',5', '10;;20'])('“%s” is no list of numbers', (typed) => {
    expect(readList(typed)).toEqual({ values: [], problem: 'not a number' })
  })
})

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

describe('a number to begin a field with', () => {
  it('is always one the field reads back', () => {
    expect([20, 0.5, -4, 0.1 + 0.2, 1e-7, 1e21].map((value) => readDecimal(asTyped(value)))).toEqual([20, 0.5, -4, 0.1 + 0.2, 1e-7, 1e21])
    expect([20, 0.5, 1e-7].map(asTyped)).toEqual(['20', '0.5', '0.0000001'])
  })
})
