import type { StrategyInput } from '../api/commands.ts'
import type { MarketRow } from '../api/parse/markets.ts'
import type { StrategyParameter } from '../api/parse/strategies.ts'
import type { EngineRequest, KeptTrial, MarketSweepSummary, SweepAxis, SweepObjective, SweepProblem, SweepRequest, SweepSummary, SweepVerdict } from '../engine/types.ts'
import { readAmount, readDecimal, readList, readWhole, roundTo, type ReadList } from '../language/numbers.ts'
import { fmtCount } from '../format.ts'
import { db } from '../state/db.ts'
import { amountError, listWords, TYPE_AN_AMOUNT } from '../words.ts'
import { againstRequest, conditionsRequest, readNumber, type ConditionsForm } from './conditions.ts'
import type { PreparedConversion } from './prepare.ts'

/**
 * A parameter sweep on this device (the bot's plan, Appendix A Part D; engine 2.10.0 on): one setup backtested with its
 * parameters varied, then summed up by the engine. This module is the screen's logic without React.
 */

/** A sweep runs as many trials as are asked for; this is only the highest number the engine can give one (an int). */
export const LAST_TRIAL = 2_147_483_647

/** How one parameter is varied: a list of values, or from, to and a step. Off leaves it at the setup's value. */
export type VaryForm = { on: boolean; mode: 'list' | 'range'; list: string; from: string; to: string; step: string }

export const NO_VARY: VaryForm = { on: false, mode: 'range', list: '', from: '', to: '', step: '' }

/** A sweep's own settings beside its base setup (the strategy form), its costs and its rule sets. */
export type SweepForm = {
  balance: string
  from: string
  to: string
  /** The share of the days held out, 10 to 50; ignored when `holdOutFrom` is set. */
  holdOutPercent: number
  holdOutFrom: string
  objective: SweepObjective
  minimumTrades: string
  /** The deepest fall allowed in sample, as a size (25 is −25 %); empty for none. */
  maxDrawdown: string
  /** Require gross profits above gross losses in sample, after costs. */
  profitFactor: boolean
  /** Count the trials of earlier sweeps of this setup's strategy and market in N. */
  countEarlier: boolean
}

export const DEFAULT_SWEEP: SweepForm = { balance: '1000', from: '', to: '', holdOutPercent: 30, holdOutFrom: '', objective: 'Sharpe', minimumTrades: '30', maxDrawdown: '', profitFactor: true, countEarlier: true }

export const OBJECTIVES: { value: SweepObjective; label: string }[] = [
  { value: 'Sharpe', label: 'Sharpe' },
  { value: 'Sortino', label: 'Sortino' },
  { value: 'Calmar', label: 'Calmar' },
  { value: 'AlphaT', label: 'Alpha’s t' },
]

/**
 * The values typed as a list. For a parameter that takes whole numbers a comma only separates. Where it could group thousands
 * instead ("1,500"), the person is asked, or has to write it another way: semicolons between the numbers make it clear.
 */
export function listOf(vary: VaryForm, parameter: StrategyParameter): ReadList {
  if (!parameter.whole) return readList(vary.list)
  const text = vary.list.trim()
  const [, first, second] = /^([1-9]\d{0,2}),(\d{3})$/.exec(text) ?? []
  if (first && second) return { values: [], problem: null, either: [Number(first + second), [Number(first), Number(second)]] }
  const thousands = /\.\d{3}(?!\d)/.test(text) || (/\s/.test(text) && !text.includes(';') && /(^|\D)[1-9]\d{0,2},\d{3}(?!\d)/.test(text))
  return thousands ? { values: [], problem: 'not a number' } : readList(text.replaceAll(',', ' '))
}

/** What a varied parameter takes: how many values, and the values when they are needed. A range half typed can hold millions. */
type Values = { count: number; values: () => number[] }

/** A varied parameter's values, checked against its range and whole-number rule; or what is wrong. */
function readValues(vary: VaryForm, parameter: StrategyParameter): Values | { error: string } {
  const outside = (value: number) => (value < parameter.min || value > parameter.max ? { error: `${parameter.name} takes ${parameter.min} to ${parameter.max}; ${value} is outside.` } : null)
  if (vary.mode === 'list') {
    const read = listOf(vary, parameter)
    if (read.problem) return { error: 'Type numbers, e.g. 10, 20, 30.' }
    const { values } = read
    if (!values.length) return { error: (read.either && listWords(read)) ?? 'Give the values, e.g. 10, 20, 30.' }
    const wrong = values.map(outside).find((error) => error)
    if (wrong) return wrong
    if (parameter.whole && values.some((value) => !Number.isInteger(value))) return { error: `${parameter.name} takes whole numbers.` }
    if (new Set(values).size !== values.length) return { error: 'A value is there twice.' }
    return { count: values.length, values: () => values }
  }
  const [from, to, step] = [readDecimal(vary.from), readDecimal(vary.to), readDecimal(vary.step)]
  if (from == null || to == null || step == null) return { error: 'Give from, to and a step.' }
  // "1.000" would be 1 here; a number that is no whole one is told so below.
  if (parameter.whole && [vary.from, vary.to, vary.step].some((typed) => Number.isInteger(readDecimal(typed)) && readWhole(typed) == null))
    return { error: `${parameter.name} takes whole numbers, written without a mark: 1000.` }
  if (!(step > 0)) return { error: 'The step must be above 0.' }
  if (to < from) return { error: '“To” must be at least “from”.' }
  const count = Math.floor((to - from) / step + 1e-9) + 1
  // Rounded to the decimals typed, so 0.1 steps do not drift to 0.30000000000000004.
  const decimals = Math.max(...[vary.from, vary.step].map((typed) => (typed.trim().split(/[.,]/)[1] ?? '').length))
  const at = (i: number) => roundTo(from + i * step, decimals)
  // The values only rise: when the first and the last are inside, all are.
  const wrong = outside(at(0)) ?? outside(at(count - 1))
  if (wrong) return wrong
  if (parameter.whole && !(Number.isInteger(from) && (count === 1 || Number.isInteger(step)))) return { error: `${parameter.name} takes whole numbers.` }
  return { count, values: () => Array.from({ length: count }, (_, i) => at(i)) }
}

/** The values a varied parameter takes, or what is wrong with them. */
export function valuesOf(vary: VaryForm, parameter: StrategyParameter): { values: number[] } | { error: string } {
  const read = readValues(vary, parameter)
  return 'error' in read ? read : { values: read.values() }
}

/** How many values a varied parameter takes. */
export type VaryCount = { name: string; count: number }

/** What is varied, in the strategy's order: how many values each parameter takes, the axes themselves, and what is wrong with any. */
export function readVary(vary: Record<string, VaryForm>, parameters: StrategyParameter[]): { counts: VaryCount[]; axes: () => SweepAxis[]; errors: Record<string, string> } {
  const read: { name: string; values: Values }[] = []
  const errors: Record<string, string> = {}
  for (const parameter of parameters) {
    const form = vary[parameter.name]
    if (!form?.on) continue
    const values = readValues(form, parameter)
    if ('error' in values) errors[parameter.name] = values.error
    else read.push({ name: parameter.name, values })
  }
  return {
    counts: read.map(({ name, values }) => ({ name, count: values.count })),
    axes: () => read.map(({ name, values }) => ({ name, values: values.values() })),
    errors,
  }
}

/** How many trials a market takes: every rule set with every combination of the values. */
export const trialCount = (counts: VaryCount[], ruleSets: number) => counts.reduce((trials, { count }) => trials * count, Math.max(1, ruleSets))

/** What is wrong with the sweep's own settings. */
export function sweepErrors(form: SweepForm, counts: VaryCount[], ruleSets: number): Partial<Record<keyof SweepForm | 'vary', string>> {
  const errors: Partial<Record<keyof SweepForm | 'vary', string>> = {}
  if (!counts.length && ruleSets < 2) errors.vary = 'Vary a parameter, or try another rule set.'
  const trials = trialCount(counts, ruleSets)
  if (trials > LAST_TRIAL) errors.vary = `That is ${fmtCount(trials)} trials, more than the engine can number (${fmtCount(LAST_TRIAL)}).`
  const balance = amountError(form.balance, 'The starting balance must be above 0.', TYPE_AN_AMOUNT)
  if (balance) errors.balance = balance
  if (form.from && form.to && form.from >= form.to) errors.to = 'The end must be after the start.'
  const trades = form.minimumTrades.trim() ? readWhole(form.minimumTrades) : 0
  if (trades == null || trades < 0) errors.minimumTrades = 'A whole number of trades, 0 or more.'
  const drawdown = readNumber(form.maxDrawdown)
  if (form.maxDrawdown.trim() && (drawdown == null || drawdown <= 0 || drawdown > 100)) errors.maxDrawdown = 'A percent from above 0 to 100, e.g. 25.'
  return errors
}

/** The sweep as the engine takes it, over one market. */
export function sweepRequest(
  form: SweepForm,
  input: StrategyInput,
  conditions: ConditionsForm,
  axes: SweepAxis[],
  ruleSets: string[][],
  conversion: PreparedConversion['conversion'],
  earlierTrials: number,
  heatMap: { x: string; y: string } | null,
  /** A pair's second symbol, with its candles counted. */
  against: { symbol: string; count: number } | null = null,
): SweepRequest {
  const balance = readAmount(form.balance).value ?? 1000
  const base: EngineRequest = {
    strategy: input.strategy,
    symbol: input.symbol,
    interval: input.interval,
    parameters: input.params,
    rules: input.rules,
    ...(input.weekends == null ? {} : { weekends: input.weekends }),
    sizing: input.sizing,
    balance,
    from: form.from ? `${form.from}T00:00:00` : null,
    to: form.to ? `${form.to}T00:00:00` : null,
    ...conditionsRequest({ ...conditions, currency: '' }, balance),
    ...againstRequest(conditions, against),
    ...(conversion ? { conversion } : {}),
  }
  const drawdown = readDecimal(form.maxDrawdown)
  return {
    base,
    vary: axes,
    ...(ruleSets.length > 1 ? { ruleSets } : {}),
    holdOut: form.holdOutFrom ? { from: form.holdOutFrom } : { sharePercent: form.holdOutPercent },
    objective: form.objective,
    constraints: { minimumTrades: readNumber(form.minimumTrades) ?? 30, maxDrawdownPercent: drawdown, profitFactorAboveOne: form.profitFactor },
    earlierTrials,
    heatMap,
  }
}

/** Seconds a trial takes to replay 45,000 candles in one worker (measured with engine 2.10.0), until a sweep on this device has timed its own. */
export const REPLAY_45K = 0.34

/** Seconds the summary takes for each trial of each market, in one worker: it ranks them all in 12,870 splits (measured with engine 2.14.0). */
const SUMMARY_PER_TRIAL = 0.0017

/** About how long the summary of so many trials takes, all markets together. */
export const summarySeconds = (trials: number) => trials * SUMMARY_PER_TRIAL

/** A sweep's work: the trials of each market, how many candles each market replays, and how many workers share them. */
export type SweepWork = { trials: number; candles: number[]; workers: number }

/** No more workers than trials have anything to do. */
const busy = ({ trials, workers }: SweepWork) => Math.max(1, Math.min(trials, workers))

/** About how long a sweep takes on this device: every trial replays every market's candles, shared by the workers; then the summary. */
export function estimateSeconds(work: SweepWork, replay45k = REPLAY_45K): number {
  const candles = work.candles.reduce((sum, count) => sum + count, 0)
  return Math.max(1, Math.round((work.trials * (candles / 45_000) * replay45k) / busy(work) + summarySeconds(work.trials * work.candles.length)))
}

/** The pace a sweep's trials had, as `estimateSeconds` takes it; null when they were over too soon to tell (the workers' start counts too). */
export function measuredReplay(work: SweepWork, seconds: number): number | null {
  const candles = work.candles.reduce((sum, count) => sum + count, 0)
  return seconds >= 10 && candles > 0 ? (seconds * busy(work)) / (work.trials * (candles / 45_000)) : null
}

/** How many of a market's stored candles lie between two dates ("2025-06-01"; empty for no end), taken as evenly spread. */
export function candlesBetween({ candles, first, newest }: Pick<MarketRow, 'candles' | 'first' | 'newest'>, from: string, to: string): number {
  if (first == null || newest == null || newest <= first) return candles
  const start = Math.max(first, from ? Date.parse(from) : first)
  const end = Math.min(newest, to ? Date.parse(to) : newest)
  return Math.round(candles * Math.max(0, Math.min(1, (end - start) / (newest - first))))
}

/** "25 s", "12 min", "3 h 20 min", "4 days". */
export function timeWords(seconds: number): string {
  if (seconds < 90) return `${Math.max(1, Math.round(seconds))} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 90) return `${minutes} min`
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`
  return `${fmtCount(minutes / 60 / 24)} days`
}

/** "30 trials · about 25 s". */
export const estimateWords = (trials: number, seconds: number) => `${fmtCount(trials)} ${trials === 1 ? 'trial' : 'trials'} · about ${timeWords(seconds)}`

/** What the trials are made of, when it is more than one thing: "3 length × 2 spread × 2 rule sets × 2 markets". Null otherwise. */
export function trialsMadeOf(counts: VaryCount[], ruleSets: number, markets: number): string | null {
  const parts = counts.map(({ name, count }) => `${fmtCount(count)} ${name}`)
  if (ruleSets > 1) parts.push(`${fmtCount(ruleSets)} rule sets`)
  if (markets > 1) parts.push(`${fmtCount(markets)} markets`)
  return parts.length > 1 ? parts.join(' × ') : null
}

/** Where the pace of a strategy's sweeps on this device is kept. */
const paceKey = (strategy: string) => `sweep-pace:${strategy}`

export const readPace = async (strategy: string) => (await db.get<number>(paceKey(strategy))) ?? REPLAY_45K

export const keepPace = (strategy: string, replay45k: number) => db.set(paceKey(strategy), replay45k)

/** Where the trials run so far for a strategy on a market are counted: what makes the deflated Sharpe ratio honest. */
const logKey = (connectionId: string, strategy: string, market: string) => `trial-log:${connectionId}:${strategy}:${market}`

export const readTrialLog = async (connectionId: string, strategy: string, market: string) => (await db.get<number>(logKey(connectionId, strategy, market))) ?? 0

export const addToTrialLog = async (connectionId: string, strategy: string, market: string, trials: number) =>
  db.set(logKey(connectionId, strategy, market), (await readTrialLog(connectionId, strategy, market)) + trials)

export type { KeptTrial }

type SweepMarket = { label: string; days: number; holdOutStart: number; weekends?: boolean }

/** The part of a market's sweep that grows with its trials. */
type MarketsTrials = { trials: KeptTrial[]; problems: SweepProblem[] }

type SweepOf<Market> = {
  kind: 'sweep'
  id: string
  at: number
  engine: string
  strategy: string
  request: SweepRequest
  axes: SweepAxis[]
  markets: Market[]
  summary: SweepSummary
}

/** A sweep as this device keeps it: what was asked, every market's trials, and the summary. */
export type SavedSweep = SweepOf<SweepMarket & MarketsTrials>

/** A saved sweep as the list shows it. Its trials are kept apart (100,000 of them are over 100 MB); sweeps saved before still hold them. */
export type ListedSweep = SweepOf<SweepMarket & Partial<MarketsTrials>>

/** A browser keeps the last 10 sweeps of a connection. */
export const KEPT_SWEEPS = 10

const sweepKey = (connectionId: string, id: string) => `sweeps:${connectionId}:${id}`
const trialsKey = (connectionId: string, id: string) => `sweep-trials:${connectionId}:${id}`

export async function saveSweep(connectionId: string, sweep: SavedSweep): Promise<ListedSweep[]> {
  await db.set(trialsKey(connectionId, sweep.id), sweep.markets.map(({ trials, problems }): MarketsTrials => ({ trials, problems })))
  const listed: ListedSweep = { ...sweep, markets: sweep.markets.map(({ label, days, holdOutStart, weekends }) => ({ label, days, holdOutStart, ...(weekends == null ? {} : { weekends }) })) }
  await db.set(sweepKey(connectionId, sweep.id), listed)
  const all = await loadSweeps(connectionId)
  for (const old of all.slice(0, Math.max(0, all.length - KEPT_SWEEPS))) {
    await db.del(sweepKey(connectionId, old.id))
    await db.del(trialsKey(connectionId, old.id))
  }
  return all.slice(-KEPT_SWEEPS)
}

/** The connection's sweeps without their trials, oldest first. */
export async function loadSweeps(connectionId: string): Promise<ListedSweep[]> {
  return (await db.prefixed<ListedSweep>(`sweeps:${connectionId}:`)).map(([, sweep]) => sweep).sort((a, b) => a.at - b.at)
}

/** A listed sweep with its trials; null when this device no longer has them. */
export async function openSweep(connectionId: string, sweep: ListedSweep): Promise<SavedSweep | null> {
  const kept = await db.get<MarketsTrials[]>(trialsKey(connectionId, sweep.id))
  const markets = sweep.markets.flatMap((market, i) => {
    const { trials, problems } = kept?.[i] ?? market
    return trials && problems ? [{ ...market, trials, problems }] : []
  })
  return markets.length === sweep.markets.length ? { ...sweep, markets } : null
}

export const VERDICTS: Record<SweepVerdict, { title: string; tone: 'gain' | 'warn' | 'loss' | 'mute' }> = {
  Robust: { title: 'Robust', tone: 'gain' },
  Promising: { title: 'Promising, not proven', tone: 'warn' },
  LikelyOverfitted: { title: 'Likely overfitted', tone: 'loss' },
  NoEligibleTrial: { title: 'No trial qualified', tone: 'mute' },
}

/** "depth=23 deviation=2", the values a trial varied. */
export const trialWords = (trial: KeptTrial, axes: SweepAxis[]) => axes.map((axis) => `${axis.name}=${trial.parameters[axis.name] ?? '–'}`).join(' ')

const cell = (value: string | number | boolean | null | undefined) => {
  const text = value == null ? '' : String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Every trial of a market as CSV: its values, rule set, and figures in sample and in the hold-out. */
export function trialsCsv(trials: KeptTrial[], axes: SweepAxis[]): string {
  const figures = ['returnPercent', 'sharpe', 'psr', 'sortino', 'calmar', 'maxDrawdownPercent', 'trades', 'winRate', 'profitFactor', 'beta', 'alphaT'] as const
  const header = ['trial', ...axes.map((axis) => axis.name), 'ruleSet', ...figures.map((f) => `inSample.${f}`), ...figures.map((f) => `outOfSample.${f}`), 'eligible', 'notEligibleBecause']
  const rows = trials.map((trial) => [
    trial.index,
    ...axes.map((axis) => trial.parameters[axis.name]),
    trial.ruleSet + 1,
    ...figures.map((f) => trial.inSample[f]),
    ...figures.map((f) => trial.outOfSample[f]),
    trial.eligible,
    trial.notEligibleBecause,
  ])
  return [header, ...rows].map((row) => row.map(cell).join(',')).join('\n') + '\n'
}

/** A sweep as JSON, in pieces: in one, a big sweep's would be longer than a text can be. */
export function sweepJson({ request, axes, summary, markets }: SavedSweep): string[] {
  const list = (items: unknown[]) => items.map((item, i) => `${i ? ',' : ''}\n${JSON.stringify(item)}`)
  return [
    `{"request": ${JSON.stringify(request)},\n"axes": ${JSON.stringify(axes)},\n"summary": ${JSON.stringify(summary)},\n"markets": [`,
    ...markets.flatMap(({ trials, problems, ...market }, i) => [
      `${i ? ',' : ''}\n${JSON.stringify(market).slice(0, -1)}, "trials": [`,
      ...list(trials),
      `], "problems": ${JSON.stringify(problems)}}`,
    ]),
    ']}\n',
  ]
}

/** The chosen trial of a market's summary, among its trials; null without one. */
export const chosenOf = (market: MarketSweepSummary, trials: KeptTrial[]) => (market.chosen ? (trials.find((trial) => trial.index === market.chosen!.index) ?? null) : null)

/** Trials sorted for the table: by an in-sample or hold-out figure, best first; ties by number. */
export function sortTrials(trials: KeptTrial[], by: 'inSample' | 'outOfSample' | 'index', objective: SweepObjective): KeptTrial[] {
  if (by === 'index') return [...trials].sort((a, b) => a.index - b.index)
  const value = (trial: KeptTrial) => {
    const figures = trial[by]
    const v = objective === 'Sharpe' ? figures.sharpe : objective === 'Sortino' ? figures.sortino : objective === 'Calmar' ? figures.calmar : figures.alphaT
    return v ?? Number.NEGATIVE_INFINITY
  }
  return [...trials].sort((a, b) => value(b) - value(a) || a.index - b.index)
}
