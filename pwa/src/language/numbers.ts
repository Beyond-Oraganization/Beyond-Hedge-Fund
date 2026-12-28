/**
 * Numbers as people type them, and plain figures as the app writes them. Everybody types their own country's way, whatever
 * language the app is in: "1000,50", "1.000,50", "1 000,50" and "1,000.50" are the same amount. What could be two numbers is
 * asked about, never guessed: these fields decide about money.
 */
import { useLanguage } from './index.ts'
import type { Language } from './translator.ts'

export type { Language }

/** The language numbers are read and written in when none is named. */
const inUse = (): Language => useLanguage.getState().language

/** The mark a language writes between thousands, where it could be taken for a decimal one. Polish and Ukrainian use a space. */
const THOUSANDS: Partial<Record<Language, '.' | ','>> = { en: ',', de: '.' }

/**
 * The text without what says nothing: the spaces or apostrophes between thousands, and with a plain minus. Those anywhere else
 * ("1 5") stay, so the text is no number.
 */
const plain = (typed: string) =>
  typed
    .trim()
    .replace(/^[-−–]\s*/, '-')
    .replace(/^-?[1-9]\d{0,2}(?:[\s'’]\d{3})+(?!\d)/, (thousands) => thousands.replace(/[\s'’]/g, ''))

/**
 * What an amount field understood: the amount, or why there is none. `either`: it could be both of these, so the person is
 * asked. Without a value and a problem, nothing was typed.
 */
export type Read = { value: number | null; problem: 'not a number' | 'at most two decimals' | null; either?: [thousands: number, decimal: number] }

const understood = (digits: string): Read => {
  const value = Number(digits)
  return Number.isFinite(value) ? { value, problem: null } : { value: null, problem: 'not a number' }
}

/** An amount of money, with two decimals at most. */
export function readAmount(typed: string, language: Language = inUse()): Read {
  const text = plain(typed)
  if (!text) return { value: null, problem: null }

  // "1000", or "1000," on the way to its cents.
  const whole = /^(\d+)[.,]?$/.exec(text)
  if (whole) return understood(whole[1]!)

  // "1000,50", ",5"
  const cents = /^(\d*)[.,](\d{1,2})$/.exec(text)
  if (cents) return understood(`${cents[1]}.${cents[2]}`)

  // "1,000", "1.000.000", "1.000,50": one mark between thousands, and the other one, if any, before the cents.
  const grouped = /^([1-9]\d{0,2}(?:([.,])\d{3})(?:\2\d{3})*)(?:(?!\2)[.,](\d{0,2}))?$/.exec(text)
  if (grouped) {
    const [, thousands = '', mark = '', decimals] = grouped
    const digits = thousands.replaceAll(mark, '')
    const clear = decimals !== undefined || thousands.split(mark).length > 2 || THOUSANDS[language] === mark
    return clear ? understood(`${digits}.${decimals ?? ''}`) : { value: null, problem: null, either: [Number(digits), Number(thousands.replace(mark, '.'))] }
  }
  return { value: null, problem: /^\d*[.,]\d+$/.test(text) ? 'at most two decimals' : 'not a number' }
}

/** Any other number (a spread, a percent, a size): one mark at most, and it is the decimal one. Null when it is none. */
export function readDecimal(typed: string): number | null {
  const text = plain(typed).replace(',', '.')
  const value = /^-?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN
  return Number.isFinite(value) ? value : null
}

/** A whole number (a count). Null when it is none, and for "1.000": a thousand to some and 1 to others. */
export function readWhole(typed: string): number | null {
  const value = readDecimal(typed)
  return value !== null && Number.isInteger(value) && !/[.,]\d{3}$/.test(typed.trim()) ? value : null
}

/** What a list field understood. `either`: one comma alone ("0,5") may be one number or two, so the person is asked. */
export type ReadList = { values: number[]; problem: 'not a number' | null; either?: [one: number, two: [number, number]] }

/** Between numbers: a semicolon, a space, or a comma beside a space. */
const SEPARATOR = /\s*;\s*|\s+,\s*|,\s+|\s+/

/** Several numbers: "10, 20, 30", "10 20 30", "10,20,30", "0,5; 1,5". A comma is a decimal mark only where something else separates. */
export function readList(typed: string): ReadList {
  const text = typed.trim().replace(/[\s,;]+$/, '')
  if (!text) return { values: [], problem: null }
  // Semicolons alone separate where that makes sense of every part: "1 500; 2 000".
  const bySemicolon = text.includes(';') ? text.split(';').map(readDecimal) : [null]
  if (bySemicolon.every((value) => value !== null)) return { values: bySemicolon, problem: null }
  const separated = SEPARATOR.test(text)
  const values = text.split(separated ? SEPARATOR : ',').map(readDecimal)
  if (!values.every((value) => value !== null)) return { values: [], problem: 'not a number' }
  const one = separated ? null : readDecimal(text)
  const [first, second] = values
  return one !== null && first !== undefined && second !== undefined ? { values: [], problem: null, either: [one, [first, second]] } : { values, problem: null }
}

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

/** A number to begin a field with, as somebody would type it: never "1e-7", which no field reads. */
export const asTyped = (value: number) => (String(value).includes('e') ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : String(value))
