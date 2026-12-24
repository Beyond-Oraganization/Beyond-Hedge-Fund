import { describe, expect, it } from 'vitest'
import { CTRADER_INTERVALS, expectedCandles, intervalsOf, parseInterval } from './intervals.ts'

const codes = (list: { code: string }[]) => list.map((interval) => interval.code)

describe('the candle intervals of a broker', () => {
  it('are those the bot names, shortest first', () => {
    expect(codes(intervalsOf(['1d', '2h', '1m']))).toEqual(['1m', '2h', '1d'])
  })

  it('are cTrader’s when the bot names none', () => {
    expect(intervalsOf(null)).toEqual(CTRADER_INTERVALS)
  })
})

describe('the candles a download will store', () => {
  const now = Date.UTC(2026, 0, 1)
  const hour = parseInterval('1h')!

  it.each(['XAUUSD', 'PF_XAUUSD', 'PF_XAGUSD', 'PF_XAUTUSD', 'PF_PAXGUSD', 'PF_EURUSD'])('leaves out the weekends of %s', (symbol) => {
    expect(expectedCandles(symbol, hour, now)).toBe(Math.round((expectedCandles('PF_XBTUSD', hour, now) * 5) / 7))
  })
})
