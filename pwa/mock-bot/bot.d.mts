import type { CommandResult } from '../src/api/types.ts'

export type MockBot = {
  run(args: string[], options?: { signal?: AbortSignal }): Promise<Omit<CommandResult, 'command' | 'elapsedMs' | 'ok'>>
  state: Record<string, unknown>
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
