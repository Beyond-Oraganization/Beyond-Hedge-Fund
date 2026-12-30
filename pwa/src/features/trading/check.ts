import { plainNumber } from '../../api/commands.ts'
import type { CommandResult, MarketIdJson, SessionData } from '../../api/types.ts'
import { t } from '../../language/index.ts'
import { readAmount } from '../../language/numbers.ts'
import { readSizing } from '../../strategy/config.ts'
import { LEVERAGE_ERROR, leverageOf } from '../../strategy/leverage.ts'
import { amountError } from '../../words.ts'

/**
 * `trading check --json` (Cli/Rendering/SizingViews.cs TradingCheckJson, bot 2.4.0): what a start would trade with, before
 * starting. `wouldStart` is false with the `refusal` a start would give; `text` says it all in a sentence.
 *
 * Bot 2.12.0 on (ADR 0010): `leverage` as asked ("broker", or a number), `effectiveLeverage` what the next position opens at,
 * its `margin` and `exposure` in `currency`, and `warnings` the start should hear (positions worth more than ten times the
 * balance), which `text` also ends with. A bot from before sends none: null and [].
 *
 * With a data source (ADR 0011), `data` is where the signals would come from and `tradedSymbol` where the orders would go; a
 * warning says when the two are not the same instrument. Null without one, and from a bot before them.
 */
export type StartCheck = {
  wouldStart: boolean
  refusal: string | null
  text: string
  room: number | null
  unchecked: string | null
  currency: string | null
  leverage: string | null
  effectiveLeverage: number | null
  margin: number | null
  exposure: number | null
  warnings: string[]
  /** The warnings with their kinds; absent from a bot before them. */
  warningDetails?: { kind: string; text: string }[]
  tradedSymbol: string | null
  data: SessionData | null
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

function readData(value: unknown): SessionData | null {
  if (!isObject(value) || !isObject(value.market) || typeof value.market.symbol !== 'string' || typeof value.market.interval !== 'string') return null
  return { from: typeof value.from === 'string' ? value.from : '', broker: typeof value.broker === 'string' ? value.broker : '', market: value.market as MarketIdJson }
}

export function readCheck(result: CommandResult): StartCheck | null {
  const json = result.json
  if (!isObject(json) || typeof json.wouldStart !== 'boolean') return null
  const budget = isObject(json.budget) ? json.budget : null
  const number = (value: unknown) => (typeof value === 'number' ? value : null)
  return {
    wouldStart: json.wouldStart,
    refusal: typeof json.refusal === 'string' ? json.refusal : null,
    text: typeof json.text === 'string' ? json.text : '',
    room: budget && typeof budget.room === 'number' ? budget.room : null,
    unchecked: typeof json.unchecked === 'string' ? json.unchecked : null,
    currency: typeof json.currency === 'string' ? json.currency : null,
    leverage: typeof json.leverage === 'string' ? json.leverage : null,
    effectiveLeverage: number(json.effectiveLeverage),
    margin: number(json.margin),
    exposure: number(json.exposure),
    warnings: Array.isArray(json.warnings) ? json.warnings.filter((warning): warning is string => typeof warning === 'string') : [],
    ...(Array.isArray(json.warningDetails) && {
      warningDetails: json.warningDetails.filter((warning): warning is { kind: string; text: string } => isObject(warning) && typeof warning.kind === 'string' && typeof warning.text === 'string'),
    }),
    tradedSymbol: typeof json.tradedSymbol === 'string' ? json.tradedSymbol : null,
    data: readData(json.data),
  }
}

/** The title a warning stands under: by its kind alone, never another kind's. A kind the app does not know gets the neutral one. */
export function warningTitle(kind: string | undefined): string {
  switch (kind) {
    case 'instrument':
    case 'price':
      return t`Signals at another price`
    case 'exposure':
      return t`Much larger than your money`
    case 'risk':
      return t`Much at stake`
    case 'margin':
      return t`Margin not named by the broker`
    case 'tooSmall':
      return t`Too small for the broker`
    case 'leverage':
      return t`Leverage for both strategies`
    case 'size':
      return t`Look at the size`
    case 'weekend':
      return t`At weekends`
    default:
      return t`Worth knowing`
  }
}

// A bot from before the kinds warned of two things only, and said which in the sentence: the size, and where the signals come
// from. That guess can go once every server runs the bot of 27 December 2026 or later.
const kindOf = (check: StartCheck, warning: string): string | undefined => {
  if (!check.warningDetails) return / in exposure: /.test(warning) ? 'exposure' : 'instrument'
  return check.warningDetails.find((detail) => detail.text === warning)?.kind
}

export type WarningGroup = { title: string; kind: string | undefined; warnings: string[] }

/** The check's warnings under their titles: each title once, in the order the bot first says a warning of it. */
export function warningGroups(check: StartCheck): WarningGroup[] {
  const groups = new Map<string, WarningGroup>()
  for (const warning of check.warnings) {
    const kind = kindOf(check, warning)
    const title = warningTitle(kind)
    const group = groups.get(title)
    if (group) group.warnings.push(warning)
    else groups.set(title, { title, kind, warnings: [warning] })
  }
  return [...groups.values()]
}

/**
 * What brings a size far above the money down. A size by risk follows the amount at the stop alone, not the leverage or a
 * budget; a Kelly size is the position’s worth, whatever the leverage.
 */
export function exposureHint(sizing: string | undefined): string {
  switch (readSizing(sizing)?.method) {
    case 'risk':
      return t`It starts anyway: the bot warns and never refuses. A smaller amount at the stop brings it down.`
    case 'kelly':
      return t`It starts anyway: the bot warns and never refuses. A smaller sizing or a budget brings it down.`
    default:
      return t`It starts anyway: the bot warns and never refuses. A smaller sizing, a budget or a lower leverage brings it down.`
  }
}

/** The check's text without its warnings, for a screen that shows them apart: the bot ends the text with "⚠ <warning>" each. */
export const textWithoutWarnings = (check: StartCheck) => check.warnings.reduce((text, warning) => text.replace(`⚠ ${warning}`, ''), check.text).replace(/\s{2,}/g, ' ').trim()

/**
 * A session's leverage as typed: empty or "broker" leaves `--leverage` out, so the bot takes the broker's (its default, and
 * the only way for a bot from before 2.12.0); a number from 1 to 1000 ("10", "1:10") caps it.
 */
export function readLeverage(text: string): { arg: string | null; error: string | null } {
  const trimmed = text.trim()
  if (!trimmed || /^broker('s|’s)?$/i.test(trimmed)) return { arg: null, error: null }
  const value = leverageOf(trimmed)
  return value == null ? { arg: null, error: `“broker”, or ${LEVERAGE_ERROR.charAt(0).toLowerCase()}${LEVERAGE_ERROR.slice(1)}` } : { arg: plainNumber(value), error: null }
}

/** A budget as typed: an amount above 0 ("4,000", "4000.50" and "4000,50" are fine), or why not; empty means none. */
export function readBudget(text: string): { amount: number | null; error: string | null } {
  const error = text.trim() ? amountError(text, 'An amount above 0, in the account’s currency, e.g. 4000.') : null
  return { amount: error ? null : readAmount(text).value, error }
}
