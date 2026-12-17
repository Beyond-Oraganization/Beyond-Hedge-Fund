import { describe, expect, it } from 'vitest'
import type { CommandResult } from '../../api/types.ts'
import { parseDataSources, parseSymbols, symbolMeant, type BrokerSymbol } from './sources.ts'

const answer = (json: unknown) => ({ command: '', exitCode: 0, ok: true, elapsedMs: 1, output: '', blocks: [], error: null, json }) as CommandResult

describe('data sources (Trading/DataSources.cs DataSourceView)', () => {
  it('reads each account’s source, links and the sessions still on an earlier one', () => {
    const json = [
      { login: 'gold-demo', broker: 'CTrader', from: null, fromBroker: null, links: [], sessionsOnAnotherSource: [] },
      { login: 'client-a', broker: null, from: 'gold-demo', fromBroker: 'CTrader', links: [{ data: 'XAUUSD', traded: 'XAUTUSDT' }], sessionsOnAnotherSource: ['drift'] },
    ]
    expect(parseDataSources(answer(json))).toEqual({ ok: true, value: json })
  })

  it('an answer that is no list is unreadable, not empty', () => {
    expect(parseDataSources(answer(null)).ok).toBe(false)
    expect(parseSymbols(answer({})).ok).toBe(false)
  })
})

describe('the symbol a person means', () => {
  const symbols: BrokerSymbol[] = [
    { symbol: 'EURUSD', instrument: 'EUR/USD', kind: 'Currency' },
    { symbol: 'XAUUSD', instrument: 'XAU/USD', kind: 'Metal' },
    { symbol: 'XAUUSD.mini', instrument: 'XAU/USD', kind: 'Metal' },
  ]

  it('is found by its name or by its instrument, whatever the case', () => {
    expect(symbolMeant(' eurusd ', symbols)).toBe('EURUSD')
    expect(symbolMeant('eur/usd', symbols)).toBe('EURUSD')
  })

  it('stays as typed when two symbols are that instrument, or none is: the bot answers', () => {
    expect(symbolMeant('XAU/USD', symbols)).toBe('XAU/USD')
    expect(symbolMeant('gbpusd', symbols)).toBe('GBPUSD')
    expect(symbolMeant('gbpusd', [])).toBe('GBPUSD')
  })
})
