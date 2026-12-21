import { describe, expect, it } from 'vitest'
import type { TradingAccount } from '../../api/parse/accounts.ts'
import { accountName } from './names.ts'

const account = (login: string, broker: string, live: boolean) => ({ login, broker, live }) as TradingAccount

describe('what an account is called', () => {
  const ctrader = account('c1-ctrader-1', 'CTrader', false)
  const bybit = account('c1-bybit-1', 'Bybit', true)

  it('is its broker, and whether it trades real money', () => {
    expect(accountName('c1-bybit-1', [ctrader, bybit])).toBe('Bybit · Live')
    expect(accountName('c1-ctrader-1', [ctrader, bybit])).toBe('cTrader · Demo')
  })

  it('has its login too when another would read the same', () => {
    const second = account('c1-bybit-2', 'Bybit', true)
    expect(accountName('c1-bybit-1', [ctrader, bybit, second])).toBe('Bybit · Live (c1-bybit-1)')
    expect(accountName('c1-bybit-2', [ctrader, bybit, second])).toBe('Bybit · Live (c1-bybit-2)')
    expect(accountName('c1-ctrader-1', [ctrader, bybit, second])).toBe('cTrader · Demo')
  })

  it('is its login while the bot has not said what it is', () => {
    expect(accountName('c1-bybit-1', [])).toBe('c1-bybit-1')
  })
})
