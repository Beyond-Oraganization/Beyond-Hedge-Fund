import { beforeEach, describe, expect, it } from 'vitest'
import { NO_CONDITIONS } from './conditions.ts'
import { db } from '../state/db.ts'
import { SWEEP_AXES, sweepSummary, sweepTrials } from './fixtures.ts'
import {
  candlesBetween, DEFAULT_SWEEP, estimateSeconds, estimateWords, LAST_TRIAL, loadSweeps, measuredReplay, NO_VARY, openSweep, readVary, saveSweep, sortTrials, sweepErrors, sweepJson,
  sweepRequest, timeWords, trialCount, trialsCsv, trialsMadeOf, valuesOf, type SavedSweep,
} from './sweep.ts'

const length = { name: 'length', default: 20, min: 2, max: 500, meaning: '', whole: true }
const spread = { name: 'spread', default: 3, min: 0.5, max: 50, meaning: '', whole: false }
const COUNTS = SWEEP_AXES.map(({ name, values }) => ({ name, count: values.length }))
const input = { strategy: 'sample', symbol: 'XAUUSD', interval: '1h', params: { length: 20, spread: 3, lines: 2 }, rules: ['open long on cross up below 1'], sizing: 'percent:50' }

describe('the values a parameter takes', () => {
  it('reads a list, commas or spaces between', () => {
    expect(valuesOf({ ...NO_VARY, on: true, mode: 'list', list: '10, 20 30;40' }, length)).toEqual({ values: [10, 20, 30, 40] })
  })

  it('takes decimal commas in a list, and asks when one comma could make one number or two', () => {
    const list = (typed: string, parameter = spread) => valuesOf({ ...NO_VARY, on: true, mode: 'list', list: typed }, parameter)
    expect(list('0,5, 1,5')).toEqual({ values: [0.5, 1.5] })
    expect(list('0,5; 1,5')).toEqual({ values: [0.5, 1.5] })
    expect(list('1,5')).toEqual({ error: 'One number or two? Write 1.5, or 1; 5.' })
    // Only whole numbers will do here, so it can only be two.
    expect(list('10,20', length)).toEqual({ values: [10, 20] })
    expect(list('10,20 30', length)).toEqual({ values: [10, 20, 30] })
    // But this one could be fifteen hundred.
    expect(list('1,500', length)).toEqual({ error: 'One number or two? Write 1500, or 1; 500.' })
    expect(list('1,500, 2,250', { ...length, max: 5000 })).toEqual({ error: 'Type numbers, e.g. 10, 20, 30.' })
    expect(list('1.000 2.000', length)).toEqual({ error: 'Type numbers, e.g. 10, 20, 30.' })
    expect(list('1,500; 2 250', { ...length, max: 5000 })).toEqual({ values: [1500, 2250] })
    expect(list('a, b')).toEqual({ error: 'Type numbers, e.g. 10, 20, 30.' })
    expect(list(' ')).toEqual({ error: 'Give the values, e.g. 10, 20, 30.' })
  })

  it('takes no mark between thousands in a range of whole numbers: 1.000 would silently be 1', () => {
    const range = (from: string, to: string, step: string) => valuesOf({ ...NO_VARY, on: true, from, to, step }, { ...length, max: 5000 })
    expect(range('1.000', '3.000', '1.000')).toEqual({ error: 'length takes whole numbers, written without a mark: 1000.' })
    expect(range('1000', '3 000', '1000')).toEqual({ values: [1000, 2000, 3000] })
  })

  it('steps by a decimal comma too', () => {
    expect(valuesOf({ ...NO_VARY, on: true, from: '1', to: '1,4', step: '0,2' }, spread)).toEqual({ values: [1, 1.2, 1.4] })
  })

  it('steps from one value to another, without the drift of decimals', () => {
    expect(valuesOf({ ...NO_VARY, on: true, from: '1', to: '1.4', step: '0.1' }, spread)).toEqual({ values: [1, 1.1, 1.2, 1.3, 1.4] })
    expect(valuesOf({ ...NO_VARY, on: true, from: '10', to: '35', step: '10' }, length)).toEqual({ values: [10, 20, 30] })
    // The start's decimals count too: 0.75 in steps of 0.5 is no 0.8.
    expect(valuesOf({ ...NO_VARY, on: true, from: '0.75', to: '2', step: '0.5' }, spread)).toEqual({ values: [0.75, 1.25, 1.75] })
  })

  it('refuses values the parameter does not take', () => {
    expect(valuesOf({ ...NO_VARY, on: true, mode: 'list', list: '1, 10' }, length)).toEqual({ error: 'length takes 2 to 500; 1 is outside.' })
    expect(valuesOf({ ...NO_VARY, on: true, mode: 'list', list: '10, 10.5' }, length)).toEqual({ error: 'length takes whole numbers.' })
    expect(valuesOf({ ...NO_VARY, on: true, mode: 'list', list: '10, 10' }, length)).toEqual({ error: 'A value is there twice.' })
    expect(valuesOf({ ...NO_VARY, on: true, from: '30', to: '10', step: '5' }, length)).toEqual({ error: '“To” must be at least “from”.' })
    expect(valuesOf({ ...NO_VARY, on: true, from: '10', to: '510', step: '10' }, length)).toEqual({ error: 'length takes 2 to 500; 510 is outside.' })
    expect(valuesOf({ ...NO_VARY, on: true, from: '10', to: '20', step: '2.5' }, length)).toEqual({ error: 'length takes whole numbers.' })
  })

  it('keeps the strategy’s order, and only the parameters switched on', () => {
    const vary = { spread: { ...NO_VARY, on: true, mode: 'list' as const, list: '2, 3' }, length: { ...NO_VARY, on: true, mode: 'list' as const, list: '10, 20' }, lines: NO_VARY }
    const read = readVary(vary, [length, spread, { ...length, name: 'lines' }])
    expect(read.axes()).toEqual([{ name: 'length', values: [10, 20] }, { name: 'spread', values: [2, 3] }])
    expect([read.counts, read.errors]).toEqual([[{ name: 'length', count: 2 }, { name: 'spread', count: 2 }], {}])
  })

  it('counts a range of any size without making its values', () => {
    const wide = { ...spread, max: 5_000_000 }
    const read = readVary({ spread: { ...NO_VARY, on: true, from: '1', to: '5000000', step: '0.001' } }, [wide])
    expect([read.counts, read.errors]).toEqual([[{ name: 'spread', count: 4_999_999_001 }], {}])
  })
})

describe('the sweep', () => {
  it('counts its trials, every rule set with every combination of the values', () => {
    expect(trialCount(COUNTS, 1)).toBe(12)
    expect(trialCount(COUNTS, 2)).toBe(24)
    expect(trialsMadeOf(COUNTS, 2, 3)).toBe('3 length × 2 spread × 2 lines × 2 rule sets × 3 markets')
    expect(trialsMadeOf([{ name: 'length', count: 3 }], 1, 1)).toBeNull()
  })

  it('has no limit but the numbers the engine has for its trials', () => {
    expect(sweepErrors(DEFAULT_SWEEP, [{ name: 'length', count: 499 }, { name: 'spread', count: 4_000 }], 2)).toEqual({})
    expect(sweepErrors(DEFAULT_SWEEP, [{ name: 'length', count: LAST_TRIAL }], 2).vary).toBe('That is 4,294,967,294 trials, more than the engine can number (2,147,483,647).')
    expect(sweepErrors(DEFAULT_SWEEP, [], 1).vary).toBe('Vary a parameter, or try another rule set.')
  })

  it('starts with the balance typed, whichever way its cents and thousands are marked', () => {
    const balanceOf = (balance: string) => sweepRequest({ ...DEFAULT_SWEEP, balance }, input, NO_CONDITIONS, SWEEP_AXES, [input.rules], null, 0, null).base.balance
    expect(['1000,50', '1.000,50', '1,000'].map(balanceOf)).toEqual([1000.5, 1000.5, 1000])
    expect(sweepErrors({ ...DEFAULT_SWEEP, balance: '1.000' }, COUNTS, 1)).toEqual({ balance: 'Do you mean 1000 or 1? Write 1000 or 1.00.' })
    expect(sweepErrors({ ...DEFAULT_SWEEP, balance: '' }, COUNTS, 1)).toEqual({ balance: 'The starting balance must be above 0.' })
  })

  it('asks the engine for the setup, the hold-out, the objective and the constraints', () => {
    const request = sweepRequest({ ...DEFAULT_SWEEP, holdOutPercent: 25, maxDrawdown: '20', objective: 'Sortino' }, input, { ...NO_CONDITIONS, spread: '0.3' }, SWEEP_AXES,
      [input.rules], null, 36, { x: 'length', y: 'lines' })

    expect(request).toMatchObject({
      base: { strategy: 'sample', symbol: 'XAUUSD', balance: 1000, costs: { spread: 0.3 } }, vary: SWEEP_AXES, holdOut: { sharePercent: 25 }, objective: 'Sortino',
      constraints: { minimumTrades: 30, maxDrawdownPercent: 20, profitFactorAboveOne: true }, earlierTrials: 36, heatMap: { x: 'length', y: 'lines' },
    })
    expect(request).not.toHaveProperty('ruleSets')
    expect(sweepRequest({ ...DEFAULT_SWEEP, holdOutFrom: '2025-06-01' }, input, NO_CONDITIONS, SWEEP_AXES, [['a'], ['b']], null, 0, null)).toMatchObject({ holdOut: { from: '2025-06-01' }, ruleSets: [['a'], ['b']] })
  })

  it('estimates how long it takes on this device: each market once, then the summary', () => {
    // 1,000 trials of 0.34 s shared by 6 workers, and 1.7 s for the summary.
    expect(estimateSeconds({ trials: 1000, candles: [45_000], workers: 6 })).toBe(58)
    expect(estimateSeconds({ trials: 1000, candles: [45_000, 45_000], workers: 6 })).toBe(117)
    // Two trials keep only two workers busy.
    expect(estimateSeconds({ trials: 2, candles: [450_000], workers: 6 })).toBe(3)
    expect(estimateWords(30, estimateSeconds({ trials: 30, candles: [45_000], workers: 1 }))).toBe('30 trials · about 10 s')
    expect(estimateWords(1000, 600)).toBe('1,000 trials · about 10 min')
    expect([1, 89, 90, 5400, 12_000, 86_400, 345_600].map(timeWords)).toEqual(['1 s', '89 s', '2 min', '1 h 30 min', '3 h 20 min', '24 h', '4 days'])
  })

  it('takes the pace of a sweep that ran long enough, and expects the next one to keep it', () => {
    const work = { trials: 600, candles: [90_000], workers: 6 }
    const pace = measuredReplay(work, 400)!
    expect(estimateSeconds(work, pace)).toBe(401)
    expect(measuredReplay(work, 9)).toBeNull()
  })

  it('counts only the candles between the dates', () => {
    const row = { candles: 1000, first: Date.parse('2025-01-01'), newest: Date.parse('2025-01-11') }
    expect(candlesBetween(row, '', '')).toBe(1000)
    expect(candlesBetween(row, '2025-01-06', '')).toBe(500)
    expect(candlesBetween(row, '2024-01-01', '2025-01-03')).toBe(200)
    expect(candlesBetween(row, '2026-01-01', '')).toBe(0)
    expect(candlesBetween({ ...row, first: null }, '2025-01-06', '')).toBe(1000)
  })

  it('exports every trial as CSV', () => {
    const csv = trialsCsv(sweepTrials(), SWEEP_AXES).split('\n')

    expect(csv[0]).toMatch(/^trial,length,spread,lines,ruleSet,inSample\.returnPercent,inSample\.sharpe,/)
    // The reason has a comma in it, so it is quoted.
    expect(csv[12]).toMatch(/^11,30,3,2,1,.*,false,"only 12 trades in sample, and it needs 30"$/)
    expect(csv).toHaveLength(14)
  })

  it('sorts the trials best first, in sample or in the hold-out', () => {
    expect(sortTrials(sweepTrials(), 'inSample', 'Sharpe')[0]!.index).toBe(7)
    expect(sortTrials(sweepTrials(), 'index', 'Sharpe')[0]!.index).toBe(0)
  })
})

describe('the sweeps kept on this device', () => {
  const saved = (id: string, at: number): SavedSweep => ({
    kind: 'sweep', id, at, engine: '2.14.0', strategy: 'sample', request: sweepRequest(DEFAULT_SWEEP, input, NO_CONDITIONS, SWEEP_AXES, [input.rules], null, 0, null), axes: SWEEP_AXES,
    summary: sweepSummary(), markets: [{ label: 'XAUUSD 1h', days: 420, holdOutStart: 294, trials: sweepTrials(), problems: [{ trial: 12, message: 'no "such" band' }] }],
  })
  let connection = 0
  beforeEach(() => connection++)

  it('lists them without their trials, and gives them back when one is opened', async () => {
    const id = `kept-${connection}`
    const [listed] = await saveSweep(id, saved('1', 1))
    expect(listed!.markets).toEqual([{ label: 'XAUUSD 1h', days: 420, holdOutStart: 294 }])
    expect(await openSweep(id, (await loadSweeps(id))[0]!)).toEqual(saved('1', 1))
  })

  it('opens a sweep saved before, with its trials inside, and says when the trials are gone', async () => {
    const id = `kept-${connection}`
    await db.set(`sweeps:${id}:1`, saved('1', 1))
    expect(await openSweep(id, (await loadSweeps(id))[0]!)).toEqual(saved('1', 1))
    const [listed] = await saveSweep(`${id}-gone`, saved('2', 2))
    await db.del(`sweep-trials:${id}-gone:2`)
    expect(await openSweep(`${id}-gone`, listed!)).toBeNull()
  })

  it('forgets the oldest past ten, trials and all', async () => {
    const id = `kept-${connection}`
    for (let at = 1; at <= 11; at++) await saveSweep(id, saved(String(at), at))
    expect((await loadSweeps(id)).map((sweep) => sweep.at)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(await db.prefixed(`sweep-trials:${id}:`)).toHaveLength(10)
  })

  it('exports a sweep as JSON, in pieces that make one', () => {
    const { request, axes, summary, markets } = saved('1', 1)
    const two = { ...saved('1', 1), markets: [...markets, { ...markets[0]!, label: 'EURUSD 4h', trials: [] }] }
    expect(JSON.parse(sweepJson(two).join(''))).toEqual({ request, axes, summary, markets: two.markets })
  })
})
