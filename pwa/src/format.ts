/**
 * How numbers, money, times and durations look in the app. In English they follow the bot's Cli/Rendering/Format.cs
 * ("," groups thousands, "." is the decimal point, "–" means no value), so the app and the console show the same digits;
 * the other languages write them their own way.
 */
import { t, useLanguage } from './language/index.ts'
import { fmtRatio } from './language/numbers.ts'

export const DASH = '–'

const inUse = () => useLanguage.getState().language

const grouped = (value: number, minFraction: number, maxFraction: number) =>
  value.toLocaleString(inUse(), { minimumFractionDigits: minFraction, maximumFractionDigits: maxFraction })
/** German parts a number from its percent sign. */
const percent = (text: string) => (inUse() === 'de' ? `${text}\u00a0%` : `${text}%`)
/** "3 дн.", "05 хв": a unit as the language abbreviates it. English writes its own, shorter. */
const unit = (value: number, name: 'day' | 'hour' | 'minute' | 'second' | 'millisecond' | 'megabyte', options: Intl.NumberFormatOptions = {}) =>
  value.toLocaleString(inUse(), { style: 'unit', unit: name, unitDisplay: 'short', ...options })

/** "#,0.#####" */
export const fmtPrice = (value: number | null | undefined) => (value == null ? DASH : grouped(value, 0, 5))
/** "#,0.########" (quantities, volume, leverage) */
export const fmtNumber = (value: number | null | undefined) => (value == null ? DASH : grouped(value, 0, 8))
/** "#,0" */
export const fmtCount = (value: number | null | undefined) => (value == null ? DASH : grouped(Math.round(value), 0, 0))

/** `bareWhole` leaves a whole figure's zeros away, where there is little room (a chart's axis): "1,000", but "1,000.50". */
type Written = { bareWhole?: boolean }
/** A figure with two decimals, or without them (and their mark, whichever it is) when they are zeros. */
const twoDecimals = (text: string, { bareWhole = false }: Written) => (bareWhole && text.endsWith('00') ? text.slice(0, -3) : text)

/** "1,000.00 USD" (no currency: "1,000.00") */
export function fmtMoney(value: number | null | undefined, currency = '', written: Written = {}): string {
  if (value == null) return DASH
  return `${twoDecimals(grouped(value, 2, 2), written)} ${currency}`.trim()
}

/** "+15.03 USD" for a gain, "-29.14 USD" for a loss. */
export function fmtSignedMoney(value: number | null | undefined, currency = '', written: Written = {}): string {
  if (value == null) return DASH
  return value > 0 ? `+${fmtMoney(value, currency, written)}` : fmtMoney(value, currency, written)
}

/** "+1.50%" / "-2.80%" / "0.00%" */
export function fmtSignedPercent(value: number | null | undefined, written: Written = {}): string {
  if (value == null) return DASH
  const text = percent(twoDecimals(fmtRatio(value, 2), written))
  return value > 0 ? `+${text}` : text
}

export const fmtPercent = (value: number | null | undefined, digits = 2) => (value == null ? DASH : percent(fmtRatio(value, digits)))

const pad = (value: number) => String(value).padStart(2, '0')

/** "yyyy-MM-dd HH:mm" in UTC. */
export function fmtTime(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return DASH
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

/** "HH:mm:ss" in UTC. */
export function fmtClock(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return DASH
  const d = new Date(ms)
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

/** "HH:mm" in UTC. */
export const fmtHourMinute = (ms: number | null | undefined) => (ms == null ? DASH : fmtClock(ms).slice(0, 5))

/** "3d 4h", "1h 05m", "2m 05s", "12s" (absolute value, like TimeSpan.Duration()). */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return DASH
  const total = Math.abs(seconds)
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = Math.floor(total % 60)
  if (inUse() === 'en') {
    if (days >= 1) return `${days}d ${hours}h`
    if (total >= 3600) return `${hours}h ${pad(minutes)}m`
    if (total >= 60) return `${minutes}m ${pad(secs)}s`
    return `${secs}s`
  }
  const two = { minimumIntegerDigits: 2 }
  if (days >= 1) return `${unit(days, 'day')} ${unit(hours, 'hour')}`
  if (total >= 3600) return `${unit(hours, 'hour')} ${unit(minutes, 'minute', two)}`
  if (total >= 60) return `${unit(minutes, 'minute')} ${unit(secs, 'second', two)}`
  return unit(secs, 'second')
}

/** "184 ms", "1.24 s", then a duration. */
export function fmtElapsed(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return DASH
  const own = inUse() === 'en'
  if (ms < 1000) return own ? `${Math.round(ms)} ms` : unit(Math.round(ms), 'millisecond')
  if (ms < 60_000) return own ? `${fmtRatio(ms / 1000, 2)} s` : unit(ms / 1000, 'second', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return fmtDuration(ms / 1000)
}

export const fmtBytes = (bytes: number | null | undefined) => {
  if (bytes == null) return DASH
  const megabytes = bytes / 1024 / 1024
  return inUse() === 'en' ? `${fmtRatio(megabytes, 1)} MB` : unit(megabytes, 'megabyte', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

/** Up/down marker so a gain or loss is never told by colour alone. */
export const arrow = (value: number | null | undefined) => (value == null || value === 0 ? '' : value > 0 ? '▲ ' : '▼ ')

export const tone = (value: number | null | undefined): 'gain' | 'loss' | null => (value == null || value === 0 ? null : value > 0 ? 'gain' : 'loss')

/** "in 12m 05s" / "3m 10s ago" relative to now (both in ms). */
export function fmtRelative(ms: number, now = Date.now()): string {
  const seconds = (ms - now) / 1000
  return seconds >= 0 ? t`in ${fmtDuration(seconds)}` : t`${fmtDuration(seconds)} ago`
}
