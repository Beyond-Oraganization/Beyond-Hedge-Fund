import { describe, expect, it } from 'vitest'
import { cmd } from '../api/commands.ts'
import type { MarketRow } from '../api/parse/markets.ts'
import { SAMPLE, LEGACY, MOMENTUM, STOPPED } from '../api/fixtures/catalog.ts'
import { applySetup, configFromInput, describeSizing, initialConfig, paramKey, ruleKey, SIZING_KEY, toInput, usesDefaultRules, validateConfig, withStrategy, type StrategyConfig } from './config.ts'

const markets: MarketRow[] = [
  { symbol: 'EURUSD', interval: '4h', candles: 1, first: null, newest: null, age: null, trading: false },
  { symbol: 'XAUUSD', interval: '1h', candles: 1, first: null, newest: null, age: null, trading: true },
  { symbol: 'EURPLN', interval: null, candles: 0, first: null, newest: null, age: null, trading: false },
]
const sampleConfig = (change: Partial<StrategyConfig> = {}): StrategyConfig => ({ ...initialConfig([SAMPLE], markets)!, ...change })

describe('initialConfig', () => {
  it('starts from the strategy’s defaults, its rules included, on its own market when it is stored', () => {
    expect(initialConfig([SAMPLE], markets)).toEqual({
      strategy: 'sample',
      market: 'XAUUSD 1h',
      params: { length: '23', spread: '1', lines: '2' },
      rules: SAMPLE.rules!.defaults,
      sizing: { method: 'percent', value: '50' },
    })
  })

  it('prefers the market and strategy asked for, and falls back to the first stored market', () => {
    expect(initialConfig([SAMPLE, MOMENTUM], markets, { symbol: 'EURUSD', interval: '4h', strategy: 'momentum' })).toMatchObject({ strategy: 'momentum', market: 'EURUSD 4h', params: { threshold: '0.5' } })
    expect(initialConfig([MOMENTUM], markets)?.market).toBe('EURUSD 4h')
    expect(initialConfig([SAMPLE], [])?.market).toBe('')
    expect(initialConfig([], markets)).toBeNull()
  })
})

describe('validateConfig', () => {
  it('accepts the defaults of any strategy', () => {
    for (const definition of [SAMPLE, MOMENTUM, LEGACY]) expect(validateConfig(withStrategy(sampleConfig(), definition), definition), definition.name).toEqual({})
  })

  it('checks every parameter against its range, whole or not, from the catalog alone', () => {
    expect(validateConfig(sampleConfig({ params: { length: '0', spread: '1.5', lines: '' } }), SAMPLE)).toEqual({
      [paramKey('length')]: 'length must be between 1 and 500.',
      [paramKey('spread')]: 'spread must be a whole number.',
      [paramKey('lines')]: 'lines must be a number.',
    })
    expect(validateConfig({ ...withStrategy(sampleConfig(), MOMENTUM), params: { threshold: '1.25' } }, MOMENTUM)).toEqual({})
  })

  it('checks each rule against the strategy’s own syntax', () => {
    const errors = validateConfig(sampleConfig({ rules: ['open short on cross down above 2', 'open long on band below 1', '', 'open long on cross up below 1; close long on cross down below 1'] }), SAMPLE)
    expect(errors).toEqual({
      [ruleKey(1)]: 'Write it as: open|close long|short on cross up|down below|above N.',
      [ruleKey(2)]: 'Write the rule, or remove it.',
      [ruleKey(3)]: 'One rule per line: put the next rule on its own line.',
    })
    expect(validateConfig({ ...withStrategy(sampleConfig(), MOMENTUM), rules: ['close short on below ema 20 for 3 candles'] }, MOMENTUM)).toEqual({})
  })

  it('needs at least one rule from a strategy with rules, and none from one without', () => {
    expect(validateConfig(sampleConfig({ rules: [] }), SAMPLE).rules).toBe('Add at least one rule, or reset them to the defaults.')
    expect(validateConfig({ ...withStrategy(sampleConfig(), LEGACY), rules: [] }, LEGACY)).toEqual({})
  })

  it('leaves to the bot what depends on several values, such as a band beyond lines', () => {
    expect(validateConfig(sampleConfig({ rules: ['open long on cross up below 9'] }), SAMPLE)).toEqual({})
  })

  it('needs a strategy and a stored market', () => {
    expect(validateConfig(sampleConfig(), undefined)).toEqual({ strategy: 'Choose a strategy.' })
    expect(validateConfig(sampleConfig({ market: '' }), SAMPLE).market).toBe('Choose a stored market.')
  })
})

describe('toInput and the command it makes', () => {
  it('sends every parameter and every rule, in order', () => {
    const input = toInput(sampleConfig({ params: { length: '30', spread: '1', lines: '3' }, rules: ['open  short on cross down above 3 ', 'close short on cross up above 3'] }), SAMPLE, [])
    expect(cmd.backtest(input)).toEqual([
      'backtest', 'sample', '--symbol', 'XAUUSD', '--interval', '1h',
      '--set', 'length=30', '--set', 'spread=1', '--set', 'lines=3',
      '--rule', 'open short on cross down above 3', '--rule', 'close short on cross up above 3', '-d',
      '--sizing', 'percent:50',
    ])
  })

  it('sends no rules to a bot from before rules, which would refuse the option', () => {
    expect(cmd.signal(toInput({ ...withStrategy(sampleConfig(), LEGACY) }, LEGACY, []))).not.toContain('--rule')
  })
})

describe('withStrategy, applySetup and usesDefaultRules', () => {
  it('switching strategy takes its defaults and keeps the market', () => {
    expect(withStrategy(sampleConfig({ market: 'EURUSD 4h' }), MOMENTUM)).toEqual({ strategy: 'momentum', market: 'EURUSD 4h', params: { threshold: '0.5' }, rules: MOMENTUM.rules!.defaults, sizing: { method: 'percent', value: '50' } })
  })

  it('a saved setup meets today’s catalog: gone parameters are dropped and named, new ones take defaults', () => {
    const { config, dropped } = applySetup(sampleConfig({ market: 'EURUSD 4h' }), { strategy: 'sample', params: { length: '40', trigger: '2' }, rules: ['open short on cross down above 1'] }, SAMPLE)
    expect(dropped).toEqual(['trigger'])
    expect(config).toEqual({ strategy: 'sample', market: 'EURUSD 4h', params: { length: '40', spread: '1', lines: '2' }, rules: ['open short on cross down above 1'], sizing: { method: 'percent', value: '50' } })
    expect(applySetup(sampleConfig(), { strategy: 'sample', params: {}, rules: [] }, SAMPLE).config.rules).toEqual(SAMPLE.rules!.defaults)
    expect(applySetup(sampleConfig(), { strategy: 'old', params: {}, rules: ['open long on cross up below 1'] }, LEGACY).config.rules).toEqual([])
  })

  it('knows when the rules are the defaults', () => {
    expect(usesDefaultRules(sampleConfig(), SAMPLE)).toBe(true)
    expect(usesDefaultRules(sampleConfig({ rules: [...SAMPLE.rules!.defaults].reverse() }), SAMPLE)).toBe(false)
  })
})

describe('a whole-number parameter', () => {
  it('takes no mark between thousands: 1.000 would silently be 1', () => {
    const errors = (length: string) => validateConfig(sampleConfig({ params: { length, spread: '1', lines: '2' } }), SAMPLE)
    expect(errors('1.000')).toEqual({ 'param:length': 'length must be a whole number, written without a mark: 1000.' })
    expect(errors('20')).toEqual({})
  })
})

describe('a parameter typed with a decimal comma', () => {
  it('is checked and sent as the number it is', () => {
    const config = { ...withStrategy(sampleConfig(), MOMENTUM), params: { threshold: '1,25' } }
    expect(validateConfig(config, MOMENTUM)).toEqual({})
    expect(toInput(config, MOMENTUM, []).params).toEqual({ threshold: 1.25 })
  })

  it('begins at the strategy’s default, however small', () => {
    const tiny = { ...MOMENTUM, parameters: [{ ...MOMENTUM.parameters[0]!, default: 1e-7, min: 0 }] }
    const config = withStrategy(sampleConfig(), tiny)
    expect(config.params).toEqual({ threshold: '0.0000001' })
    expect(toInput(config, tiny, []).params).toEqual({ threshold: 1e-7 })
  })
})

describe('position sizing', () => {
  it('starts from the bot’s default sizing, and has none on a bot from before sizing', () => {
    expect(initialConfig([SAMPLE], markets)?.sizing).toEqual({ method: 'percent', value: '50' })
    expect(initialConfig([LEGACY], markets)?.sizing).toBeNull()
  })

  it('checks the value against the method’s range, from the catalog alone', () => {
    expect(validateConfig(sampleConfig({ sizing: { method: 'percent', value: '150' } }), SAMPLE)).toEqual({ [SIZING_KEY]: 'percent must be between 0.01 and 100.' })
    expect(validateConfig(sampleConfig({ sizing: { method: 'kelly', value: '' } }), SAMPLE)).toEqual({ [SIZING_KEY]: 'share must be a number.' })
    expect(validateConfig(sampleConfig({ sizing: { method: 'martingale', value: '2' } }), SAMPLE)).toEqual({ [SIZING_KEY]: 'Choose a position sizing.' })
    expect(validateConfig(sampleConfig({ sizing: { method: 'fixed', value: '250.5' } }), SAMPLE)).toEqual({})
    expect(validateConfig(sampleConfig({ sizing: { method: 'fixed', value: '1.000' } }), SAMPLE)).toEqual({ [SIZING_KEY]: 'Do you mean 1000 or 1? Write 1000 or 1.00.' })
  })

  it('sends --sizing METHOD:VALUE to backtest and trading start, never to signal, and none to a bot before sizing', () => {
    const input = toInput(sampleConfig({ sizing: { method: 'kelly', value: '50' } }), SAMPLE, [])
    expect(input.sizing).toBe('kelly:50')
    expect(cmd.tradingStart(input)).toEqual(expect.arrayContaining(['--sizing', 'kelly:50']))
    expect(cmd.backtest(input, { balance: 500 }).slice(-4)).toEqual(['--sizing', 'kelly:50', '--balance', '500'])
    expect(cmd.signal(input)).not.toContain('--sizing')
    const legacy = toInput(withStrategy(sampleConfig(), LEGACY), LEGACY, [])
    expect(legacy.sizing).toBeUndefined()
    expect(cmd.tradingStart(legacy)).not.toContain('--sizing')
  })

  it('reads a fixed sizing and a risk as an amount of money, the others as a percent', () => {
    const sent = (method: string, value: string) => toInput(sampleConfig({ sizing: { method, value } }), SAMPLE, []).sizing
    expect(sent('fixed', '1000,50')).toBe('fixed:1000.5')
    expect(sent('fixed', '1,000')).toBe('fixed:1000')
    expect(sent('risk', '1,000')).toBe('risk:1000')
    expect(sent('risk', '200,50')).toBe('risk:200.5')
    expect(sent('percent', '12,5')).toBe('percent:12.5')
  })

  it('keeps the sizing when the strategy changes, and reads it back from a saved run', () => {
    const fixed = sampleConfig({ sizing: { method: 'fixed', value: '500' } })
    expect(withStrategy(fixed, MOMENTUM).sizing).toEqual({ method: 'fixed', value: '500' })
    expect(withStrategy(fixed, LEGACY).sizing).toBeNull()
    expect(configFromInput(toInput(fixed, SAMPLE, [])).sizing).toEqual({ method: 'fixed', value: '500' })
    expect(configFromInput({ strategy: 'sample', symbol: 'XAUUSD', interval: '1h', params: {} }).sizing).toBeNull()
  })

  it('asks for another sizing when the next strategy has no stop to size a risk by', () => {
    const risk = { ...sampleConfig({ sizing: { method: 'risk', value: '200' } }), strategy: STOPPED.name }
    expect(validateConfig(risk, STOPPED)[SIZING_KEY]).toBeUndefined()
    expect(validateConfig(withStrategy(risk, SAMPLE), SAMPLE)[SIZING_KEY]).toBe('Choose a position sizing.')
  })

  it('a saved setup brings its sizing; one saved before sizing keeps the current one', () => {
    const current = sampleConfig({ sizing: { method: 'fixed', value: '500' } })
    expect(applySetup(current, { strategy: 'sample', params: {}, rules: [], sizing: { method: 'kelly', value: '50' } }, SAMPLE).config.sizing).toEqual({ method: 'kelly', value: '50' })
    expect(applySetup(current, { strategy: 'sample', params: {}, rules: [] }, SAMPLE).config.sizing).toEqual({ method: 'fixed', value: '500' })
  })

  it('says a sizing in words, for the confirmation', () => {
    expect(describeSizing('percent:25', SIZING_OF(SAMPLE))).toBe('25% of the balance per position')
    expect(describeSizing('fixed:500', SIZING_OF(SAMPLE))).toBe('500 of the account’s currency per position')
    expect(describeSizing('kelly:100', SIZING_OF(SAMPLE))).toBe('Kelly: the full Kelly percent of the balance, from a backtest of this setup')
    expect(describeSizing('kelly:50', SIZING_OF(SAMPLE))).toBe('Kelly: 50% of the Kelly percent of the balance, from a backtest of this setup')
    expect(describeSizing('risk:200', SIZING_OF(STOPPED))).toBe('200 of the account’s currency lost at the strategy’s stop per position')
    expect(describeSizing(undefined, null)).toBe('50% of the balance per position (this bot cannot size otherwise)')
  })
})

const SIZING_OF = (definition: typeof SAMPLE) => definition.sizing
