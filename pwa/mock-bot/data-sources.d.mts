import type { CommandResult } from '../src/api/types.ts'

type Answer = Omit<CommandResult, 'command' | 'elapsedMs' | 'ok' | 'account' | 'connection'>
type Managed = { login: string; broker: string | null; mode?: string; open: boolean }
type Session = { account?: string; name: string; data?: { from: string } | null }

export type MockDataSources = {
  marketsOf(login: string | null | undefined, symbol: string): { traded: string; data: { from: string; broker: string }; warning: string | null } | null
  accountOf(login: string): Managed | null
  symbolsOf(login: string | null | undefined): { symbol: string; base: string; quote: string; instrument: string; kind: string }[]
  readersOf(login: string): string | null
  run(args: string[]): Answer
}

export function createDataSources(managed: () => Managed[], sessions?: () => Session[]): MockDataSources
