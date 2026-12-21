import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import { commandQuery, useBot, type CommandData } from '../api/bot.ts'
import type { CommandFailure } from '../api/client.ts'
import { parseStrategies } from '../api/session.ts'
import type { TradingSessionState } from '../api/types.ts'

/** The reads of {@link useAccountSessions}, for an action to refresh. */
export const ACCOUNT_SESSIONS = 'strategies-of'

export type AccountSessions = { login: string; query: UseQueryResult<CommandData<TradingSessionState[]>, CommandFailure> }

/**
 * What trades on each of these accounts (`session strategies --json`, one read an account), so one that cannot be read does not
 * hide the others.
 */
export function useAccountSessions(logins: string[]): AccountSessions[] {
  const bot = useBot()
  const queries = useQueries({
    queries: logins.map((login) =>
      commandQuery(bot, ACCOUNT_SESSIONS, ['session', 'strategies', '--json'], parseStrategies, { account: login, refetchInterval: 30_000, staleTime: 10_000, persist: true }),
    ),
  })
  return logins.map((login, index) => ({ login, query: queries[index]! }))
}
