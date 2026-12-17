import type { CommandResult } from '../src/api/types.ts'

type Answer = Omit<CommandResult, 'command' | 'elapsedMs' | 'ok' | 'account' | 'connection'>

export type MockClients = {
  managed(): { login: string; managedAt: string; open: boolean; broker: string; mode: string; sessions: number }[]
  accountsOf(login: string): string[]
  reachOf(person: { login: string; role: string }): string[]
  clientOf(login: string): number | null
  get(id: number): { id: number; name: string; createdAt: string; people: string[]; accounts: string[] } | null
  run(args: string[]): Answer
  addAccount(args: string[], person: { login: string; role: string } | null): Answer
}

export function createClients(roleOf: (login: string) => string | null, now?: () => number): MockClients
