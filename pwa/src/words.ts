import type { SessionSizing, Signal, TickOutcome, TickReport } from './api/types.ts'
import { fmtMoney, fmtNumber, fmtPercent } from './format.ts'
import { fmtRatio, fmtShort, readAmount, readDecimal, type Read, type ReadList } from './language/numbers.ts'

/** A percent as the bot writes it in sentences: at most two decimals, no trailing zeros ("50%", "8.75%"). */
const percent = (value: number | null | undefined) => (value == null ? '–' : `${fmtShort(value, 2)}%`)

const POSITION_SIDE: Record<string, string> = { Buy: 'long', Sell: 'short' }

/**
 * A signal as the console writes it (Strategies/Signal.cs): "open long", "close short", "none". A bot from before
 * position sizing wrote the share too: "open long (50% of balance)".
 */
export function signalWords(signal: Signal | null | undefined): string {
  if (!signal) return 'none'
  const side = POSITION_SIDE[signal.side] ?? signal.side.toLowerCase()
  if (signal.action === 'Open') return signal.balanceShare != null ? `open ${side} (${Math.round(signal.balanceShare * 100)}% of balance)` : `open ${side}`
  if (signal.action === 'Close') return `close ${side}`
  if (signal.action === 'CloseNewest') return 'close newest position'
  return 'none'
}

/**
 * The price levels a decision compared the candle with ("below 1 2641.80"), as the bot's tick line shows them. A bot
 * from before rules flagged none and called its one level "band".
 */
export const levelsOf = (values: { name: string; value: number; isLevel?: boolean }[] | null | undefined) =>
  (values ?? []).filter((value) => value.isLevel === true || value.name === 'band')

const OUTCOMES: Record<TickOutcome, string> = {
  Evaluated: 'evaluated',
  Preview: 'preview',
  NoNewCandle: 'no new candle',
  MarketClosed: 'market closed',
  Failed: 'failed',
}
export const outcomeWords = (outcome: TickOutcome | string) => OUTCOMES[outcome as TickOutcome] ?? outcome

/** The last signal of a session, or what its last tick did when it evaluated nothing. */
export function lastSignalWords(tick: TickReport | null | undefined): string {
  if (!tick) return '–'
  return tick.insight ? signalWords(tick.insight.signal) : outcomeWords(tick.outcome)
}

/** "1 trade", "3 trades". */
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`

/**
 * How a running session sizes its positions, as the bot says it (Cli/Rendering/SizingViews.cs): "25% of the balance per
 * position", "500.00 per position", "Kelly 17.5% of the balance per position", "200.00 lost at the stop per position". A bot
 * from before sizing sends none. A method the app does not know is named: its amount read as a percent would be wrong.
 */
export function sizingWords(sizing: SessionSizing | null | undefined): string {
  if (!sizing) return '50% of the balance per position'
  if (sizing.method === 'Fixed') return `${fmtMoney(sizing.value)} per position`
  if (sizing.kelly && sizing.kelly.shareOfKelly < 100)
    return `Kelly, ${percent(sizing.kelly.shareOfKelly)} of ${percent(sizing.kelly.estimate.percent)} = ${percent(sizing.value)} of the balance per position`
  if (sizing.kelly) return `Kelly ${percent(sizing.value)} of the balance per position`
  if (sizing.method === 'Risk') return `${fmtMoney(sizing.value)} lost at the stop per position`
  if (sizing.method === 'Percent') return `${percent(sizing.value)} of the balance per position`
  return `${sizing.method as string}: ${fmtShort(sizing.value, 2)}`
}

/** The backtest a Kelly percent came from: "backtest #7: 400 trades, win rate 45.0%, payoff 2.00"; null for other sizings. */
export function kellyBasisWords(sizing: SessionSizing | null | undefined): string | null {
  const kelly = sizing?.kelly
  if (!kelly) return null
  return `backtest #${kelly.backtestId}: ${kelly.estimate.trades} trades, win rate ${fmtPercent(kelly.estimate.winProbability * 100, 1)}, payoff ${fmtRatio(kelly.estimate.payoffRatio, 2)}`
}

/** What to ask when an amount could be two: "Do you mean 1000 or 1? Write 1000 or 1.00." */
const whichAmount = ([thousands, decimal]: NonNullable<Read['either']>) =>
  `Do you mean ${fmtShort(thousands, 0)} or ${fmtShort(decimal, 3)}? Write ${fmtShort(thousands, 0)} or ${fmtRatio(decimal, 2)}.`

/** What no more typing would make right: two amounts it could be, or too many decimals. Null for anything else. */
const unclearAmount = ({ problem, either }: Read) =>
  either ? whichAmount(either) : problem === 'at most two decimals' ? `An amount has at most two decimals, e.g. ${fmtRatio(1000.5, 2)}.` : null

/** What stands under an amount while it is typed: "= 1,000.50 EUR", or what is unclear about it. Null for nothing to say yet. */
export function amountWords(typed: string, currency = ''): string | null {
  const read = readAmount(typed)
  return read.value != null ? `= ${fmtMoney(read.value, currency)}` : unclearAmount(read)
}

/**
 * Why an amount typed cannot be used, or null when it can. `needed` says what the field takes ("The budget must be above 0."),
 * `unreadable` what to type instead of something that is no amount, where that needs its own words.
 */
export function amountError(typed: string, needed: string, unreadable = needed): string | null {
  const read = readAmount(typed)
  const below = /^[-−–]/.test(typed.trim())
  return unclearAmount(read) ?? (read.problem && !below ? unreadable : read.value != null && read.value > 0 ? null : needed)
}

/** For `amountError`, where the field's need alone would be untrue of "1000 EUR". */
export const TYPE_AN_AMOUNT = `Type an amount, e.g. ${fmtRatio(1000.5, 2)}.`

/** A client's largest budget as typed. It is one number for all their accounts, and counts on each in its own currency. */
export function limitWords(typed: string, currencies: string[]): string | null {
  const { value } = readAmount(typed)
  return value != null && currencies.length > 1 ? `= ${fmtMoney(value)} on each account, in its own currency (${currencies.join(', ')})` : amountWords(typed, currencies[0])
}

/** What any other number was taken for, only where somebody could mean or expect another: "1.000" is 1 there, "12,5" is 12.5. */
export function numberWords(typed: string): string | null {
  const value = readDecimal(typed)
  return value != null && /[,\s'’]|^-?[1-9]\d{0,2}\.\d{3}$/.test(typed.trim()) ? `= ${fmtNumber(value)}` : null
}

/** What a list field understood: "= 10, 20, 30", or whether one comma makes one number or two. Null for nothing. */
export function listWords({ values, either }: ReadList): string | null {
  const plain = (value: number) => fmtShort(value, 8)
  if (either) return `One number or two? Write ${plain(either[0])}, or ${either[1].map(plain).join('; ')}.`
  return values.length ? `= ${values.map(plain).join(', ')}` : null
}

/**
 * A sizing as the bot words it, split for a stat tile: the number large, the rest below. "50% of the balance per
 * position" → 50% / of the balance per position; "Kelly, 50% of 17.5% = 8.75% of the balance per position" → 8.75% /
 * Kelly, 50% of 17.5%, of the balance per position. Text in another shape stays whole.
 */
export function splitSizing(text: string): { value: string; sub: string } {
  const match = /^(.*?)\s*((?:of the balance )?per position)$/.exec(text)
  if (!match) return { value: text, sub: '' }
  const [, head = '', tail = ''] = match
  const at = head.lastIndexOf('= ')
  return at >= 0 ? { value: head.slice(at + 2), sub: `${head.slice(0, at).trim()}, ${tail}` } : { value: head, sub: tail }
}
