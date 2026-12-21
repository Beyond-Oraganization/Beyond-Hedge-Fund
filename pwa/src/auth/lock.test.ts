import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { queueFor, useHealth } from '../api/bot.ts'
import { useConnections, type NewSignIn } from '../state/connections.ts'
import { DEFAULT_SETTINGS, useSettings } from '../state/settings.ts'
import { comeBack, leave, lockAfter, lockPerson } from './lock.ts'

const SERVER = 'https://fund.test:8443'
let sent: { token: string | null; args: string[] }[]
let answerWith: () => Promise<Response> | Response
const ok = () => HttpResponse.json({ command: '', exitCode: 0, elapsedMs: 1, output: '', blocks: [], error: null, json: null, ok: true })
const server = setupServer(
  http.post(`${SERVER}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    sent.push({ token: request.headers.get('authorization'), args })
    return args[0] === 'signout' ? ok() : answerWith()
  }),
)

beforeAll(() => server.listen())
beforeEach(() => {
  sent = []
  answerWith = ok
  localStorage.clear()
  useSettings.setState(DEFAULT_SETTINGS)
  useHealth.setState({ byId: {} })
  useConnections.setState({ loaded: true, connections: [], activeId: null, keys: {}, tokens: {} })
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const person = (patch: Partial<NewSignIn> = {}): NewSignIn => ({
  url: SERVER, token: 'bbp_one', person: { login: 'carol', name: 'Carol', role: 'client' }, remember: true, quick: { kind: 'passkey', key: 1 }, ...patch,
})
const signIn = (patch: Partial<NewSignIn> = {}) => useConnections.getState().addPerson(person(patch))
const now = (id: string) => ({ token: useConnections.getState().keys[id] ?? null, connection: useConnections.getState().connections.find((c) => c.id === id)! })
/** A moment, `n` minutes after the app was first left. */
const minutes = (n: number) => Date.UTC(2026, 11, 21, 9) + n * 60_000

describe('locking a person’s app', () => {
  it('forgets the sign-in here, in memory and on the device, and has the bot end it', async () => {
    const { id } = await signIn()

    await lockPerson(id)

    expect(now(id).token).toBeNull()
    expect(now(id).connection).toMatchObject({ sealed: null, quick: { kind: 'passkey', key: 1 }, person: { login: 'carol' } })
    await vi.waitFor(() => expect(sent).toEqual([{ token: 'Bearer bbp_one', args: ['signout'] }]))
  })

  it('drops what waits to be asked first, so nothing says the bot cannot be reached', async () => {
    const { id } = await signIn()
    answerWith = () => new Promise(() => {})
    const running = queueFor(id).run(['portfolio', '--json'])
    const waiting = queueFor(id).run(['activity', '--json'])

    await lockPerson(id)

    expect([(await running).kind, (await waiting).kind]).toEqual(['cancelled', 'cancelled'])
    expect(useHealth.getState().byId[id]?.unreachable ?? false).toBe(false)
  })

  it('locks even when the bot cannot be told', async () => {
    const { id } = await signIn()
    server.use(http.post(`${SERVER}/`, () => HttpResponse.error()))

    await lockPerson(id)

    expect(now(id).token).toBeNull()
  })
})

describe('a sign-in the bot no longer knows', () => {
  it('is forgotten for a person with a fast way back, and only that one', async () => {
    const { id } = await signIn()
    answerWith = async () => {
      // A new sign-in arrives while the old token's refusal is on its way.
      await signIn({ token: 'bbp_two' })
      return new HttpResponse(null, { status: 401 })
    }
    await queueFor(id).run(['portfolio', '--json'])
    expect(now(id).token).toBe('bbp_two')

    answerWith = () => new HttpResponse(null, { status: 401 })
    await queueFor(id).run(['portfolio', '--json'])
    expect(now(id).token).toBeNull()
  })

  it('stays for everyone else, who sign in again from what they had', async () => {
    const { id } = await signIn({ quick: undefined })
    answerWith = () => new HttpResponse(null, { status: 401 })

    await queueFor(id).run(['portfolio', '--json'])

    expect(now(id).token).toBe('bbp_one')
    expect(useHealth.getState().byId[id]?.unauthorized).toBe(true)
  })
})

describe('coming back to the app', () => {
  it('locks a client’s after 15 minutes, and not before', async () => {
    const { id } = await signIn()
    leave(minutes(0))
    comeBack(minutes(15))
    expect(now(id).token).toBe('bbp_one')

    leave(minutes(0))
    comeBack(minutes(15) + 1)
    expect(now(id).token).toBeNull()
  })

  it('counts from the last time it was left, across a restart, and once', async () => {
    const { id } = await signIn()
    leave(minutes(0))
    comeBack(minutes(1))
    leave(minutes(14))
    comeBack(minutes(20))
    // Looked at again without being left in between.
    comeBack(minutes(60))

    expect(now(id).token).toBe('bbp_one')
  })

  it('leaves the owner’s and staff’s open until they choose a time', async () => {
    const { id } = await signIn({ person: { login: 'olga', name: 'Olga', role: 'owner' } })
    leave(minutes(0))
    comeBack(minutes(600))
    expect(now(id).token).toBe('bbp_one')

    await useSettings.getState().change({ personLock: 1 })
    leave(minutes(0))
    comeBack(minutes(2))
    expect(now(id).token).toBeNull()
  })

  it('never locks out a person who has no fast way back', async () => {
    const { id } = await signIn({ quick: undefined })
    leave(minutes(0))
    comeBack(minutes(600))

    expect(now(id).token).toBe('bbp_one')
  })

  it('goes by the person’s choice over their role', () => {
    expect([lockAfter('client', null), lockAfter('client', 'never'), lockAfter('staff', null), lockAfter('owner', 60)]).toEqual([15, 'never', 'never', 60])
  })
})
