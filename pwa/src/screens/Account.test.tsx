import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createBot, type MockBot } from '../../mock-bot/bot.mjs'
import { brokers } from '../../mock-bot/brokers.mjs'
import { queryClient } from '../api/bot.ts'
import type { CommandResult } from '../api/types.ts'
import { useConnections } from '../state/connections.ts'
import Account from './Account.tsx'
import Trading from './Trading.tsx'

/**
 * The accounts of a connection with the API key, at brokers the app knows only from the bot's list: creating one, changing its keys,
 * and its broker's name where a start is confirmed. Against the mock bot over MSW.
 */
const BOT_URL = 'https://accounts.test:8443'
let bot: MockBot
let sent: string[][] = []
/** The broker of the account demo, as `accounts --json` spells it. */
let broker: string
/** Holds the bot's list of brokers back until it is resolved; why there is none; or another list. */
let slowList: Promise<void> | null
let noList: string | null
let otherList: unknown[] | null

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    sent.push(args)
    if (args[0] === 'brokers') await slowList
    const result = args[0] !== 'brokers' ? await bot.run(args) : noList ? { exitCode: 1, output: '', blocks: [], error: { message: noList, hint: null }, json: null } : otherList ? { ...brokers(args, null), json: otherList } : brokers(args, null)
    if (args[0] === 'accounts') for (const account of result.json as { broker: string }[]) account.broker = broker
    return HttpResponse.json({ command: args[0]!, elapsedMs: 1, ...result, json: result.json ?? null, ok: result.exitCode === 0 } satisfies CommandResult)
  }),
)

let n = 0
function show(element: ReactElement) {
  const id = `accounts-${++n}`
  useConnections.setState({ loaded: true, connections: [{ id, name: 'Fund', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0 }], activeId: id, keys: { [id]: 'k'.repeat(40) } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  bot = createBot({ ticking: false, seed: 3 })
  sent = []
  broker = 'CTrader'
  slowList = null
  noList = null
  otherList = null
})
afterEach(() => {
  cleanup()
  bot.stop()
  queryClient.clear()
})
afterAll(() => server.close())

describe('creating a trading account', () => {
  it('at an exchange without practice accounts asks for its keys, says so, and confirms the real money', async () => {
    const user = userEvent.setup()
    show(<Account />)

    await user.click(await screen.findByRole('radio', { name: 'Create an account' }))
    await user.click(await screen.findByRole('radio', { name: 'Sample Exchange' }))
    expect(screen.getByText('Live: you can add only real-money accounts at Sample Exchange here.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('New login'), 'harbour')
    await user.type(screen.getByLabelText('Password'), 'long-enough')
    await user.type(screen.getByLabelText('Password again'), 'long-enough')
    await user.type(screen.getByLabelText('API key'), 'key-1')
    await user.type(screen.getByLabelText('API secret'), 'secret-1')
    await user.click(screen.getByRole('button', { name: 'Create a LIVE account' }))

    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByText('Sample Exchange LIVE')).toBeInTheDocument()
    expect(sent.some((args) => args[0] === 'register')).toBe(false)
    await user.click(sheet.getByRole('button', { name: 'Create the LIVE account' }))

    await screen.findAllByText(/Signed in to harbour|Registered harbour/)
    expect(sent.find((args) => args[0] === 'register')).toEqual([
      'register', 'harbour', '--password=long-enough', '--broker', 'SampleExchange', '--mode', 'live', '--confirm-live', '--credential', 'API_KEY=key-1', '--credential', 'API_SECRET=secret-1',
    ])
  })
})

describe('creating a trading account, by what the bot offers', () => {
  it('says when the bot offers no broker for one', async () => {
    otherList = []
    const user = userEvent.setup()
    show(<Account />)
    await user.click(await screen.findByRole('radio', { name: 'Create an account' }))
    expect(await screen.findByText('The bot offers no broker for a new account just now. Try again later.')).toBeInTheDocument()
    expect(screen.queryByLabelText('New login')).toBeNull()
  })

  it('an open confirmation says and sends what it was opened for, whatever becomes of the list', async () => {
    const user = userEvent.setup()
    show(<Account />)
    await user.click(await screen.findByRole('radio', { name: 'Create an account' }))
    await user.click(await screen.findByRole('radio', { name: 'Sample Exchange' }))
    for (const [label, value] of [['New login', 'harbour'], ['Password', 'long-enough'], ['Password again', 'long-enough'], ['API key', 'key-1'], ['API secret', 'secret-1']] as const) await user.type(screen.getByLabelText(label), value)
    await user.click(screen.getByRole('button', { name: 'Create a LIVE account' }))
    const sheet = within(await screen.findByRole('dialog'))
    otherList = brokers(['brokers', '--json'], { login: 'carol', role: 'client' }).json as unknown[]
    await act(() => queryClient.resetQueries())
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Sample Exchange', hidden: true })).toBeNull())

    expect(sheet.getByText('Sample Exchange LIVE')).toBeInTheDocument()
    await user.click(sheet.getByRole('button', { name: 'Create the LIVE account' }))
    await waitFor(() => expect(sent.find((args) => args[0] === 'register')).toEqual(expect.arrayContaining(['--broker', 'SampleExchange', '--mode', 'live', '--confirm-live', 'API_KEY=key-1'])))
  })
})

describe('changing the keys of an account', () => {
  const openKeys = async (user: ReturnType<typeof userEvent.setup>) => {
    show(<Account />)
    await screen.findByRole('heading', { name: 'Trading as demo.' })
    await user.click(screen.getByRole('radio', { name: 'Change password or keys' }))
  }

  it('asks for the keys of its own broker', async () => {
    broker = 'SampleExchange'
    const user = userEvent.setup()
    await openKeys(user)

    await user.type(await screen.findByLabelText('API key (optional)'), 'key-2')
    await user.type(screen.getByLabelText('Current password'), 'demo-password')
    expect(screen.getByText(/^Change the password or the Sample Exchange keys of/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Client ID (optional)')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await screen.findByText('Credentials saved.')
    expect(sent.find((args) => args[0] === 'credentials')).toEqual(['credentials', '--password=demo-password', '--credential', 'API_KEY=key-2'])
  })

  it('leaves the keys out for a broker the bot does not list, and does not take it for cTrader', async () => {
    broker = 'Harbor'
    await openKeys(userEvent.setup())

    expect(await screen.findByText('This app doesn’t know which keys Harbor asks for, so you can change only the password here.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Client ID (optional)')).toBeNull()
    expect(screen.getByText((_, element) => element?.textContent === 'Change the password of demo.')).toBeInTheDocument()
    expect(screen.getByLabelText('New password (optional)')).toBeInTheDocument()
  })

  it('says nothing of a broker it does not know until the bot’s list is there', async () => {
    broker = 'SampleExchange'
    let arrive = () => {}
    slowList = new Promise((resolve) => (arrive = resolve))
    await openKeys(userEvent.setup())

    expect(screen.getByLabelText('New password (optional)')).toBeInTheDocument()
    expect(screen.queryByText(/doesn’t know which keys/)).toBeNull()
    arrive()
    expect(await screen.findByLabelText('API key (optional)')).toBeInTheDocument()
  })

  it('says that the list could not be read, not that the broker is not on it, and asks again', async () => {
    broker = 'SampleExchange'
    noList = 'The database is not reachable.'
    const user = userEvent.setup()
    await openKeys(user)

    expect(await screen.findByText('The list of brokers could not be loaded, so you can change only the password just now.')).toBeInTheDocument()
    expect(screen.queryByText(/doesn’t know which keys/)).toBeNull()
    noList = null
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('API key (optional)')).toBeInTheDocument()
  })
})

describe('starting a strategy', () => {
  it.each([
    { spelled: 'CTrader', shown: 'demo, cTrader DEMO' },
    { spelled: 'SampleExchange', shown: 'demo, Sample Exchange DEMO' },
    { spelled: 'Harbor', shown: 'demo, Harbor DEMO' },
  ])('names the account’s broker before it starts, $spelled', async ({ spelled, shown }) => {
    broker = spelled
    const user = userEvent.setup()
    show(<Trading />)

    await user.click(await screen.findByRole('button', { name: 'Start trading' }))
    expect(await within(await screen.findByRole('dialog')).findByText(shown)).toBeInTheDocument()
  })
})
