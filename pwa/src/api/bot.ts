import { QueryClient, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query'
import { useCallback, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { useActive, useConnections, type Connection, type NewSignIn } from '../state/connections.ts'
import { db } from '../state/db.ts'
import { useLogs } from '../state/logs.ts'
import { answered, CommandFailure, type Answered, type Outcome } from './client.ts'
import { CommandQueue, type Busy, type Priority } from './queue.ts'
import type { Parsed } from './parse/blocks.ts'
import type { CommandResult } from './types.ts'
import { t } from '../language/index.ts'

export const queryClient = new QueryClient({
  defaultOptions: {
    // Nothing is retried on its own: the bot is one queue shared by every client, and actions must never repeat.
    queries: { retry: false, staleTime: 2000, gcTime: 30 * 60_000, networkMode: 'always', refetchOnWindowFocus: true },
    mutations: { retry: false, networkMode: 'always' },
  },
})

/**
 * What the app knows about a bot's reachability, from every answer it got. `account` is the trading account commands act on
 * unless they name another (null when this device's connection holds none).
 */
export type BotHealth = { signedOut: boolean; unauthorized: boolean; unreachable: boolean; lastOkAt: number | null; account: string | null }
const healthy: BotHealth = { signedOut: false, unauthorized: false, unreachable: false, lastOkAt: null, account: null }

type Report = { kind: Outcome['kind']; command: string; account: string | null; picked?: boolean }

export const useHealth = create<{ byId: Record<string, BotHealth>; report: (id: string, report: Report) => void }>((set, get) => ({
  byId: {},
  report(id, { kind, command, account, picked = false }) {
    const now = get().byId[id] ?? healthy
    const next: BotHealth = { ...now }
    // A bot from before accounts never names one; then only the commands below tell.
    if (account) {
      if (!picked) next.account = account
      next.signedOut = false
    }
    if (kind === 'expired') {
      next.signedOut = true
      next.account = null
    }
    if (kind === 'unreachable') next.unreachable = true
    else if (kind !== 'cancelled') next.unreachable = false
    if (kind === 'unauthorized') next.unauthorized = true
    else if (kind !== 'unreachable' && kind !== 'cancelled') next.unauthorized = false
    if (kind === 'signedOut') next.signedOut = true
    if (kind === 'ok' && /^(session|balance|positions|login|credentials|signal|trading|orders place|orders close|market add|market sync)\b/.test(command)) next.signedOut = false
    if (kind === 'ok' || kind === 'failed' || kind === 'usage' || kind === 'signedOut' || kind === 'expired' || kind === 'forbidden') next.lastOkAt = Date.now()
    if (JSON.stringify(next) !== JSON.stringify(now)) set({ byId: { ...get().byId, [id]: next } })
  },
}))

const queues = new Map<string, CommandQueue>()

/**
 * The bot no longer knows a token. A person with a fast way back is asked for it at once (auth/WelcomeBack.tsx), so it is
 * forgotten; everyone else keeps seeing what they had, under "Your sign-in has ended".
 */
export function tokenRefused(id: string, token: string) {
  const { connections, forgetToken } = useConnections.getState()
  if (connections.find((c) => c.id === id)?.quick) void forgetToken(id, token)
}

/** One queue per bot, so the device never sends two commands to it at once. */
export function queueFor(id: string): CommandQueue {
  let queue = queues.get(id)
  if (!queue) {
    let sent: string | null = null
    queue = new CommandQueue(() => {
      const state = useConnections.getState()
      const connection = state.connections.find((c) => c.id === id)
      const key = state.keys[id]
      sent = key ?? null
      return connection && key
        ? connection.person
          ? { url: connection.url, key, person: true }
          : { url: connection.url, key, connection: state.tokens[id] ?? null }
        : null
    })
    queue.onFinished((finished) => {
      if (finished.connection) void useConnections.getState().setToken(id, finished.connection)
      else if (finished.outcome === 'expired') void useConnections.getState().setToken(id, null)
      if (finished.outcome === 'unauthorized' && sent) tokenRefused(id, sent)
      useHealth.getState().report(id, { kind: finished.outcome, command: finished.command, account: finished.account, picked: finished.picked })
      // Successful background polls would bury everything else; failures and actions are kept.
      if (finished.priority !== 'poll' || finished.outcome !== 'ok') useLogs.getState().addActivity(id, finished)
    })
    queues.set(id, queue)
  }
  return queue
}

/**
 * Signs a person in on this device, then has everything asked again as them. The same person keeps their connection (`addPerson`),
 * and with it what an ended sign-in left in memory: the refusal behind "Your sign-in has ended", failed reads, and the "no
 * strategies" it was answered (engine/usePack.ts keeps that one for good). Every read of a connection has its id second in its key.
 */
export async function signInPerson(signIn: NewSignIn): Promise<Connection> {
  const connection = await useConnections.getState().addPerson(signIn)
  useHealth.getState().report(connection.id, { kind: 'ok', command: 'signin', account: null })
  void queryClient.resetQueries({ predicate: (query) => query.queryKey[1] === connection.id })
  return connection
}

export function useBot() {
  const { connection, key } = useActive()
  const queue = connection ? queueFor(connection.id) : null
  return { connection, key, queue, ready: Boolean(connection && key) }
}

const idle = () => () => {}
const nothing = () => null

/** What the bot is running for this device right now, for the busy bar and the connection chip. */
export function useBusy(): Busy | null {
  const { queue } = useBot()
  return useSyncExternalStore(queue?.subscribe ?? idle, queue?.busy ?? nothing, nothing)
}

export function useBotHealth(): BotHealth {
  const { connection } = useBot()
  return useHealth((state) => (connection ? (state.byId[connection.id] ?? healthy) : healthy))
}

export type CommandData<T> = { result: CommandResult; parsed: Parsed<T>; at: number; roundTripMs: number }

// An accepted exit code still needs an answer without an error (status exits 1 when the database is down).
const ok = (outcome: Outcome, accept: number[]): outcome is Answered =>
  outcome.kind === 'ok' || (answered(outcome) && accept.includes(outcome.result.exitCode) && !outcome.result.error)

export const queryKey = (connectionId: string | undefined, name: string, args: string[], account: string | null = null): unknown[] =>
  ['bot', connectionId ?? 'none', name, ...args, ...(account ? [{ account }] : [])]

type ReadOptions = {
  priority?: Priority
  refetchInterval?: number | false
  enabled?: boolean
  accept?: number[]
  persist?: boolean
  staleTime?: number
  fallback?: { args: string[]; when: (outcome: Outcome) => boolean }
  /** One of the connection's accounts for this read only (X-BeyondBot-Account); part of the cache key. */
  account?: string | null
}

/**
 * A read from the bot, cached per bot and, when `account` names one, per account. The answer is read with `parse`; when that
 * fails the screen shows the answer as the bot printed it. `accept` lists exit codes that still carry a usable answer (status
 * exits 1 when the database is down). `persist` keeps the last answer on the device for starting offline. `fallback` runs
 * other arguments when the first answer says so (an older bot that does not know an option).
 */
export const useCommand = <T>(name: string, args: string[] | null, parse: (result: CommandResult) => Parsed<T>, options: ReadOptions = {}) =>
  useQuery(commandQuery(useBot(), name, args, parse, options))

/** The query behind {@link useCommand}, for a screen that reads the same of several accounts at once (`useQueries`). */
export function commandQuery<T>(
  { connection, queue, ready }: ReturnType<typeof useBot>,
  name: string,
  args: string[] | null,
  parse: (result: CommandResult) => Parsed<T>,
  options: ReadOptions = {},
): UseQueryOptions<CommandData<T>, CommandFailure> {
  const account = options.account ?? null
  return {
    queryKey: queryKey(connection?.id, name, args ?? [], account),
    enabled: ready && args !== null && (options.enabled ?? true),
    refetchInterval: options.refetchInterval,
    staleTime: options.staleTime ?? 2000,
    queryFn: async ({ signal }) => {
      let outcome = await queue!.run(args!, { priority: options.priority ?? 'view', signal, account })
      if (options.fallback?.when(outcome)) outcome = await queue!.run(options.fallback.args, { priority: options.priority ?? 'view', signal, account })
      if (!ok(outcome, options.accept ?? [])) {
        if (connection && unreachable(outcome)) void queryClient.invalidateQueries({ queryKey: ['bot', connection.id, 'me'] })
        throw new CommandFailure(outcome)
      }
      const data: CommandData<T> = { result: outcome.result, parsed: parse(outcome.result), at: Date.now(), roundTripMs: outcome.roundTripMs }
      if (options.persist && connection) void rememberAnswer(connection.id, name, args!, data, reachKey(connection), account)
      return data
    },
  }
}

/** An answer kept on this device, already read, with the app version and the person's reach it was read under. */
type RememberedAnswer = { key: unknown[]; data: CommandData<unknown>; appVersion?: string; reach?: string | null }

/**
 * The accounts a person's sign-in reached when an answer was read, as one key (`me --json`'s `accounts`, kept on the
 * connection). Null for a connection with the API key, and before the first `me` was read.
 */
export const reachKey = (connection: { person?: { reach?: string[] } } | null | undefined): string | null => connection?.person?.reach?.join(',') ?? null

/**
 * A refusal that says the account asked for is not the person's (any more): the fund may have just unlinked it.
 */
export function unreachable(outcome: Outcome): boolean {
  if (!answered(outcome) || outcome.kind === 'ok') return false
  const error = outcome.result.error
  if (error?.code) return error.code === 'account-not-yours'
  // A bot from before error codes says it in a sentence. This can go once every server runs the bot of 27 December 2026 or later.
  return /You cannot reach the account|is not one of your accounts/.test(error?.message ?? '')
}

/** Keeps a bot's answer on this device for starting offline, under the person's reach of the moment; each account's own apart. */
export function rememberAnswer<T>(connectionId: string, name: string, args: string[], data: CommandData<T>, reach: string | null = null, account: string | null = null): Promise<void> {
  const remembered: RememberedAnswer = { key: queryKey(connectionId, name, args, account), data, appVersion: __APP_VERSION__, reach }
  return db.set(`cache:${connectionId}:${name}${account ? `@${account}` : ''}`, remembered)
}

/**
 * Puts the answers this device remembered for a bot back in the cache (shown under "as of …" when offline). Only
 * those read by this app version come back: an older one read them without the fields it did not know yet (the
 * strategy catalog's position sizing), and putting them back would hide those fields until the next refresh. For a
 * person, only those read under their current reach: an answer about an account the fund has since unlinked stays out.
 */
export async function restoreCache(connectionId: string, reach: string | null = null) {
  for (const [, saved] of await db.prefixed<RememberedAnswer>(`cache:${connectionId}:`)) {
    if (saved.appVersion !== __APP_VERSION__) continue
    if (reach !== null && (saved.reach ?? null) !== reach) continue
    if (!queryClient.getQueryData(saved.key)) queryClient.setQueryData(saved.key, saved.data, { updatedAt: saved.data.at })
  }
}

/**
 * Reads from the bot for work this device does with the answer (candle pages, the Kelly basis): ahead of the
 * screens' reads like an action, but it changes nothing on the bot, so nothing is refreshed after it. It throws a
 * CommandFailure carrying the bot's message and hint, and never retries. `account`: one of the connection's, for this read.
 */
export function useRead() {
  const { connection, queue } = useBot()
  return useCallback(
    async (args: string[], signal?: AbortSignal, account: string | null = null): Promise<CommandResult> => {
      if (!queue || !connection) throw new CommandFailure({ kind: 'unreachable', reason: t`No bot is connected.` })
      const outcome = await queue.run(args, { priority: 'interactive', signal, account })
      if (!ok(outcome, [])) throw new CommandFailure(outcome)
      return outcome.result
    },
    [connection, queue],
  )
}

/**
 * Runs an action (orders, trading, markets, logins) ahead of every read, then refreshes what it changed. It
 * throws a CommandFailure carrying the bot's message and hint. It never retries.
 */
export function useAction() {
  const { connection, queue } = useBot()
  const client = useQueryClient()
  return useCallback(
    async (args: string[], options: { invalidate?: string[]; accept?: number[]; signal?: AbortSignal; account?: string | null } = {}): Promise<CommandResult> => {
      if (!queue || !connection) throw new CommandFailure({ kind: 'unreachable', reason: t`No bot is connected.` })
      const outcome = await queue.run(args, { priority: 'interactive', signal: options.signal, share: false, account: options.account ?? null })
      if (!ok(outcome, options.accept ?? [])) throw new CommandFailure(outcome)
      // Every account change shows on the accounts list, the status and the session.
      for (const name of new Set(['session', 'accounts', 'status', ...(options.invalidate ?? [])])) void client.invalidateQueries({ queryKey: ['bot', connection.id, name] })
      return outcome.result
    },
    [client, connection, queue],
  )
}
