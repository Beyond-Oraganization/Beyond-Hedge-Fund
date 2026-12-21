import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { queryClient, tokenRefused, useBot } from '../api/bot.ts'
import { runCommand } from '../api/client.ts'
import { useConnections, type PersonRole, type SignedInPerson } from '../state/connections.ts'
import { db } from '../state/db.ts'

/** `me --json` as the app reads it (Cli/Commands/PeopleCommands.cs MeJson, in Beyond-Bot-Bybit). */
export type MeAnswer = { login: string; name: string; role: PersonRole; trusted?: boolean; accounts?: string[] | null; client?: number | null }

/** How often a person's sign-in asks the bot who they are and which accounts they reach (besides on focus). */
export const REACH_EVERY_MS = 30_000

/** The accounts in an answer, sorted; null when the bot does not say (one from before accounts were in `me`). */
export const reachOf = (me: MeAnswer): string[] | null => (Array.isArray(me.accounts) ? [...me.accounts].sort() : null)

/** True when the bot's answer reaches other accounts than the ones this device keeps for the sign-in (or it kept none yet). */
export function reachChanged(known: SignedInPerson, me: MeAnswer): boolean {
  const reach = reachOf(me)
  return reach !== null && reach.join(',') !== (known.reach ?? null)?.join(',')
}

/**
 * Forgets everything this device read for a connection but who the person is: the cached answers (screens read them again at
 * once, under the new reach) and the ones remembered for starting offline. Used when the fund linked or unlinked one of the
 * person's accounts, so no screen keeps showing an account that is not theirs any more.
 */
export async function forgetReads(connectionId: string) {
  await queryClient.resetQueries({ predicate: (query) => query.queryKey[0] === 'bot' && query.queryKey[1] === connectionId && query.queryKey[2] !== 'me' })
  await db.delPrefixed(`cache:${connectionId}:`)
}

/**
 * Keeps a person's sign-in up to date with the bot (docs/fund-features-plan.md, F4, in Beyond-Bot-Bybit): their name, role and
 * trust (an owner may have changed them), and the accounts they reach. It asks `me --json` when the sign-in opens, every half
 * minute, on focus, and whenever a read says an account is not theirs (api/bot.ts `unreachable`). When the accounts change, the
 * reads of the old ones are forgotten, so the app shows the new account at once instead of after a sign-out or a reload.
 */
export function useReachWatch() {
  const { connection, key } = useBot()
  const update = useConnections((state) => state.update)
  const person = connection?.person
  const id = person && connection ? connection.id : null
  const me = useQuery({
    queryKey: ['bot', id ?? 'none', 'me'],
    enabled: Boolean(id && key),
    refetchInterval: REACH_EVERY_MS,
    // Asked again every time the app comes to the front: a person opening their phone sees an account the fund just linked.
    refetchOnWindowFocus: 'always',
    retry: false,
    queryFn: async () => {
      const outcome = await runCommand({ url: connection!.url, key: key!, person: true }, ['me', '--json'])
      if (outcome.kind === 'unauthorized') tokenRefused(id!, key!)
      return outcome.kind === 'ok' ? ((outcome.result.json as MeAnswer | null) ?? null) : null
    },
  })

  const answer = me.data
  useEffect(() => {
    if (!answer || !id || !person) return
    const trusted = answer.trusted === true
    const moved = reachChanged(person, answer)
    if (answer.role !== person.role || answer.name !== person.name || trusted !== (person.trusted === true) || moved) {
      const reach = reachOf(answer)
      void update(id, { person: { ...person, name: answer.name, role: answer.role, trusted, ...(reach ? { reach } : {}) } })
    }
    if (moved) void forgetReads(id)
  }, [answer, id, person, update])
}
