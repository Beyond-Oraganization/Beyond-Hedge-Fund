import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryClient } from '../api/bot.ts'
import { runCommand } from '../api/client.ts'
import { personNow } from '../state/clock.ts'
import { useConnections, type Connection } from '../state/connections.ts'
import { db } from '../state/db.ts'
import DemoBand from './DemoBand.tsx'
import DemoStart from './DemoStart.tsx'
import { AskToJoin, ThingsToTry } from './OnHome.tsx'
import { tellLeaving, tellTheFund } from './visit.ts'

/** The demo on the device: a connection that reaches nothing, a world that is kept, and what the fund is told. */
const FUND = 'https://fund.test'
const DAY = 86_400_000
const ANNA = { name: 'Anna Visitor', email: 'anna@example.com', mayWrite: false }

const demo = () => useConnections.getState().connections.find((connection) => connection.demo)!
const reload = async () => {
  useConnections.setState({ keys: {}, loaded: false })
  await useConnections.getState().load()
}
const ask = (connection: Connection, args: string[]) => runCommand({ url: connection.url, key: useConnections.getState().keys[connection.id]!, person: true }, args)

/** The fund's server: what it was told, and what it answers. */
let told: string[][] = []
let fund: (args: string[]) => Response | Promise<Response>
const noted = (json: unknown) => Response.json({ command: 'x', exitCode: 0, ok: true, elapsedMs: 1, output: '', blocks: [], error: null, json })
const listening = (args: string[]) => noted(args[1] === 'join' ? { token: `bbv_${told.length}` } : { status: 'noted' })

beforeEach(async () => {
  for (const { id } of useConnections.getState().connections) await useConnections.getState().remove(id)
  told = []
  fund = listening
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(new URL(url).origin).toBe(FUND)
    const { args } = JSON.parse(init.body as string) as { args: string[] }
    told.push(args)
    return fund(args)
  })
})
afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('a demo on this device', () => {
  it('answers what the app asks without a word to any server, and is there after a reload', async () => {
    const connection = await useConnections.getState().addDemo(ANNA)
    const first = await ask(connection, ['portfolio', '--json'])
    expect(first).toMatchObject({ kind: 'ok', result: { ok: true, json: { accounts: [{ login: 'practice-1' }, { login: 'practice-2' }] } } })
    await reload()
    expect(useConnections.getState()).toMatchObject({ activeId: connection.id, keys: { [connection.id]: 'demo' } })
    expect(await ask(demo(), ['me', '--json'])).toMatchObject({ kind: 'ok', result: { json: { name: 'Anna Visitor', role: 'client' } } })
    expect(told).toEqual([])
  })

  it('goes when somebody signs in, with everything it kept', async () => {
    const { id } = await useConnections.getState().addDemo(ANNA)
    await ask(demo(), ['portfolio', '--json'])
    expect(await db.get(`demo:world:${id}`)).toBeTruthy()
    await useConnections.getState().addPerson({ url: FUND, token: 'bbs_x', person: { login: 'carol', name: 'Carol', role: 'client' }, remember: true })
    expect(useConnections.getState().connections.map((connection) => connection.person?.login)).toEqual(['carol'])
    expect(await db.get(`demo:world:${id}`)).toBeUndefined()
  })

  it('stops trading once it is gone, and is not written down again by what was still under way', async () => {
    const stop = vi.spyOn(globalThis, 'clearInterval')
    const connection = await useConnections.getState().addDemo(ANNA)
    // Left while its seventy days are being made: it was looked for on the device, and is not there yet.
    const looked = vi.spyOn(db, 'get')
    const late = ask(connection, ['portfolio', '--json'])
    await waitFor(() => expect(looked).toHaveBeenCalledWith(`demo:world:${connection.id}`), { interval: 1 })
    looked.mockRestore()
    await useConnections.getState().remove(connection.id)
    await late
    await waitFor(() => expect(stop).toHaveBeenCalled())
    expect(await db.get(`demo:world:${connection.id}`)).toBeUndefined()
    stop.mockRestore()
  })

  it('answers a command that comes too late, after it was left', async () => {
    const connection = await useConnections.getState().addDemo(ANNA)
    await useConnections.getState().remove(connection.id)
    expect((await runCommand({ url: connection.url, key: 'demo', person: true }, ['portfolio', '--json'])).kind).toBe('cancelled')
  })

  it('ticks off what was tried', async () => {
    const connection = await useConnections.getState().addDemo(ANNA)
    const start = await runCommand({ url: connection.url, key: 'demo', person: true, account: 'practice-2' }, ['trading', 'start', '--setup', '3', '--budget', '100000'])
    expect(start.kind).not.toBe('ok')
    expect(demo().demo!.tried).toEqual([])
    await runCommand({ url: connection.url, key: 'demo', person: true, account: 'practice-2' }, ['trading', 'start', '--setup', '3', '--budget', '1000'])
    await ask(connection, ['statement', '--month', new Date().toISOString().slice(0, 7), '--json'])
    expect(demo().demo!.tried).toEqual(['start', 'statement'])
  })
})

describe('what the fund is told', () => {
  beforeEach(() => void vi.stubEnv('VITE_FUND_API', FUND))
  const update = (patch: Partial<NonNullable<Connection['demo']>>) => useConnections.getState().updateDemo(demo().id, patch)

  it('hears of a visitor once, then that they came back, and once that they ask', async () => {
    const { id } = await useConnections.getState().addDemo(ANNA)
    await tellTheFund(id)
    expect(told).toEqual([['visitors', 'join', '--name=Anna Visitor', '--email=anna@example.com', '--may-write=no', '--json']])
    expect(demo().demo!.token).toBe('bbv_1')
    await tellTheFund(id)
    await update({ askedAt: Date.now() })
    await tellTheFund(id)
    await tellTheFund(id)
    expect(told.slice(1).map((args) => args[1])).toEqual(['seen', 'seen', 'ask', 'seen'])
  })

  it('is told later what it could not be told at once, and the demo does not wait for it', async () => {
    const { id } = await useConnections.getState().addDemo(ANNA)
    fund = () => Promise.reject(new TypeError('Failed to fetch'))
    await update({ askedAt: Date.now() })
    await tellTheFund(id)
    expect(demo().demo).toMatchObject({ token: null, askTold: false })
    // A bot from before visitors refuses whoever is not signed in.
    fund = () => new Response('', { status: 401 })
    await tellTheFund(id)
    expect(demo().demo!.token).toBeNull()
    fund = listening
    await tellTheFund(id)
    expect(demo().demo).toMatchObject({ token: expect.stringMatching(/^bbv_/), askTold: true })
  })

  it('hears of somebody anew who was away so long that it forgot them, with what they asked', async () => {
    const { id } = await useConnections.getState().addDemo(ANNA)
    await update({ token: 'bbv_old', toldAt: Date.now() - 61 * DAY, askedAt: Date.now() - 61 * DAY, askTold: true })
    await tellTheFund(id)
    expect(told.map((args) => args[1])).toEqual(['join', 'ask'])
    expect(demo().demo!.token).not.toBe('bbv_old')
  })

  it('takes off its list who leaves, unless they asked to become a client', async () => {
    await useConnections.getState().addDemo(ANNA)
    expect(await tellLeaving({ ...demo().demo!, token: 'bbv_1', askedAt: 1 })).toBe(true)
    expect(told).toEqual([])
    expect(await tellLeaving({ ...demo().demo!, token: 'bbv_1' })).toBe(true)
    expect(told).toEqual([['visitors', 'leave', '--token=bbv_1', '--json']])
    // Out of reach, it is not said to be done.
    fund = () => Promise.reject(new TypeError('Failed to fetch'))
    expect(await tellLeaving({ ...demo().demo!, token: 'bbv_1' })).toBe(false)
  })
})

describe('its screens', () => {
  const Where = () => <p data-testid="where">{useLocation().pathname}</p>
  const show = (what: React.ReactElement, at = '/demo') =>
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[at]}>
          <Where />
          <Routes>
            <Route path="*" element={what} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  const where = () => screen.getByTestId('where').textContent
  /** The band as the shell shows it: with the connection as it is now. */
  const Band = () => {
    const connection = useConnections((state) => state.connections.find((one) => one.demo))
    return connection ? <DemoBand connection={connection} /> : null
  }

  it('start with a name and an e-mail, and nobody agrees to be written to by mistake', async () => {
    const user = userEvent.setup()
    show(<DemoStart />)
    const start = () => user.click(screen.getByRole('button', { name: 'Start the demo' }))
    await start()
    expect(screen.getByRole('alert').textContent).toContain('Give your name')
    await user.type(screen.getByLabelText('Name'), ' Anna Visitor ')
    await user.type(screen.getByLabelText('E-mail'), 'anna@example')
    await start()
    expect(screen.getByRole('alert').textContent).toContain('does not look like an e-mail address')
    await user.type(screen.getByLabelText('E-mail'), '.com')
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /may write to me/ }).checked).toBe(false)
    await start()
    await waitFor(() => expect(where()).toBe('/home'))
    expect(demo()).toMatchObject({ name: 'Anna Visitor', demo: { email: 'anna@example.com', mayWrite: false } })
  })

  it('go on with a demo this device has', async () => {
    await useConnections.getState().addDemo(ANNA)
    const user = userEvent.setup()
    show(<DemoStart />)
    await user.click(screen.getByRole('button', { name: 'Go on with the demo' }))
    await waitFor(() => expect(where()).toBe('/home'))
    expect(useConnections.getState().connections).toHaveLength(1)
  })

  it('skip a week, and everything the app says about dates goes along', async () => {
    await useConnections.getState().addDemo(ANNA)
    const user = userEvent.setup()
    show(<Band />)
    await user.click(screen.getByRole('button', { name: 'Skip a week' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/It is \w+ \d+ \w+ now\./), { timeout: 5000 })
    const skipped = demo().demo!.skipped
    expect(skipped).toBeGreaterThanOrEqual(7 * DAY)
    expect(personNow() - Date.now()).toBeGreaterThan(skipped - 1000)
    expect(demo().demo!.tried).toEqual(['skip'])
  })

  it('ask before leaving, then leave nothing behind', async () => {
    const { id } = await useConnections.getState().addDemo(ANNA)
    const user = userEvent.setup()
    show(<Band />, '/home')
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    const sure = screen.getByRole('group', { name: 'Leave the demo?' })
    await user.click(within(sure).getByRole('button', { name: 'Stay' }))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    await user.click(screen.getByRole('button', { name: 'Leave it' }))
    await waitFor(() => expect(where()).toBe('/signin'))
    expect(useConnections.getState().connections).toEqual([])
    expect(await db.get(`demo:world:${id}`)).toBeUndefined()
  })

  it('leave to the sign-in this device had before', async () => {
    const carol = await useConnections.getState().addPerson({ url: FUND, token: 'bbs_x', person: { login: 'carol', name: 'Carol', role: 'client' }, remember: true })
    await useConnections.getState().addDemo(ANNA)
    expect(useConnections.getState().activeId).toBe(demo().id)
    const user = userEvent.setup()
    show(<Band />, '/home')
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    await user.click(screen.getByRole('button', { name: 'Leave it' }))
    await waitFor(() => expect(where()).toBe('/'))
    expect(useConnections.getState()).toMatchObject({ activeId: carol.id, keys: { [carol.id]: 'bbs_x' } })
  })

  it('show what was tried, and that they asked', async () => {
    await useConnections.getState().addDemo(ANNA)
    await useConnections.getState().updateDemo(demo().id, { tried: ['skip'] })
    show(<ThingsToTry connection={demo()} />)
    expect(screen.getAllByRole('listitem').map((item) => item.textContent!.includes('(done)'))).toEqual([false, true, false])
    cleanup()
    const user = userEvent.setup()
    const Asking = () => <AskToJoin connection={useConnections((state) => state.connections.find((one) => one.demo))!} />
    show(<Asking />)
    await user.click(screen.getByRole('button', { name: 'Ask to become a client' }))
    expect(await screen.findByText('You asked to become a client')).toBeTruthy()
    expect(demo().demo!.askedAt).toBeTruthy()
  })
})
