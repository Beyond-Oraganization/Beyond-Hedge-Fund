import { describe, expect, it } from 'vitest'
import { changeLanguage, missing } from '../language/index.ts'
import type { ExposureSummary } from '../engine/types.ts'
import { NO_CONDITIONS } from './conditions.ts'
import { deviceAnswer, scenariosAnswer, summaryAnswer } from './fixtures.ts'
import { figuresOf } from './figures.ts'
import { curveByTime, endedAbove, keep, keepScenarios, kellyShare, type DeviceRun } from './runs.ts'

const run = (answer = deviceAnswer()): DeviceRun => ({
  kind: 'device', id: '1', at: 0, input: { strategy: 'sample', symbol: 'XAUUSD', interval: '1h', params: {} }, balance: 1000, from: null, to: null, scenarios: 3, method: 'Bootstrap', result: keep(answer),
})

describe('a device backtest as the page keeps it', () => {
  it('keeps each trade’s return, how many overlapped, and the balance curve in milliseconds', () => {
    const kept = keep(deviceAnswer())

    expect(kept.tradeReturns).toEqual([0.02, -0.01])
    expect(kept.overlappingTrades).toBe(1)
    expect(kept.curve[0]).toEqual([Date.parse('2025-01-06T05:00:00Z'), 1010])
  })

  it('keeps a Monte Carlo’s summary, each scenario’s final balance, and the real history’s path and prices beside its details', () => {
    const kept = keepScenarios(deviceAnswer(), scenariosAnswer(), summaryAnswer().summary)

    expect(kept.finals).toEqual([1020.1, 1004.9, 994.98])
    expect([kept.times.length, kept.real.length, kept.real.at(-1)]).toEqual([51, 51, 1004.95])
    expect([kept.priceTimes.length, kept.realPrices]).toEqual([3, [2000, 2010, 2005]])
    expect(kept.details?.paths).toHaveLength(3)
    expect(kept.details?.prices[0]).toEqual([2000, 2020, 2030])
  })

  it('says how many scenarios ended above the start, and by which method, for runs from before 2.2.0 too', () => {
    const now = { ...run(), monteCarlo: keepScenarios(deviceAnswer(), scenariosAnswer(), summaryAnswer().summary) }
    const before = { ...run(), result: { ...keep(deviceAnswer()), monteCarlo: { paths: 1000, endedAboveStartPercent: 61.2 } } }

    expect(endedAbove(now)).toEqual({ percent: 66.66666666666667, of: 3, method: 'bootstrap' })
    expect(endedAbove(before)).toEqual({ percent: 61.2, of: 1000, method: 'trade resampling' })
    expect(endedAbove(run())).toBeNull()
  })

  it('draws one point per time, the last balance when two trades closed on the same candle', () => {
    expect(curveByTime(keep(deviceAnswer()).curve)).toEqual([{ time: Date.parse('2025-01-06T05:00:00Z'), value: 1004.95 }])
  })

  it('reads how much of Kelly a sizing asks for', () => {
    expect([kellyShare('kelly'), kellyShare('kelly:50'), kellyShare('percent:50'), kellyShare(undefined)]).toEqual([100, 50, null, null])
  })
})

describe('the analysis as the page keeps it (2.7.0 on)', () => {
  it('keeps the analysis, and the marked equity and distance below the peak as [ms, value] pairs', () => {
    const kept = keep(deviceAnswer())

    expect(kept.analysis?.returns?.sharpe).toBe(5.78)
    expect(kept.finalEquity).toBe(1004.95)
    expect(kept.equityDays?.[1]).toEqual([Date.parse('2025-01-07T00:00:00Z'), 950])
    expect(kept.underwater?.[1]).toEqual([Date.parse('2025-01-07T00:00:00Z'), -5])
    expect(kept).not.toHaveProperty('dailyEquity')
    expect(kept.analysis).not.toHaveProperty('underwater')
  })
})

describe('margin and exposure as the page keeps them (2.12.0 on)', () => {
  const leveraged = () => {
    const answer = deviceAnswer()
    answer.trades = answer.trades.map((trade, index) => ({ ...trade, exposure: [5000, 8000][index] ?? 0, margin: [500, 800][index] ?? 0 }))
    answer.analysis.exposure = { ...answer.analysis.exposure, marginLeverage: 10, maxMarginShare: 0.45 }
    return answer
  }
  const risk = (kept: DeviceRun) => Object.fromEntries(figuresOf(kept).groups.find((group) => group.title === 'Risk')!.rows)

  it('keeps the largest position: its worth and its margin', () => {
    expect(keep(leveraged()).largestPosition).toEqual({ exposure: 8000, margin: 800 })
    expect(keep(deviceAnswer()).largestPosition).toBeNull()
  })

  it('says, at a leverage, how much of the equity the margin tied up and the largest position', () => {
    const rows = risk(run(leveraged()))
    expect(rows['Margin']).toBe('at 1:10, the open positions tied up 45.0% of the equity at most')
    expect(rows['Largest position']).toBe('8,000.00 exposure = 800.00 margin')
  })

  it('says when the margin went past the equity, where a broker would have stepped in', () => {
    const answer = leveraged()
    answer.analysis.exposure = { ...answer.analysis.exposure, maxMarginShare: 1.6 }
    expect(risk(run(answer))['Margin']).toMatch(/^at 1:10, the open positions tied up 160\.0% of the equity at most: more than the equity, where brokers call margin/)
  })

  it('counts the positions a risk’s cap made smaller, and says nothing without any', () => {
    const answer = leveraged()
    answer.analysis.exposure = { ...answer.analysis.exposure, cappedOpens: 312 }
    expect(risk(run(answer))['Capped positions']).toBe('312: a position ties up at most half of the money as margin and is worth at most ten times it, so their stops lose less than the amount')
    expect(risk(run(leveraged()))).not.toHaveProperty('Capped positions')
    answer.analysis.exposure = { ...answer.analysis.exposure, marginLeverage: 1 }
    expect(risk(run(answer))['Capped positions']).toMatch(/^312: .* Without leverage that is half of the money\.$/)
  })

  it('says why a risk left openings out: more than a full budget can be the reason', () => {
    const answer = deviceAnswer()
    answer.analysis.skippedOpens = 3
    const skipped = (kept: DeviceRun) => Object.fromEntries(figuresOf(kept).groups.flatMap((group) => group.rows))['Skipped opens']
    expect(skipped(run(answer))).toBe('3 open signals found no room in the budget')
    answer.sizing = { method: 'Risk', value: 200, kelly: null }
    expect(skipped(run(answer))).toBe('3 open signals found no room, not enough money or no usable stop')
  })

  it('says nothing of margin at 1, or from an engine before 2.12.0', () => {
    expect(risk(run())).not.toHaveProperty('Margin')
    const answer = leveraged()
    answer.analysis.exposure = { ...answer.analysis.exposure, marginLeverage: 1, maxMarginShare: 1 }
    expect(risk(run(answer))).not.toHaveProperty('Margin')
  })
})

describe('the leverage a size by risk needed (nothing is cut any more)', () => {
  type Sent = Partial<ExposureSummary>
  /** A run sized by risk, as an engine that sends the new figures answers; `budgeted`: with the balance as its budget. */
  const atRisk = (exposure: Sent, { budgeted = false, skippedOpens = 0 } = {}): DeviceRun => {
    const answer = deviceAnswer({ sizing: { method: 'Risk', value: 200, kelly: null } })
    answer.analysis.skippedOpens = skippedOpens
    answer.analysis.exposure = { ...answer.analysis.exposure, marginLeverage: 1, cappedOpens: 0, unaffordableOpens: 0, leverageNeeded: 0, largestMargin: 0, ...exposure }
    return { ...run(answer), ...(budgeted ? { conditions: { ...NO_CONDITIONS, budgeted: true } } : {}) }
  }
  const rows = (kept: DeviceRun) => Object.fromEntries(figuresOf(kept).groups.flatMap((group) => group.rows))
  const NEW_ROWS = ['Leverage needed', 'Margin to have free', 'Capped positions']
  const newRows = (kept: DeviceRun) => Object.keys(rows(kept)).filter((label) => NEW_ROWS.includes(label))

  it('says how many openings a broker would refuse at the leverage given, and which the largest needed', () => {
    const shown = rows(atRisk({ marginLeverage: 10, unaffordableOpens: 1200, leverageNeeded: 40 }, { skippedOpens: 1203 }))

    expect(shown['Leverage needed']).toBe('At 1:10 a broker refuses openings that need more margin than all the money, so they are left out: 1,200. The largest opening needed 1:40.')
    // Those are not said a second time among the skipped ones.
    expect(shown['Skipped opens']).toBe('3 open signals found no room, not enough money or no usable stop')
  })

  it('says nothing of other skipped opens when the margin was why each was left out', () => {
    expect(rows(atRisk({ marginLeverage: 10, unaffordableOpens: 2, leverageNeeded: 40 }, { skippedOpens: 2 }))).not.toHaveProperty('Skipped opens')
  })

  it('says without a leverage that every opening counts, and which leverage the largest needed', () => {
    expect(rows(atRisk({ leverageNeeded: 25 }))['Leverage needed']).toBe(
      'At least 1:25 for the largest position. No leverage given, so every opening counts; a broker that gives less refuses it. Give a leverage to leave those out.',
    )
  })

  it.each([0, 1])('says nothing without a leverage when none was needed (%s)', (leverageNeeded) => {
    expect(newRows(atRisk({ leverageNeeded, largestMargin: 800 }))).toEqual([])
  })

  it('says nothing at a leverage that carried every opening', () => {
    expect(newRows(atRisk({ marginLeverage: 30, leverageNeeded: 12, largestMargin: 400 }))).toEqual([])
  })

  it('says with a budget how much margin the account has to have free for the largest position', () => {
    const shown = rows(atRisk({ marginLeverage: 10, leverageNeeded: 40, largestMargin: 2500 }, { budgeted: true }))

    expect(shown['Margin to have free']).toBe('2,500.00 at 1:10 for the largest position, more than the budget. The account has to have that much free, or the broker refuses it.')
    expect(shown).not.toHaveProperty('Leverage needed')
  })

  it('says with a budget and no leverage how many times the budget the largest position is worth', () => {
    const shown = rows(atRisk({ leverageNeeded: 3, largestMargin: 2500 }, { budgeted: true }))

    expect(shown['Margin to have free']).toBe('No leverage given. The largest position is worth 2,500.00, 2.5 times the budget: the account has to have its margin free, or the broker refuses it.')
  })

  it('names the currency the run was measured in', () => {
    const kept = atRisk({ marginLeverage: 10, largestMargin: 2500 }, { budgeted: true })
    kept.result = { ...kept.result, analysis: { ...kept.result.analysis!, currency: 'EUR' } }

    expect(rows(kept)['Margin to have free']).toMatch(/^2,500\.00 EUR at 1:10 /)
  })

  it('says nothing of a budget the largest position stays within', () => {
    expect(newRows(atRisk({ marginLeverage: 10, leverageNeeded: 40, largestMargin: 1000 }, { budgeted: true }))).toEqual([])
  })

  it('has no row for a run of an older engine, which sends none of the figures', () => {
    const answer = deviceAnswer({ sizing: { method: 'Risk', value: 200, kelly: null } })
    answer.analysis.skippedOpens = 3
    const old = { ...run(answer), conditions: { ...NO_CONDITIONS, budgeted: true, leverage: '10' } }

    expect(newRows(old)).toEqual([])
    expect(rows(old)['Skipped opens']).toBe('3 open signals found no room, not enough money or no usable stop')
  })

  it.each(['uk', 'pl', 'de'] as const)('is said in %s', async (language) => {
    const runs = () => [
      atRisk({ marginLeverage: 10, unaffordableOpens: 2, leverageNeeded: 40 }),
      atRisk({ leverageNeeded: 25 }),
      atRisk({ marginLeverage: 10, largestMargin: 2500 }, { budgeted: true }),
      atRisk({ largestMargin: 2500 }, { budgeted: true }),
    ]
    const added = () => runs().map((kept) => figuresOf(kept).groups.find((group) => group.title === 'Risk')!.rows.at(-1)!)
    const english = added()
    try {
      await changeLanguage(language)
      missing.clear()
      const said = added()

      expect([...missing]).toEqual([])
      said.forEach(([label, value], index) => {
        expect(label).not.toBe(english[index]![0])
        expect(value).not.toBe(english[index]![1])
        expect(value).not.toMatch(/\{\d/)
      })
    } finally {
      await changeLanguage('en')
    }
  })
})

describe('beta and alpha as the page keeps them', () => {
  it('keeps the figures and each day as a [market, strategy] pair', () => {
    const kept = keep(deviceAnswer())

    expect(kept.marketBeta?.beta).toBeCloseTo(0.646, 3)
    expect(kept.dayDots).toEqual([[0.01, 0.008], [-0.005, -0.002], [0.02, 0.015], [-0.01, -0.004], [0.005, 0.006]])
    expect(kept).not.toHaveProperty('dailyReturns')
  })

  it('groups them under “Against the market”, worded by direction', () => {
    const rows = Object.fromEntries(figuresOf(run(deviceAnswer())).groups.find((group) => group.title === 'Against the market')!.rows)

    expect(rows).toEqual({
      Beta: '0.65: it moved with 65% of the market’s daily move (95% between 0.59 and 0.71)',
      Alpha: '+73.64% a year, t 5.8 (95% between +48.58% and +98.70%)',
      Fit: 'R² 0.99 over 5 days',
      'In the market': '60% of days',
      'Information ratio': '52.55 a year',
      'Holding the market': '+8.90%, Sharpe 0.40, down -10.00% at most',
    })
    const short = deviceAnswer({ marketBeta: { ...deviceAnswer().marketBeta!, beta: -0.32 } })
    expect(Object.fromEntries(figuresOf(run(short)).groups.find((group) => group.title === 'Against the market')!.rows).Beta).toMatch(
      /^-0\.32: it moved against the market, by 32% of its daily move/,
    )
  })

  it('says why there are none, and asks a run saved before 2.6.0 to be run again', () => {
    const none = deviceAnswer({ marketBeta: null, marketBetaMissing: 'only 2 days to compare, and it needs at least 3', dailyReturns: [] })
    const rowsOf = (r: DeviceRun) => figuresOf(r).groups.find((group) => group.title === 'Against the market')!.rows

    expect(rowsOf(run(none))).toEqual([['Beta and alpha', 'none: only 2 days to compare, and it needs at least 3']])
    const { marketBeta: _beta, marketBetaMissing: _missing, dayDots: _dots, ...before } = keep(deviceAnswer())
    expect(rowsOf({ ...run(deviceAnswer()), result: before })).toEqual([['Beta and alpha', 'Run it again to see beta and alpha.']])
  })
})

describe('the figures of a run', () => {
  it('heads with return, Sharpe, beta, alpha and the marked drawdown, and groups the rest', () => {
    const { headline, groups } = figuresOf(run())

    expect(headline.map((figure) => figure.label)).toEqual(['Return', 'Sharpe a year', 'Beta to XAUUSD', 'Alpha a year', 'Drawdown, marked'])
    expect(groups.map((group) => group.title)).toEqual(['Result', 'Risk-adjusted', 'Against the market', 'Risk', 'Trades', 'Sizing', 'Run'])
  })

  it('heads a run saved before engine 2.7.0 with the four figures it had', () => {
    const { analysis: _analysis, ...before } = keep(deviceAnswer())
    const { headline, groups } = figuresOf({ ...run(), result: before })

    expect(headline.map((figure) => figure.label)).toEqual(['Profit / loss', 'Final balance', 'Win rate', 'Max drawdown'])
    expect(groups.map((group) => group.title)).toEqual(['Result', 'Trades', 'Risk', 'Against the market', 'Sizing', 'Run'])
  })

  it('says why this run’s Kelly cannot be used, and counts overlapping trades', () => {
    const rows = new Map(figuresOf(run()).groups.flatMap((group) => group.rows))

    expect(rows.get('Kelly of this run')).toBe('not usable: only 2 closed trades (it needs at least 20)')
    expect(rows.get('Overlapping')).toBe('1 of 2 trades were open at the same time as another')
  })

  it('names the bot’s backtest a Kelly sizing came from', () => {
    const kelly = { estimate: deviceAnswer().kelly, shareOfKelly: 50, backtestId: 7, backtestedAt: '2026-11-08T12:00:00Z', from: '2019-01-02T00:00:00Z', to: '2026-11-08T12:00:00Z' }
    const rows = new Map(figuresOf(run(deviceAnswer({ sizing: { method: 'Kelly', value: 12.5, kelly } }))).groups.flatMap((group) => group.rows))

    expect(rows.get('Kelly from')).toMatch(/^the bot’s backtest #7/)
  })
})
