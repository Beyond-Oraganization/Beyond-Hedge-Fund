import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { queryClient, queueFor, signInPerson } from '../api/bot.ts'
import { answered, CommandFailure, explain, runCommand, type Outcome } from '../api/client.ts'
import type { Connection, PersonRole } from '../state/connections.ts'
import { useSettings } from '../state/settings.ts'
import { canKeepPasskey, type PasskeyQuestion } from './passkey.ts'
import { deviceName } from './words.ts'

/** What `signin --json` answers (Cli/Commands/PeopleCommands.cs SignInJson in Beyond-Bot-Bybit). */
export type SignInJson = {
  status: 'newPasswordRequired' | 'codeSetup' | 'codeRequired' | 'signedIn' | 'challenge'
  secret?: string
  link?: string
  token?: string
  person?: { login: string; name: string; role: PersonRole; device: string | null; trusted?: boolean }
  challenge?: Challenge
}

/** A question for this device's key. It works once, for five minutes. */
export type Challenge = { id: string; endsAt: string; passkey: PasskeyQuestion }

/** A question is asked anew after this long, so one is always ready when the person presses the button. */
const RENEW = 4 * 60_000

const ready = { staleTime: RENEW, refetchInterval: RENEW, gcTime: RENEW, retry: false } as const

/** A question to come back to the server at `url` with. `signin` needs no sign-in, so it does not go through the bot's queue. */
export const toSignIn = (url: string) => ({
  ...ready,
  queryKey: ['challenge', url],
  queryFn: async (): Promise<Challenge> => {
    const outcome = await runCommand({ url, key: '' }, ['signin', '--start', `--app=${location.origin}`, '--json'])
    const challenge = outcome.kind === 'ok' ? (outcome.result.json as SignInJson | null)?.challenge : null
    if (!challenge) throw new CommandFailure(outcome)
    return challenge
  },
})

/** A question to add this device with. `code`: from the code app, which the bot wants when the sign-in is not a new one. */
export const toAdd = (connectionId: string, code: string | null = null) => ({
  ...ready,
  queryKey: ['challenge', connectionId, 'add'],
  queryFn: async (): Promise<Challenge> => {
    const outcome = await queueFor(connectionId).run(['keys', 'options', `--app=${location.origin}`, ...(code ? [`--code=${code}`] : []), '--json'], { share: false })
    const challenge = outcome.kind === 'ok' ? (outcome.result.json as Challenge | null) : null
    if (!challenge?.passkey) throw new CommandFailure(outcome)
    return challenge
  },
})

/**
 * A question for as long as a screen is open, `about` a server or a connection. An answer uses it up, so it goes with the screen and
 * the next one asks its own; dropped any sooner, the screen would ask the bot for another that nobody answers.
 */
export function useQuestion(question: ReturnType<typeof toSignIn> | ReturnType<typeof toAdd>, about: string, enabled = true) {
  useEffect(() => () => queryClient.removeQueries({ queryKey: ['challenge', about] }), [about])
  return useQuery({ ...question, enabled })
}

/** A bot from before keys: it does not know the command, so the app offers nothing and says nothing. */
export const tooOld = (failure: unknown) => failure instanceof CommandFailure && (failure.kind === 'usage' || failure.kind === 'forbidden')
export const needsCode = (failure: unknown) => failure instanceof CommandFailure && failure.message.includes('--code')

/** The bot no longer knows this device's passkey: removed on another device, or by a reset. */
const isGone = (outcome: Outcome) => answered(outcome) && Boolean(outcome.result.error?.message.includes("doesn't work here"))

/** Signs in with this device's answer to `challenge`. Ends like every sign-in, in `signInPerson`, and remembers the fast way. */
export async function signInWithPasskey(url: string, challenge: Challenge, answer: string, remember = true): Promise<{ connection: Connection } | { problem: string; gone: boolean }> {
  const outcome = await runCommand({ url, key: '' }, ['signin', `--challenge=${challenge.id}`, `--passkey=${answer}`, `--device=${deviceName()}`, '--json'])
  const json = outcome.kind === 'ok' ? (outcome.result.json as SignInJson | null) : null
  if (!json?.token || !json.person) return { problem: explain(outcome).message, gone: isGone(outcome) }
  return { connection: await signInPerson({ url, token: json.token, person: personOf(json.person), remember, quick: { kind: 'passkey', key: null } }) }
}

/** The person as this device keeps them. */
export const personOf = ({ login, name, role, device, trusted }: NonNullable<SignInJson['person']>) => ({ login, name, role, device, trusted: trusted === true })

/**
 * Who is offered a fast way in. The owner first: everyone once it has been tried on the owner's own phones and computers
 * (section 11 of the plan, docs/sign-in-and-demo-plan.md in Beyond-Bot-Bybit). Whoever has a key already can use and remove it.
 */
const OFFERED_TO: PersonRole[] = ['owner']
export const isOffered = (role: PersonRole) => OFFERED_TO.includes(role)

/** Whether to offer a fast way in to the person who just signed in: they may have one, this device can keep it, and it has none yet. */
export async function mayOffer(connection: Connection): Promise<boolean> {
  const { role, login } = connection.person!
  if (!isOffered(role) || connection.storage !== 'device' || connection.quick || useSettings.getState().noFastWay.includes(login)) return false
  if (!(await canKeepPasskey())) return false
  // The question itself, ready for the offer's button; a bot from before keys has none, and then nothing is offered.
  return queryClient.fetchQuery(toAdd(connection.id)).then(
    () => true,
    () => false,
  )
}

/** Where a person starts. */
export const homeOf = (role: PersonRole) => (role === 'client' ? '/home' : '/overview')
