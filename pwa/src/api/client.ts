import { DEMO_URL } from '../state/connections.ts'
import { ExitCode, type CommandResult, type OutputBlock } from './types.ts'
import { bodyBytes, bodyFor, describe, MAX_BODY_BYTES, normalize, refusal } from './refusal.ts'
import { t } from '../language/index.ts'

/**
 * Where a bot answers, the key it wants, and this device's connection to it: the token its first login answered
 * with (Api/ApiConnections.cs), and optionally one of that connection's accounts for this command only.
 */
/**
 * Where a command goes and as whom. `key` is the bearer: the API key, or a person's token (bbp_…, see the fund's sign-in);
 * empty for the one command sent without either, `signin`. `person` says the bearer is a person's token: their 403s are the
 * fund's policy refusing, not an expired connection.
 */
export type Target = { url: string; key: string; connection?: string | null; account?: string | null; person?: boolean }

/** The request headers of a bot connection (Api/CommandApi.cs). */
export const CONNECTION_HEADER = 'X-BeyondBot-Connection'
export const ACCOUNT_HEADER = 'X-BeyondBot-Account'

/** Every way a command can end, so screens never have to inspect HTTP themselves. */
export type Outcome =
  | { kind: 'ok'; result: CommandResult; roundTripMs: number }
  | { kind: 'failed'; result: CommandResult; roundTripMs: number }
  | { kind: 'usage'; result: CommandResult; roundTripMs: number }
  | { kind: 'signedOut'; result: CommandResult; roundTripMs: number }
  /** 403: the device's connection expired (or the bot restarted), or the picked account is not on it. */
  | { kind: 'expired'; result: CommandResult; roundTripMs: number }
  /** 403 to a signed-in person: their role may not run the command, or the account is not theirs. */
  | { kind: 'forbidden'; result: CommandResult; roundTripMs: number }
  | { kind: 'cancelled' }
  | { kind: 'unauthorized' }
  | { kind: 'tooLarge' }
  | { kind: 'unreachable'; reason: string }
  | { kind: 'badResponse'; status: number; reason: string }

export type Answered = Extract<Outcome, { result: CommandResult }>
export const answered = (outcome: Outcome): outcome is Answered => 'result' in outcome

/** POST / on the bot's address; a path given in the address (behind a proxy) is kept. */
export function endpoint(url: string): string {
  const parsed = new URL(url.trim())
  if (!parsed.pathname) parsed.pathname = '/'
  parsed.hash = ''
  return parsed.toString()
}

function isBlock(value: unknown): value is OutputBlock {
  return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string'
}

/** Checks the answer's shape; the bot always sends every field (nulls included). */
export function readResult(json: unknown): CommandResult {
  const value = json as Partial<CommandResult> | null
  if (!value || typeof value !== 'object' || typeof value.exitCode !== 'number' || !Array.isArray(value.blocks))
    throw new Error(t`The answer is not a Beyond Bot command result.`)
  return {
    command: String(value.command ?? ''),
    exitCode: value.exitCode,
    ok: value.exitCode === ExitCode.Success,
    elapsedMs: Number(value.elapsedMs ?? 0),
    output: String(value.output ?? ''),
    blocks: value.blocks.filter(isBlock),
    error: value.error ? { message: String(value.error.message ?? ''), hint: value.error.hint ?? null, code: value.error.code ?? null, about: value.error.about ?? null } : null,
    json: value.json ?? null,
    account: typeof value.account === 'string' ? value.account : null,
    connection: typeof value.connection === 'string' ? value.connection : null,
  }
}

/** 429: too many requests a minute from one address that were not signed in, such as tries at a password. */
const tooMany = () => t`Too many tries from your network. Try again in a minute.`

const localResult = (args: string[], message: string, hint: string | null): CommandResult => ({
  command: describe(args),
  exitCode: ExitCode.Usage,
  ok: false,
  elapsedMs: 0,
  output: '',
  blocks: [],
  error: { message, hint },
  json: null,
  account: null,
  connection: null,
})

function classify(result: CommandResult, roundTripMs: number): Outcome {
  switch (result.exitCode) {
    case ExitCode.Success:
      return { kind: 'ok', result, roundTripMs }
    case ExitCode.Usage:
      return { kind: 'usage', result, roundTripMs }
    case ExitCode.NotSignedIn:
      return { kind: 'signedOut', result, roundTripMs }
    case ExitCode.Cancelled:
      return { kind: 'cancelled' }
    default:
      return { kind: 'failed', result, roundTripMs }
  }
}

/** What an answer that arrived means: its status, and the command's result in its body. */
function readAnswer(target: Target, argv: string[], status: number, body: unknown, roundTripMs: number): Outcome {
  if (status === 403) {
    const kind = target.person ? 'forbidden' : 'expired'
    try {
      return { kind, result: readResult(body), roundTripMs }
    } catch {
      return { kind, result: localResult(argv, target.person ? t`You may not run that.` : t`This connection has expired; sign in again.`, null), roundTripMs }
    }
  }
  if (status !== 200 && status !== 400)
    return { kind: 'badResponse', status, reason: t`The bot answered HTTP ${status}.` }
  try {
    return classify(readResult(body), roundTripMs)
  } catch (error) {
    return { kind: 'badResponse', status, reason: (error as Error).message }
  }
}

/**
 * Runs one command on the bot. Always sends `{"args": [...]}`, which keeps spaces, quotes and leading dashes
 * intact. Commands the API refuses never leave the device.
 */
export async function runCommand(target: Target, args: string[], options: { signal?: AbortSignal } = {}): Promise<Outcome> {
  const argv = normalize(args)
  const refused = refusal(argv)
  if (refused) return { kind: 'usage', result: localResult(argv, refused.message, refused.hint), roundTripMs: 0 }
  if (bodyBytes(argv) > MAX_BODY_BYTES) return { kind: 'tooLarge' }

  const started = performance.now()
  // The demo has no server: what it is asked is answered on this device, and nothing of it leaves here.
  if (target.url.startsWith(DEMO_URL)) {
    try {
      const { answerInDemo } = await import('../demo/world.ts')
      const done = await answerInDemo(target.url.slice(DEMO_URL.length), argv, { account: target.account ?? null, signal: options.signal })
      return done ? readAnswer(target, argv, done.status, done.body, performance.now() - started) : { kind: 'cancelled' }
    } catch (error) {
      return { kind: 'unreachable', reason: (error as Error).message }
    }
  }
  let response: Response
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (target.key) headers.Authorization = `Bearer ${target.key}`
    if (target.connection) headers[CONNECTION_HEADER] = target.connection
    if (target.account) headers[ACCOUNT_HEADER] = target.account
    response = await fetch(endpoint(target.url), {
      method: 'POST',
      headers,
      body: bodyFor(argv),
      signal: options.signal,
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
    })
  } catch (error) {
    if (options.signal?.aborted || (error as Error)?.name === 'AbortError') return { kind: 'cancelled' }
    return { kind: 'unreachable', reason: error instanceof Error ? error.message : String(error) }
  }

  if (response.status === 401) return { kind: 'unauthorized' }
  if (response.status === 413) return { kind: 'tooLarge' }
  if (response.status === 429) return { kind: 'badResponse', status: 429, reason: tooMany() }
  let body: unknown
  try {
    body = await response.json()
  } catch {
    if (options.signal?.aborted) return { kind: 'cancelled' }
    return { kind: 'badResponse', status: response.status, reason: t`The answer is not JSON.` }
  }
  return readAnswer(target, argv, response.status, body, performance.now() - started)
}

/** A command that did not succeed, as an Error the screens can show (message + the bot's hint). */
export class CommandFailure extends Error {
  readonly outcome: Outcome
  readonly hint: string | null
  constructor(outcome: Outcome) {
    const { message, hint } = explain(outcome)
    super(message)
    this.name = 'CommandFailure'
    this.outcome = outcome
    this.hint = hint
  }
  get kind() {
    return this.outcome.kind
  }
  /** The bot's code for what failed; null for the app's own failures and from a bot before codes. */
  get code(): string | null {
    return errorOf(this.outcome)?.code ?? null
  }
  get about() {
    return errorOf(this.outcome)?.about ?? null
  }
}

/**
 * Whether the failure says the bot has no such command: it is from before the command, or a person is told it is not theirs.
 * A bot from before error codes says it in a sentence only; that check can go once every server runs the bot of 27 December 2026 or later.
 */
export const isUnknownCommand = (error: { code?: string | null; message: string }) =>
  error.code ? error.code === 'unknown-command' : /unknown command|is not a command you can run/i.test(error.message)

/** The error in the bot's answer, when there is one. */
export const errorOf = (outcome: Outcome) => (answered(outcome) ? outcome.result.error : null)

/** Plain-language message and hint for any outcome other than success. */
export function explain(outcome: Outcome): { message: string; hint: string | null } {
  switch (outcome.kind) {
    case 'ok':
      return { message: t`Done.`, hint: null }
    case 'failed':
    case 'usage':
    case 'expired':
    case 'forbidden':
    case 'signedOut': {
      const error = outcome.result.error
      if (error) return { message: error.message, hint: error.hint }
      const firstLine = outcome.result.blocks.find((block) => block.type === 'text')
      return { message: firstLine && firstLine.type === 'text' ? firstLine.text.split('\n')[0] ?? t`The command failed.` : t`The command failed.`, hint: null }
    }
    case 'cancelled':
      return { message: t`Cancelled.`, hint: null }
    case 'unauthorized':
      return { message: t`The bot refused the API key.`, hint: t`Check the key in Connections: it is the content of /etc/beyondbot/api-key on the server.` }
    case 'tooLarge':
      return { message: t`That command is too long for the API (4,096 bytes at most).`, hint: null }
    case 'unreachable':
      return {
        message: t`The bot cannot be reached.`,
        hint: t`Check the address, that this device trusts the bot’s certificate, the firewall, and that this page’s address is in BEYONDBOT_API_ORIGINS.`,
      }
    case 'badResponse':
      if (outcome.status === 429) return { message: outcome.reason, hint: null }
      return { message: outcome.reason, hint: t`Is this address a Beyond Bot started with \`serve\`?` }
  }
}

/** Unwraps a successful answer or throws a CommandFailure (for queries and mutations). */
export function expectOk(outcome: Outcome): CommandResult {
  if (outcome.kind === 'ok') return outcome.result
  throw new CommandFailure(outcome)
}
