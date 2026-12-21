import type { CommandResult } from '../src/api/types.ts'

export type MockBot = {
  /** `connection`: the caller's accounts, one of them current; `account`: one of them for this command. Without: the one startup account. */
  run(args: string[], options?: { signal?: AbortSignal; connection?: { accounts: string[]; current: string | null }; account?: string | null }): Promise<Omit<CommandResult, 'command' | 'elapsedMs' | 'ok'>>
  /** The bot's state; `account`, `positions`, `sessions` and the like are the books of the account acted on last. */
  state: Record<string, unknown>
  /** Opens an account the fund made (clients.mjs): it counts its figures from now. */
  openAccount(login: string): void
  /** Every account's strategies. */
  everySession(): { name: string; account: string; key: string; startedAt: number; lastTick: { outcome: string; error?: string | null } | null }[]
  accountOf(login: string): { balance: number; currency: string; live: boolean; sessions: { name: string; startedAt: number }[] }
  now(): number
  advance(ms: number): void
  stop(): void
}

export function createBot(options?: {
  speed?: number
  start?: number
  seed?: number
  signedIn?: boolean
  trading?: boolean
  orderingBug?: boolean
  databaseDown?: boolean
  addDelayMs?: number
  history?: number
  ticking?: boolean
  /** The data sources (data-sources.mjs), read at each start and check; none means every account reads its own broker. */
  dataSources?: () => import('./data-sources.mjs').MockDataSources
}): MockBot
