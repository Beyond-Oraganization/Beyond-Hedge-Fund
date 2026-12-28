import { describe, expect, it } from 'vitest'
import type { SessionSizing } from './api/types.ts'
import { amountError, amountWords, kellyBasisWords, limitWords, listWords, numberWords, signalWords, sizingWords, splitSizing } from './words.ts'

const kelly = (shareOfKelly: number, value: number): SessionSizing => ({
  method: 'Kelly',
  value,
  kelly: {
    estimate: { trades: 400, wins: 180, losses: 220, averageWin: 0.012, averageLoss: 0.006, winProbability: 0.45, lossProbability: 0.55, payoffRatio: 2, percent: 17.5, whyUnusable: null },
    shareOfKelly,
    backtestId: 7,
    backtestedAt: '2026-11-08T12:00:00Z',
    from: '2019-01-02T00:00:00Z',
    to: '2026-11-08T12:00:00Z',
  },
})

describe('signalWords', () => {
  it('writes an open without a share since position sizing, and with it for an older bot', () => {
    expect(signalWords({ action: 'Open', side: 'Buy' })).toBe('open long')
    expect(signalWords({ action: 'Open', side: 'Sell', balanceShare: 0.5 })).toBe('open short (50% of balance)')
    expect(signalWords({ action: 'Close', side: 'Sell' })).toBe('close short')
  })
})

describe('sizingWords', () => {
  it('says each sizing as the bot does', () => {
    expect(sizingWords({ method: 'Percent', value: 25, kelly: null })).toBe('25% of the balance per position')
    expect(sizingWords({ method: 'Fixed', value: 500, kelly: null })).toBe('500.00 per position')
    expect(sizingWords({ method: 'Risk', value: 200, kelly: null })).toBe('200.00 lost at the stop per position')
    expect(sizingWords(kelly(100, 17.5))).toBe('Kelly 17.5% of the balance per position')
    expect(sizingWords(kelly(50, 8.75))).toBe('Kelly, 50% of 17.5% = 8.75% of the balance per position')
  })

  it('shows a method it does not know by its name, never as a percent of the balance', () => {
    expect(sizingWords({ method: 'Later' as 'Risk', value: 200, kelly: null })).toBe('Later: 200')
  })

  it('a bot from before sizing always spent half the balance', () => {
    expect(sizingWords(undefined)).toBe('50% of the balance per position')
  })

  it('names the backtest behind a Kelly percent', () => {
    expect(kellyBasisWords(kelly(50, 8.75))).toBe('backtest #7: 400 trades, win rate 45.0%, payoff 2.00')
    expect(kellyBasisWords({ method: 'Percent', value: 25, kelly: null })).toBeNull()
  })
})

describe('what an amount field understood', () => {
  it.each([
    ['1000,50', '= 1,000.50 EUR'],
    ['1.000,50', '= 1,000.50 EUR'],
    ['4,000', '= 4,000.00 EUR'],
    ['0,01', '= 0.01 EUR'],
    // Two amounts it could be: both are named, and how to write each so that it is clear.
    ['1.000', 'Do you mean 1000 or 1? Write 1000 or 1.00.'],
    ['12.500', 'Do you mean 12500 or 12.5? Write 12500 or 12.50.'],
    ['1.234', 'Do you mean 1234 or 1.234? Write 1234 or 1.23.'],
    ['', null],
    ['abc', null],
    // No more typing makes these right, so it is said at once.
    ['0.005', 'An amount has at most two decimals, e.g. 1000.50.'],
  ])('“%s” reads %j', (typed, words) => {
    expect(amountWords(typed, 'EUR')).toBe(words)
  })

  it('names no currency where none is known', () => {
    expect(amountWords('1000,5')).toBe('= 1,000.50')
  })
})

describe('why an amount cannot be used', () => {
  const NEEDED = 'The budget must be above 0.'
  it.each([
    ['1000,50', null],
    ['0,01', null],
    ['', NEEDED],
    ['0', NEEDED],
    ['-5', NEEDED],
    ['abc', NEEDED],
    ['0.005', 'An amount has at most two decimals, e.g. 1000.50.'],
    ['1.000', 'Do you mean 1000 or 1? Write 1000 or 1.00.'],
  ])('“%s”: %j', (typed, error) => {
    expect(amountError(typed, NEEDED)).toBe(error)
  })
})

describe('an amount that cannot be read at all', () => {
  it('has its own reason where the field has one, and the field’s need where it is missing or not above 0', () => {
    const why = (typed: string) => amountError(typed, 'The budget must be above 0.', 'Type an amount, e.g. 1000.50.')
    expect(['1000 EUR', '', '0', '-5'].map(why)).toEqual(['Type an amount, e.g. 1000.50.', 'The budget must be above 0.', 'The budget must be above 0.', 'The budget must be above 0.'])
  })
})

describe('a client’s largest budget', () => {
  it('counts on each account in its own currency, and says so where there are several', () => {
    expect(limitWords('1000,50', ['EUR'])).toBe('= 1,000.50 EUR')
    expect(limitWords('1000,50', [])).toBe('= 1,000.50')
    expect(limitWords('1000,50', ['EUR', 'USDT'])).toBe('= 1,000.50 on each account, in its own currency (EUR, USDT)')
    expect(limitWords('1.000', ['EUR', 'USDT'])).toBe('Do you mean 1000 or 1? Write 1000 or 1.00.')
  })
})

describe('any other number', () => {
  it.each([
    // Somebody could have meant another number, or writes decimals with a comma.
    ['1.000', '= 1'],
    ['1,000', '= 1'],
    ['12,5', '= 12.5'],
    ['1 000', '= 1,000'],
    // Plain ones need no word.
    ['1000', null],
    ['12.5', null],
    ['0.30', null],
    ['0.125', null],
    ['', null],
    ['x', null],
  ])('“%s” reads %j', (typed, words) => {
    expect(numberWords(typed)).toBe(words)
  })
})

describe('what a list field understood', () => {
  it.each([
    [{ values: [10, 20, 30], problem: null }, '= 10, 20, 30'],
    [{ values: [0.5, 1500], problem: null }, '= 0.5, 1500'],
    [{ values: [], problem: null, either: [0.5, [0, 5]] as [number, [number, number]] }, 'One number or two? Write 0.5, or 0; 5.'],
    [{ values: [], problem: null }, null],
    [{ values: [], problem: 'not a number' as const }, null],
  ])('%j reads %j', (read, words) => {
    expect(listWords(read)).toBe(words)
  })
})

describe('splitSizing', () => {
  it('puts the number first and the words below it', () => {
    expect(splitSizing('50% of the balance per position')).toEqual({ value: '50%', sub: 'of the balance per position' })
    expect(splitSizing('500.00 per position')).toEqual({ value: '500.00', sub: 'per position' })
    expect(splitSizing('Kelly 17.5% of the balance per position')).toEqual({ value: 'Kelly 17.5%', sub: 'of the balance per position' })
    expect(splitSizing('Kelly, 50% of 17.5% = 8.75% of the balance per position')).toEqual({ value: '8.75%', sub: 'Kelly, 50% of 17.5%, of the balance per position' })
    expect(splitSizing('something else')).toEqual({ value: 'something else', sub: '' })
  })
})
