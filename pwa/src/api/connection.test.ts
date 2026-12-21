import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useConnections } from '../state/connections.ts'
import { queryClient, queueFor, signInPerson, useHealth } from './bot.ts'

const BOT = 'https://bot.test:8443'
let n = 0
let id = ''
let answers: { status: number; body: Record<string, unknown> }[] = []
const sent: Record<string, string>[] = []

const result = (extra: Record<string, unknown> = {}) => ({ command: 'x', exitCode: 0, elapsedMs: 1, output: '', blocks: [], error: null, json: null, ...extra })

beforeEach(() => {
  id = `conn-${++n}`
  sent.length = 0
  useConnections.setState({ loaded: true, connections: [{ id, name: 'Bot', url: BOT, storage: 'session', sealed: null, addedAt: 0 }], activeId: id, keys: { [id]: 'key' }, tokens: {} })
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(init.headers as Record<string, string>)
    const next = answers.shift() ?? { status: 200, body: result() }
    return new Response(JSON.stringify(next.body), { status: next.status })
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('this device’s connection to a bot', () => {
  it('keeps the token of the first login, and sends it with every later command', async () => {
    answers = [{ status: 200, body: result({ account: 'beyond', connection: 'token-1' }) }, { status: 200, body: result({ account: 'beyond' }) }]

    await queueFor(id).run(['login', 'beyond', '--password=secret-1'])
    await queueFor(id).run(['session', '--json'])

    expect(sent[0]!['X-BeyondBot-Connection']).toBeUndefined()
    expect(sent[1]!['X-BeyondBot-Connection']).toBe('token-1')
    expect(useHealth.getState().byId[id]?.account).toBe('beyond')
  })

  it('drops an expired token and says the bot needs a sign-in', async () => {
    useConnections.setState({ tokens: { [id]: 'old' } })
    answers = [{ status: 403, body: result({ exitCode: 2, error: { message: 'This connection has expired or is unknown; log in again.', hint: null } }) }]

    const outcome = await queueFor(id).run(['session', '--json'])

    expect(outcome.kind).toBe('expired')
    expect(useConnections.getState().tokens[id]).toBeUndefined()
    expect(useHealth.getState().byId[id]?.signedOut).toBe(true)
  })

  it('an answer acting on an account means the bot is signed in again', async () => {
    useHealth.getState().report(id, { kind: 'signedOut', command: 'session --json', account: null })
    answers = [{ status: 200, body: result({ account: 'roman' }) }]

    await queueFor(id).run(['accounts', '--json'])

    expect(useHealth.getState().byId[id]).toMatchObject({ signedOut: false, account: 'roman' })
  })
})

describe('the account the header shows', () => {
  it('is the one commands act on, not the one a single read was asked about', async () => {
    answers = [{ status: 200, body: result({ account: 'demo' }) }, { status: 200, body: result({ account: 'bybit-1' }) }]

    await queueFor(id).run(['session', '--json'])
    await queueFor(id).run(['session', 'strategies', '--json'], { account: 'bybit-1' })

    expect(sent[1]!['X-BeyondBot-Account']).toBe('bybit-1')
    expect(useHealth.getState().byId[id]).toMatchObject({ account: 'demo', signedOut: false })
  })
})

describe('a person signing in again on a device whose sign-in ended', () => {
  const carol = { url: BOT, person: { login: 'carol', name: 'Carol Example', role: 'client' as const }, remember: false }

  it('is not told any more that their sign-in has ended', async () => {
    const before = await signInPerson({ ...carol, token: 'bbp_1' })
    answers = [{ status: 401, body: {} }]
    await queueFor(before.id).run(['portfolio', '--json'])
    expect(useHealth.getState().byId[before.id]?.unauthorized).toBe(true)

    const again = await signInPerson({ ...carol, token: 'bbp_2' })

    expect(again.id).toBe(before.id)
    expect(useHealth.getState().byId[again.id]?.unauthorized).toBe(false)
    await queueFor(again.id).run(['portfolio', '--json'])
    expect(sent.at(-1)!.Authorization).toBe('Bearer bbp_2')
  })

  it('gets everything asked again, the strategies the ended sign-in was refused too, and nobody else’s', async () => {
    const before = await signInPerson({ ...carol, token: 'bbp_1' })
    // What a refused sign-in leaves: no strategies, kept for good (engine/usePack.ts), and an old answer.
    queryClient.setQueryData(['strategy-pack', before.id], null)
    queryClient.setQueryData(['bot', before.id, 'me'], null)
    queryClient.setQueryData(['bot', 'someone-else', 'me'], { login: 'sam' })

    await signInPerson({ ...carol, token: 'bbp_2' })

    expect(queryClient.getQueryData(['strategy-pack', before.id])).toBeUndefined()
    expect(queryClient.getQueryData(['bot', before.id, 'me'])).toBeUndefined()
    expect(queryClient.getQueryData(['bot', 'someone-else', 'me'])).toEqual({ login: 'sam' })
  })
})
