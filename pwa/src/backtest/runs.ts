import type { StrategyInput } from '../api/commands.ts'
import type { ConditionsForm } from './conditions.ts'
import type { BacktestReport } from '../api/parse/strategies.ts'
import type { BacktestAnalysis, DeviceBacktest, DeviceScenarios, MarketBeta, PathMethod, ScenarioSummary } from '../engine/types.ts'
import { t } from '../language/index.ts'

/** A Monte Carlo from before 2.2.0, which resampled the backtest's own trades: runs saved then still hold one. */
export type TradeResampling = { paths: number; endedAboveStartPercent: number }

/**
 * A device backtest as the page keeps it: the engine's answer, with the trades reduced to their returns (what the
 * returns chart needs), the balance curve to [time in ms, balance] pairs and the daily returns to [market, strategy]
 * pairs, so saved runs stay small.
 */
export type DeviceResult = Omit<
  DeviceBacktest,
  'trades' | 'equityCurve' | 'realScenario' | 'pointTimes' | 'priceTimes' | 'prices' | 'marketBeta' | 'marketBetaMissing' | 'dailyReturns' | 'finalEquity' | 'analysis' | 'dailyEquity'
> & {
  tradeReturns: number[]
  overlappingTrades: number
  curve: [number, number][]
  /** Only in runs saved from 2.6.0 on. */
  marketBeta?: MarketBeta | null
  marketBetaMissing?: string | null
  /** Each day's [market return, strategy return], as fractions; only in runs saved from 2.6.0 on. */
  dayDots?: [number, number][]
  /** Only in runs saved before 2.2.0. */
  monteCarlo?: TradeResampling | null
  /** Only in runs saved from 2.7.0 on: the final equity with open positions, and the analysis without its daily series. */
  finalEquity?: number
  analysis?: Omit<BacktestAnalysis, 'underwater'>
  /** Each day's [time in ms, equity marked at its close]; from 2.7.0 on. */
  equityDays?: [number, number][]
  /** Each day's [time in ms, percent below the peak]; from 2.7.0 on. */
  underwater?: [number, number][]
  /** The closed trade worth the most when it opened, and the margin it tied up; from 2.12.0 on, null without trades. */
  largestPosition?: { exposure: number; margin: number } | null
}

/** What a Monte Carlo keeps beyond its summary: every scenario's balance path, and the price paths drawn. */
export type ScenarioDetails = {
  /** Every scenario's balance at the 51 times. */
  paths: number[][]
  /** The closes of scenarios 0 to 19 at the price times. */
  prices: number[][]
}

/** A Monte Carlo over alternative price histories, as the page keeps it. */
export type KeptScenarios = {
  method: PathMethod
  seed: number
  meanBlockLength: number | null
  drift: number | null
  volatility: number | null
  summary: ScenarioSummary
  /** The 51 times of the balance paths, in milliseconds. */
  times: number[]
  /** The real history's balance at those times. */
  real: number[]
  /** Every scenario's final balance, in scenario order. */
  finals: number[]
  /** The candles of the price-paths chart (ms), and the real closes at them. */
  priceTimes: number[]
  realPrices: number[]
  /** Null when not loaded: a browser saves only the summary; the desktop app saves these apart from the run. */
  details: ScenarioDetails | null
}

export type DeviceRun = {
  kind: 'device'
  id: string
  at: number
  input: StrategyInput
  balance: number
  from: number | null
  to: number | null
  /** The scenarios asked for (0 for none) and how they were made; absent in runs saved before 2.2.0. */
  scenarios?: number
  method?: PathMethod
  result: DeviceResult
  monteCarlo?: KeptScenarios | null
  /** The costs, fill, budget and currency it ran with, as typed (engine 2.8.0 on); absent for a run without any. */
  conditions?: ConditionsForm
  /** What the bot's Kelly answer said about weekends missing from the history it sizes from (bot 2.16.0). */
  kellyNote?: string
}

/** A run from before backtests moved to the device: the bot's printed report, and the curve its extra backtests drew. */
export type LegacyRun = { id: string; at: number; input: StrategyInput; balance: number; report: BacktestReport; curve: { time: number; balance: number }[] | null }

export type SavedRun = DeviceRun | LegacyRun

export const isDeviceRun = (run: SavedRun): run is DeviceRun => 'kind' in run && run.kind === 'device'

/** What the engine and the bot's Kelly said the run cannot show about weekends. */
export const weekendNotes = (run: DeviceRun): string[] => [...new Set([run.result.weekendsNote, run.kellyNote].filter((note): note is string => Boolean(note)))]

/** The run's weekend choice in words; '' for a market that had none, or a run from before there was one. */
export function weekendWords(input: { weekends?: boolean }): string {
  if (input.weekends == null) return ''
  return input.weekends ? t`weekends on` : t`weekends off`
}

/** The conditions a run had, with its weekend choice: the engine names it only where it differs from what the market's name says. */
export function conditionsOf(run: DeviceRun): string {
  const engine = run.result.analysis?.conditions ?? ''
  return /\bweekends (on|off)\b/.test(engine) ? engine : [engine, weekendWords(run.input)].filter(Boolean).join(', ')
}

export const METHOD_NAMES: Record<PathMethod, string> = { Bootstrap: 'bootstrap', BrownianMotion: 'Brownian motion' }

/** The engine's answer as the page keeps it. */
export function keep(answer: DeviceBacktest): DeviceResult {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { trades, equityCurve, realScenario, pointTimes, priceTimes, prices, dailyReturns, dailyEquity, analysis, ...rest } = answer
  const { underwater, ...measured } = analysis
  return {
    ...rest,
    analysis: measured,
    equityDays: dailyEquity.map((day) => [dayTime(day.day), day.equity]),
    underwater: underwater.map((point) => [dayTime(point.day), point.percent]),
    tradeReturns: trades.map((trade) => trade.return),
    overlappingTrades: trades.filter((trade) => trade.overlapped).length,
    curve: equityCurve.map((point) => [Date.parse(point.time), point.balance]),
    dayDots: dailyReturns.map((day) => [day.asset, day.strategy]),
    largestPosition: largestPosition(trades),
  }
}

/** The trade worth the most when it opened (engine 2.12.0 on); null without trades, or from an engine that does not say. */
function largestPosition(trades: DeviceBacktest['trades']): DeviceResult['largestPosition'] {
  let largest: { exposure: number; margin: number } | null = null
  for (const trade of trades)
    if (trade.exposure != null && trade.margin != null && (largest == null || trade.exposure > largest.exposure)) largest = { exposure: trade.exposure, margin: trade.margin }
  return largest
}

/** A day the engine writes as "2025-01-06", in milliseconds (its UTC midnight). */
export const dayTime = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** The Monte Carlo as the page keeps it: the real backtest's answer, the scenarios' and their summary. */
export function keepScenarios(real: DeviceBacktest, scenarios: DeviceScenarios, summary: ScenarioSummary): KeptScenarios {
  return {
    method: scenarios.method,
    seed: scenarios.seed,
    meanBlockLength: scenarios.meanBlockLength,
    drift: scenarios.drift,
    volatility: scenarios.volatility,
    summary,
    times: real.pointTimes.map((time) => Date.parse(time)),
    real: real.realScenario.points,
    finals: scenarios.results.map((result) => result.finalBalance),
    priceTimes: real.priceTimes.map((time) => Date.parse(time)),
    realPrices: real.prices,
    details: { paths: scenarios.results.map((result) => result.points), prices: scenarios.prices.map((path) => path.closes) },
  }
}

/** The ended-above-start share of a run's Monte Carlo, whichever method made it; null without one. */
export function endedAbove(run: SavedRun): { percent: number; of: number; method: string } | null {
  if (!isDeviceRun(run)) return null
  if (run.monteCarlo) return { percent: run.monteCarlo.summary.endedAboveStartPercent, of: run.monteCarlo.summary.scenarios, method: METHOD_NAMES[run.monteCarlo.method] }
  return run.result.monteCarlo ? { percent: run.result.monteCarlo.endedAboveStartPercent, of: run.result.monteCarlo.paths, method: 'trade resampling' } : null
}

/** How much of Kelly a sizing asks for: `kelly` is 100, `kelly:50` is 50; null for the other methods. */
export function kellyShare(sizing: string | undefined): number | null {
  const match = /^\s*kelly\s*(?::\s*([\d.]+))?\s*$/i.exec(sizing ?? '')
  return match ? Number(match[1] ?? 100) : null
}

/**
 * The balance after each closed trade, for a time chart: one point per time, the last balance when several trades
 * closed on the same candle (a time chart needs strictly increasing times).
 */
export function curveByTime(curve: [number, number][]): { time: number; value: number }[] {
  const points: { time: number; value: number }[] = []
  for (const [time, value] of curve) {
    if (points.length && points.at(-1)!.time === time) points[points.length - 1] = { time, value }
    else points.push({ time, value })
  }
  return points
}
