import { useCommand } from '../../api/bot.ts'
import { parsed, unreadable, type Parsed } from '../../api/parse/blocks.ts'
import type { CommandResult } from '../../api/types.ts'

/**
 * Somebody who tried the demo (`visitors list --json`, Fund/DemoVisitors.cs in Beyond-Bot-Bybit). They typed the name and the e-mail
 * themselves and nobody checked either. `person`: who signs in with that e-mail already; for a visitor who became a client, their login.
 */
export type Visitor = { id: number; name: string; email: string; mayWrite: boolean; createdAt: string; lastSeenAt: string; visits: number; askedAt: string | null; promotedAt: string | null; person: string | null }

/** As many as the bot keeps (DemoVisitors.Most): whoever comes after that still gets the demo, but not on the list. */
export const MOST_VISITORS = 1000

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const str = (value: unknown) => (typeof value === 'string' && value ? value : null)

export function parseVisitors(result: CommandResult): Parsed<Visitor[]> {
  if (!Array.isArray(result.json)) return unreadable('No list of visitors in the answer.')
  return parsed(
    result.json.filter(isObject).flatMap((v) => {
      const createdAt = str(v.createdAt)
      return typeof v.id === 'number' && typeof v.name === 'string' && createdAt
        ? [{ id: v.id, name: v.name, email: str(v.email) ?? '', mayWrite: v.mayWrite === true, createdAt, lastSeenAt: str(v.lastSeenAt) ?? createdAt, visits: typeof v.visits === 'number' ? v.visits : 1, askedAt: str(v.askedAt), promotedAt: str(v.promotedAt), person: str(v.person) }]
        : []
    }),
  )
}

/** What `visitors promote --json` answers: what they sign in with, and their client. */
export const promotedAs = (result: CommandResult) =>
  isObject(result.json) && typeof result.json.login === 'string' ? { login: result.json.login, client: typeof result.json.client === 'number' ? result.json.client : null } : null

// Strangers' names and e-mails: asked again each time, never kept on the device.
export const useVisitors = () => useCommand('visitors', ['visitors', 'list', '--json'], parseVisitors, { staleTime: 10_000, refetchInterval: 60_000 })

/**
 * Who waits for the owner: whoever asked to become a client first, then the others, the latest first. `stay`: visitors who became
 * clients on this page a moment ago. They keep their line, in its place, until the owner has what to send them.
 */
export const waiting = (all: Visitor[], stay: number[] = []) =>
  all
    .filter((v) => !v.promotedAt || stay.includes(v.id))
    .sort((a, b) => Number(b.askedAt !== null) - Number(a.askedAt !== null) || (b.askedAt ?? b.lastSeenAt).localeCompare(a.askedAt ?? a.lastSeenAt))

// Letters that are not a plain letter with an accent on it, so taking accents off would lose them ("Łukasz" → "ukasz").
const LETTERS: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', þ: 'th' }
// The bot's rule for a login (AccountRegistry.EnsureValidLogin).
const SHORTEST = 3
const LONGEST = 64

const asLogin = (words: string) =>
  words
    .toLowerCase()
    .replace(/[łøđðßæœıþ]/g, (letter) => LETTERS[letter]!)
    .normalize('NFD')
    .split(/[\s.]+/)
    .map((word) => word.replace(/[^a-z0-9_-]/g, '').replace(/^[_-]+|[_-]+$/g, ''))
    .filter(Boolean)
    .join('.')
    .slice(0, LONGEST)

/**
 * A login for a visitor, for the owner to change: "Łukasz Żak" → "lukasz.zak", with a number when somebody has it. A name that
 * leaves too little (another script, two letters) gives way to the e-mail; empty when that leaves too little as well.
 */
export function suggestLogin({ name, email }: Pick<Visitor, 'name' | 'email'>, taken: string[]): string {
  const base = [name, email.split('@')[0]!.split('+')[0]!].map(asLogin).find((login) => login.length >= SHORTEST)
  if (!base) return ''
  const used = new Set(taken.map((login) => login.toLowerCase()))
  for (let n = 1; ; n++) {
    const end = n === 1 ? '' : String(n)
    const login = base.slice(0, LONGEST - end.length) + end
    if (!used.has(login)) return login
  }
}
