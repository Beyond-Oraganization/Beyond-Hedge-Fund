import { afterEach, describe, expect, it } from 'vitest'
import { fmtBytes, fmtDuration, fmtElapsed, fmtMoney, fmtNumber, fmtPercent, fmtPrice, fmtSignedMoney, fmtSignedPercent, fmtTime } from './format.ts'
import { useLanguage } from './language/index.ts'
import { readAmount } from './language/numbers.ts'

describe('the app shows the bot’s digits (Format.cs)', () => {
  it('formats like the console', () => {
    expect(fmtPrice(2650.123456)).toBe('2,650.12346')
    expect(fmtPrice(null)).toBe('–')
    expect(fmtNumber(0.01)).toBe('0.01')
    expect(fmtMoney(1000, 'USD')).toBe('1,000.00 USD')
    expect(fmtMoney(1015.03, '')).toBe('1,015.03')
    expect(fmtSignedMoney(15.03, 'EUR')).toBe('+15.03 EUR')
    expect(fmtSignedMoney(-29.14)).toBe('-29.14')
    expect(fmtSignedMoney(0, 'EUR')).toBe('0.00 EUR')
    expect(fmtSignedPercent(1.5)).toBe('+1.50%')
    expect(fmtSignedPercent(-2.8)).toBe('-2.80%')
    expect(fmtSignedPercent(0)).toBe('0.00%')
    expect(fmtTime(Date.UTC(2026, 10, 3, 11, 0))).toBe('2026-11-03 11:00')
    expect(fmtDuration(3 * 86400 + 4 * 3600)).toBe('3d 4h')
    expect(fmtDuration(3900)).toBe('1h 05m')
    expect(fmtDuration(125)).toBe('2m 05s')
    expect(fmtDuration(-12)).toBe('12s')
    expect(fmtElapsed(184)).toBe('184 ms')
    expect(fmtElapsed(1240)).toBe('1.24 s')
  })

  it('leaves a whole figure’s zeros away where asked, as on a chart’s axis, and only those', () => {
    const bareWhole = { bareWhole: true }
    expect([1000, 1000.5, 1010.1, -200, 0].map((value) => fmtMoney(value, '', bareWhole))).toEqual(['1,000', '1,000.50', '1,010.10', '-200', '0'])
    expect(fmtMoney(1000, 'EUR', bareWhole)).toBe('1,000 EUR')
    expect([500, 500.25, -500].map((value) => fmtSignedMoney(value, '', bareWhole))).toEqual(['+500', '+500.25', '-500'])
    expect([2, 2.5, -10, 0].map((value) => fmtSignedPercent(value, bareWhole))).toEqual(['+2%', '+2.50%', '-10%', '0%'])
  })
})

describe('in another language', () => {
  afterEach(() => useLanguage.setState({ language: 'en' }))
  const inLanguage = (language: 'uk' | 'pl' | 'de') => useLanguage.setState({ language })
  // Browsers part thousands with a space that does not break, and narrower ones too.
  const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')

  it('writes money and percents as German does, with a space before the sign', () => {
    inLanguage('de')
    expect(plain(fmtMoney(12345.5, 'EUR'))).toBe('12.345,50 EUR')
    expect(plain(fmtSignedPercent(-0.274))).toBe('-0,27 %')
    expect(plain(fmtPercent(40))).toBe('40,00 %')
    expect(plain(fmtMoney(1000, '', { bareWhole: true }))).toBe('1.000')
  })

  it('writes units as Ukrainian and Polish do', () => {
    inLanguage('uk')
    expect(plain(fmtDuration(3 * 86400 + 4 * 3600))).toBe('3 дн. 4 год')
    expect(plain(fmtDuration(3900))).toBe('1 год 05 хв')
    expect(plain(fmtDuration(125))).toBe('2 хв 05 с')
    expect(plain(fmtElapsed(184))).toBe('184 мс')
    expect(plain(fmtBytes(1_300_000))).toBe('1,2 МБ')
    inLanguage('pl')
    expect(plain(fmtDuration(3 * 86400 + 4 * 3600))).toBe('3 dni 4 godz.')
    expect(plain(fmtMoney(1234.5))).toBe('1234,50')
  })

  it('reads a typed number as that language reads it', () => {
    inLanguage('de')
    expect(readAmount('1.000')).toEqual({ value: 1000, problem: null })
    inLanguage('uk')
    expect(readAmount('1.000').either).toEqual([1000, 1])
  })
})
