import type { CommandResult } from '../src/api/types.ts'
import type { MockClients } from './clients.mjs'
import type { MockPeople } from './people.mjs'

type Answer = Omit<CommandResult, 'command' | 'elapsedMs' | 'ok' | 'account' | 'connection'>

export type MockVisitors = { asking(): string[]; run(args: string[]): Answer }

export function openToAnyone(args: string[]): boolean

export function createVisitors(fund: { people: MockPeople; clients: MockClients; newToken: () => string; now?: () => number }): MockVisitors
