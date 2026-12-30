import { describe, expect, it } from 'vitest'
import { cmd } from '../api/commands.ts'
import { PAIR, SAMPLE } from '../api/fixtures/catalog.ts'
import type { MarketRow } from '../api/parse/markets.ts'
import { parseStrategyCatalog } from '../api/parse/strategies.ts'
import type { CommandResult, TradingSessionState } from '../api/types.ts'
import { againstRequest, conditionErrors, isPlain, NO_CONDITIONS, ofOneMarket } from '../backtest/conditions.ts'
import { combineRequest, legName, type LegForm } from '../backtest/combined.ts'
import { deviceAnswer } from '../backtest/fixtures.ts'
import { menuAddArgs, parseMenu } from '../features/menu/menu.ts'
import { ranSetup } from '../features/published/published.ts'
import { strategyName } from '../features/portfolio/words.ts'
import { applySetup, configFromInput, initialConfig, toInput, validateConfig, withMarket, withStrategy } from './config.ts'
import { inputMarket, onceEach, secondSymbols, strategyOf } from './pairs.ts'

const row = (symbol: string, interval: string | null): MarketRow => ({ symbol, interval, candles: 1, first: null, newest: null, age: null, trading: false })
const markets = [row('XAUUSD', '1h'), row('XAGUSD', '1h'), row('EURUSD', '1h'), row('EURUSD', '4h'), row('GBPUSD', '4h'), row('EURPLN', null)]

describe('The second symbol of a strategy that trades two', () => {
  it('is one stored at the same interval, and never the first', () => {
    expect(secondSymbols(markets, 'XAUUSD 1h')).toEqual(['XAGUSD', 'EURUSD'])
    expect(secondSymbols(markets, 'EURUSD 4h')).toEqual(['GBPUSD'])
  })

  it('begins as the strategy’s own beside its own first one, and is asked for beside any other', () => {
    const own = initialConfig([PAIR], markets)!
    expect(own).toMatchObject({ market: 'XAUUSD 1h', against: 'XAGUSD' })
    expect(validateConfig(own, PAIR)).toEqual({})

    const other = withMarket({ ...own, against: 'EURUSD' }, PAIR, markets, 'EURUSD 1h')
    expect(other.against).toBe('')
    expect(validateConfig(other, PAIR)).toEqual({ against: 'Choose the second symbol: this strategy trades two against each other.' })
    expect(validateConfig({ ...other, against: 'EURUSD' }, PAIR)).toEqual({ against: 'Choose another symbol than the first.' })
  })

  it('stays when only the first symbol changes, and goes with a strategy of one market', () => {
    const own = initialConfig([PAIR], markets)!
    expect(withMarket(own, PAIR, markets, 'EURUSD 1h').against).toBe('XAGUSD')
    expect(withMarket(own, PAIR, markets, 'EURUSD 4h').against).toBe('')
    expect(withStrategy(own, SAMPLE, markets)).not.toHaveProperty('against')
    expect(withStrategy(initialConfig([SAMPLE], markets)!, PAIR, markets).against).toBe('XAGUSD')
    expect(applySetup(own, { strategy: 'sample', params: {}, rules: [] }, SAMPLE).config).not.toHaveProperty('against')
    expect(applySetup(own, { strategy: 'two', params: {}, rules: [] }, PAIR).config.against).toBe('XAGUSD')
  })

  it('goes to the bot as --against, and comes back from a saved run', () => {
    const input = toInput(initialConfig([PAIR], markets)!, PAIR, markets)
    expect(input).toMatchObject({ symbol: 'XAUUSD', against: 'XAGUSD', rules: [] })
    expect(cmd.tradingStart(input).join(' ')).toContain('two --symbol XAUUSD --against XAGUSD --interval 1h')
    expect(menuAddArgs(input, { name: 'n', description: 'd', risk: 'steady' }).join(' ')).toContain('--symbol XAUUSD --against XAGUSD --interval 1h')
    expect(configFromInput(input).against).toBe('XAGUSD')
    expect(inputMarket(input)).toBe('XAUUSD 1h against XAGUSD')
    // A strategy of one market says nothing of a second.
    expect(cmd.signal(toInput(initialConfig([SAMPLE], markets)!, SAMPLE, markets))).not.toContain('--against')
  })

  it('is read from the bot’s catalog and its menu, and is absent where there is none', () => {
    const result = (json: unknown) => ({ json, output: '', blocks: [] }) as unknown as CommandResult
    const entry = { name: 'two', title: 'T', description: 'D', symbol: 'XAUUSD', interval: '1h', parameters: [], rules: null, sizing: null }
    const catalog = parseStrategyCatalog(result([{ ...entry, against: 'XAGUSD' }, entry]))
    expect(catalog.ok && catalog.value.map((d) => d.against)).toEqual(['XAGUSD', undefined])
    const menu = parseMenu(result([{ id: 1, name: 'Metals', market: 'XAUUSD 1h', against: 'XAGUSD' }, { id: 2, name: 'Gold', market: 'XAUUSD 1h' }]))
    expect(menu.ok && menu.value.map((s) => s.against)).toEqual(['XAGUSD', undefined])
  })

  it('decides whether a backtest ran what a menu setup trades', () => {
    const input = toInput(initialConfig([PAIR], markets)!, PAIR, markets)
    const setup = { id: 1, name: 'n', description: '', risk: 'steady' as const, strategy: 'two', market: 'XAUUSD 1h', against: 'XAGUSD', parameters: {}, rules: [], sizing: 'percent:50', backtestId: null, withdrawn: false, createdAt: '' }
    expect(ranSetup(input, setup, PAIR)).toBe(true)
    expect(ranSetup({ ...input, against: 'EURUSD' }, setup, PAIR)).toBe(false)
  })
})

describe('The weekend switch of a pair', () => {
  const allWeek = (symbol: string) => ({ ...row(symbol, '1h'), weekends: true })
  const config = { ...initialConfig([PAIR], markets)!, market: 'BTCUSD 1h' }

  it('is there only where both symbols trade then: a pair is compared while both are open', () => {
    const rows = [allWeek('BTCUSD'), allWeek('ETHUSD'), row('XAUUSD', '1h')]
    expect(toInput({ ...config, against: 'ETHUSD' }, PAIR, rows).weekends).toBe(true)
    expect(toInput({ ...config, against: 'XAUUSD' }, PAIR, rows)).not.toHaveProperty('weekends')
  })
})

describe('What a pair’s second symbol costs', () => {
  it('goes with its candles counted, and only where there is a pair', () => {
    const form = { ...NO_CONDITIONS, againstSpread: '0,02' }
    expect(againstRequest(form, { symbol: 'XAGUSD', count: 900 })).toEqual({ against: { symbol: 'XAGUSD', count: 900, spread: 0.02 } })
    expect(againstRequest(form, null)).toEqual({})
    expect([isPlain(form), isPlain(ofOneMarket(form)), isPlain(NO_CONDITIONS)]).toEqual([false, true, true])
    expect(conditionErrors({ ...form, againstSpread: '-1', againstSlippage: 'x' })).toEqual({ againstSpread: 'The spread is a price distance, 0 or more.', againstSlippage: 'Type a number, e.g. 0.3.' })
    // A run saved before pairs has neither field.
    const { againstSpread: _, againstSlippage: __, ...before } = form
    expect(conditionErrors(before)).toEqual({})
  })

  it('leaves a leg of a combined backtest in the budget’s own money', () => {
    const leg = (id: string, against?: string): LegForm => ({ id, label: '', config: { ...initialConfig([PAIR], markets)!, against }, budget: '1000', conditions: NO_CONDITIONS })
    const legs = [leg('a', 'XAGUSD'), leg('b')]
    const request = combineRequest({ currency: 'EUR', riskFree: '', from: '', to: '' }, legs, [deviceAnswer({ against: { symbol: 'XAGUSD', interval: '1h' } }), deviceAnswer()], [])
    expect(request.legs.map((one) => one.currency)).toEqual(['EUR', 'USD'])
    expect(legName(legs[0]!)).toBe('two on XAUUSD 1h against XAGUSD')
  })
})

describe('The two sessions of a pair', () => {
  const session = (name: string, pair?: TradingSessionState['pair']) => ({ name, strategy: 'two', pair }) as TradingSessionState
  const first = session('Metals steady A', { symbol: 'XAGUSD', session: 'Metals steady B', isFirst: false })
  const second = session('Metals steady B', { symbol: 'XAUUSD', session: 'Metals steady A', isFirst: true })
  const alone = session('Plan A')

  it('are one strategy, called by the name they share', () => {
    expect(onceEach([first, second, alone])).toEqual([first, alone])
    // One left behind is still shown.
    expect(onceEach([second])).toEqual([second])
    expect([first, second, alone].map(strategyOf)).toEqual(['Metals steady', 'Metals steady', 'Plan A'])
    expect(strategyName(second, [{ name: 'Metals, steady' }])).toBe('Metals, steady')
    // The bot keeps room for the letter: a name of 40 characters loses its last two.
    const long = 'Precious metals against each other, calm'
    const leg = session('Precious metals against each other cal A', { symbol: 'XAGUSD', session: 'Precious metals against each other cal B', isFirst: false })
    expect(strategyName(leg, [{ name: long }])).toBe(long)
  })
})
