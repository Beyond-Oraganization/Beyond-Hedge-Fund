import type { CommandResult } from '../src/api/types.ts'

type Answer = Omit<CommandResult, 'command' | 'elapsedMs' | 'ok' | 'account' | 'connection'>
type Person = { login: string; name: string; email: string | null; role: 'owner' | 'staff' | 'client'; trusted?: boolean }
type Caller = { kind: 'apiKey' } | { kind: 'person'; person: Person; session: unknown; token: string }

export type MockPeople = {
  authenticate(bearer: string | null): { person: Person; session: unknown; token: string } | null
  refusal(person: Person, args: string[]): string | null
  roleOf(login: string): Person['role'] | null
  manage(args: string[], by?: string | null): Answer
  signin(args: string[]): Answer
  keys(caller: Caller, args: string[]): Answer
  endSignIns(): void
  ageSignIns(ms: number): void
  me(caller: Caller, args: string[], reach?: { accounts: string[] | null; client: number | null }): Answer
  signout(caller: Caller, args: string[]): Answer
}

export function seesStrategies(person: Person | null | undefined): boolean

export function createPeople(options?: { origins?: (origin: string) => boolean }): MockPeople
