import type { CommandResult } from '../src/api/types.ts'

/** `brokers [--json]`: a client gets the brokers the fund offers clients; staff, the owner and the API key (`person` null) every one. */
export function brokers(args: string[], person: { login: string; role: string } | null): Omit<CommandResult, 'command' | 'elapsedMs' | 'ok' | 'account' | 'connection'>
