import { fmtNumber } from '../format.ts'
import { readDecimal } from '../language/numbers.ts'

/**
 * Leverage as the bot takes it (Beyond-Bot-Bybit ADR 0010, bot 2.12.0 on): exposure ÷ margin, from 1 (none) to 1:1000. A
 * percent or fixed sizing is the margin, so each position is worth that many times more; a Kelly sizing is the position's
 * worth and stays as it is.
 */
export const MAX_LEVERAGE = 1000

/** "10", "1:10" or "10x" as typed: 10; null for anything else, or outside 1 to 1000. */
export function leverageOf(text: string): number | null {
  const match = /^(?:1\s*:\s*)?(\d+(?:[.,]\d+)?)\s*[x×]?$/i.exec(text.trim())
  const value = match ? readDecimal(match[1]!) : null
  return value != null && value >= 1 && value <= MAX_LEVERAGE ? value : null
}

/** What a leverage field understood, where a comma or a mark before three digits could be read another way: "2,5" is "= 1:2.5". */
export function leverageRead(text: string): string | null {
  const value = leverageOf(text)
  return value != null && /,|\.\d{3}\b/.test(text) ? `= 1:${fmtNumber(value)}` : null
}

/** What is wrong with a leverage typed for a number: none when it is one. */
export const LEVERAGE_ERROR = `A number from 1 to ${MAX_LEVERAGE}: 10 for 1:10, 1 for none.`

/**
 * A session's leverage as `--leverage` took it ("broker", "10", "1"), in words: "the broker's", "at most 1:10", "none". Null
 * for a bot from before leverage, which sends none.
 */
export function leverageWords(leverage: string | null | undefined): string | null {
  if (leverage == null) return null
  if (leverage.toLowerCase() === 'broker') return 'the broker’s'
  const value = Number(leverage)
  if (!Number.isFinite(value) || value <= 1) return 'none'
  return `at most 1:${fmtNumber(value)}`
}
