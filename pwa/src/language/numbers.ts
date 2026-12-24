/** Plain figures as the app writes them: a ratio, a factor, a percent. Money, prices and times are format.ts's. */
export type Language = 'en' | 'uk' | 'pl' | 'de'

/** The language numbers are read and written in when none is named. */
const inUse = (): Language => 'en'

/** Rounded to so many decimals, as `toFixed` rounds: by what the computer holds (1.005 is a little less, so 1.00). */
export const roundTo = (value: number, digits: number) => Number(value.toFixed(digits))

/**
 * A plain figure (a ratio, a factor, a percent): always so many decimals, and no mark between thousands. "–" without one.
 * Rounded before it is written, because the browser's own writing rounds 1.005 the other way.
 */
export function fmtRatio(value: number | null | undefined, digits: number, language: Language = inUse()): string {
  if (value == null) return '–'
  if (!Number.isFinite(value)) return String(value)
  return roundTo(value, digits).toLocaleString(language, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })
}

/** The same without the zeros that say nothing: "17.5", "50". */
export const fmtShort = (value: number, digits: number, language: Language = inUse()) =>
  // + 0: a loss too small to show is 0, not -0.
  (roundTo(value, digits) + 0).toLocaleString(language, { maximumFractionDigits: digits, useGrouping: false })
