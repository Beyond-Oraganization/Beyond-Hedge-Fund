import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { brokers } from '../../../mock-bot/brokers.mjs'
import { queryClient } from '../../api/bot.ts'
import type { CommandResult } from '../../api/types.ts'
import { useConnections } from '../../state/connections.ts'
import { AddAccountForm } from './AddAccountForm.tsx'

/**
 * Adding a client's trading account in one step (`fund add-account`, ADR 0009 in Beyond-Bot-Bybit): the form offers the brokers the
 * bot lists, sends the keys once, and shows the bot's answer, its refusal included. The network is MSW.
 */
const BOT_URL = 'https://bot.test:8443'
/** What the form sent, without its own reading of the list. */
let sent: string[][] = []
let refuse: string | null = null
/** What the bot answers to `brokers --json`: a list, or why there is none; and what it waits for before it does. */
let list: unknown[] | { refused: string }
let hold: Promise<void> | null = null
const FOR_STAFF = brokers(['brokers', '--json'], null).json as { name: string }[]
const FOR_CLIENTS = brokers(['brokers', '--json'], { login: 'carol', role: 'client' }).json as { name: string }[]

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    if (args[0] === 'brokers') {
      await hold
      const refused = Array.isArray(list) ? null : list.refused
      return HttpResponse.json({
        command: 'brokers --json', exitCode: refused ? 2 : 0, ok: !refused, elapsedMs: 1, output: '', blocks: [], error: refused ? { message: refused, hint: null } : null, json: refused ? null : list,
      } satisfies CommandResult)
    }
    sent.push(args)
    const ok = refuse === null
    const json = ok ? { login: 'c1-bybit-1', client: 1, broker: 'Bybit', mode: 'Demo', createdAt: '2026-12-14T09:00:00Z' } : null
    return HttpResponse.json({
      command: args.join(' '), exitCode: ok ? 0 : 1, ok, elapsedMs: 3, output: refuse ?? '', blocks: [], error: ok ? null : { message: refuse!, hint: null }, json,
    } satisfies CommandResult)
  }),
)

function show(client: number | null = null) {
  useConnections.setState({ loaded: true, connections: [{ id: 'add-1', name: 'Test bot', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0 }], activeId: 'add-1', keys: { 'add-1': 'k'.repeat(40) } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AddAccountForm client={client} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  sent = []
  refuse = null
  list = FOR_CLIENTS
  hold = null
})
afterEach(() => {
  cleanup()
  queryClient.clear()
})
afterAll(() => server.close())

async function fillBybit(user: ReturnType<typeof userEvent.setup>, key = 'key-1') {
  await user.click(screen.getByRole('radio', { name: 'Bybit' }))
  await user.type(screen.getByLabelText('API key'), key)
  await user.type(screen.getByLabelText('API secret'), 'secret-1')
}

describe('adding a trading account', () => {
  it('sends the broker’s keys once, for the client’s own account, and says it was added', async () => {
    const user = userEvent.setup()
    show()

    await fillBybit(user)
    await user.click(screen.getByRole('button', { name: 'Add the account' }))

    expect(await screen.findByText('Added c1-bybit-1')).toBeInTheDocument()
    expect(sent.at(-1)).toEqual(['fund', 'add-account', '--broker', 'Bybit', '--mode', 'demo', '--credential', 'API_KEY=key-1', '--credential', 'API_SECRET=secret-1', '--json'])
  })

  it('names the client when staff add one for a client', async () => {
    const user = userEvent.setup()
    show(7)

    await fillBybit(user)
    await user.click(screen.getByRole('button', { name: 'Add the account' }))

    await screen.findByText('Added c1-bybit-1')
    expect(sent.at(-1)!.slice(-3)).toEqual(['--client', '7', '--json'])
  })

  it('asks before a Live account, and sends the confirmation with it', async () => {
    const user = userEvent.setup()
    show()

    await fillBybit(user)
    await user.click(screen.getByRole('radio', { name: 'Live' }))
    await user.click(screen.getByRole('button', { name: 'Add a LIVE account' }))
    expect(sent).toEqual([])
    await user.click(await screen.findByRole('button', { name: 'Add the LIVE account' }))

    await screen.findByText('Added c1-bybit-1')
    expect(sent.at(-1)).toContain('--confirm-live')
  })

  it('shows the broker’s refusal, and adds nothing', async () => {
    refuse = 'Bybit refused the API key: invalid key.'
    const user = userEvent.setup()
    show()

    await fillBybit(user, 'bad')
    await user.click(screen.getByRole('button', { name: 'Add the account' }))

    expect(await screen.findByText('Bybit refused the API key: invalid key.')).toBeInTheDocument()
    expect(screen.queryByText(/^Added /)).toBeNull()
  })

  it('needs the broker’s required keys before it sends anything', async () => {
    const user = userEvent.setup()
    show()

    await user.click(screen.getByRole('radio', { name: 'Bybit' }))
    await user.click(screen.getByRole('button', { name: 'Add the account' }))

    expect(await screen.findByText('API key is required.')).toBeInTheDocument()
    expect(sent).toEqual([])
  })
})

describe('the brokers the form offers', () => {
  const offered = () => within(screen.getByRole('group', { name: 'Broker' })).getAllByRole('radio').map((radio) => radio.closest('label')!.textContent)

  it('are the bot’s, each with its note and its fields', async () => {
    list = [...FOR_CLIENTS, { ...FOR_STAFF[2], label: 'Harbor', note: 'Keys come from Harbor’s settings.', modes: ['Demo', 'Live'], fields: [{ key: 'TOKEN', label: 'Harbor token', required: true, secret: true }, { key: 'DESK', label: 'Desk', required: false, secret: false }] }]
    const user = userEvent.setup()
    show()

    await user.click(await screen.findByRole('radio', { name: 'Harbor' }))
    expect(offered()).toEqual(['cTrader', 'Bybit', 'Harbor'])
    expect(screen.getByText('Keys come from Harbor’s settings.')).toBeInTheDocument()
    expect(screen.getByLabelText('Harbor token')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Desk (optional)')).toHaveAttribute('type', 'text')
    expect(screen.queryByLabelText('Client ID')).toBeNull()
  })

  it('are only those: the bot decides what somebody is offered, one the app knows by itself among them', async () => {
    list = [FOR_CLIENTS[1]]
    show()
    await waitForList()
    expect(offered()).toEqual(['Bybit'])
    expect(screen.getByLabelText('API key')).toBeInTheDocument()
  })

  it('say in a sentence that one has no practice accounts, and ask before its real money', async () => {
    list = FOR_STAFF
    const user = userEvent.setup()
    show(7)

    await user.click(await screen.findByRole('radio', { name: 'Sample Exchange' }))
    expect(screen.queryByRole('radio', { name: 'Live' })).toBeNull()
    expect(screen.getByText('Live: you can add only real-money accounts at Sample Exchange here.')).toBeInTheDocument()
    expect(screen.getByText('Real money')).toBeInTheDocument()
    await user.type(screen.getByLabelText('API key'), 'key-1')
    await user.type(screen.getByLabelText('API secret'), 'secret-1')
    await user.click(screen.getByRole('button', { name: 'Add a LIVE account' }))
    expect(sent).toEqual([])
    const sheet = within(await screen.findByRole('dialog'))
    expect(sheet.getByText('Sample Exchange LIVE')).toBeInTheDocument()
    await user.click(sheet.getByRole('button', { name: 'Add the LIVE account' }))

    await screen.findByText('Added c1-bybit-1')
    expect(sent).toEqual([['fund', 'add-account', '--broker', 'SampleExchange', '--mode', 'live', '--confirm-live', '--credential', 'API_KEY=key-1', '--credential', 'API_SECRET=secret-1', '--client', '7', '--json']])
  })

  it('say in a sentence that one has practice accounts only', async () => {
    list = [{ ...FOR_CLIENTS[1], modes: ['Demo'] }]
    show()
    expect(await screen.findByText('Demo: you can add only practice accounts at Bybit here.')).toBeInTheDocument()
    expect(screen.queryByText('Real money')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add the account' })).toBeInTheDocument()
  })

  it('ask for an account ID that is a number', async () => {
    const user = userEvent.setup()
    show()
    await user.type(screen.getByLabelText('Account ID'), 'seven')
    await user.tab()
    expect(await screen.findByText('The account ID is a number.')).toBeInTheDocument()
  })

  it('go back to a practice account with a broker that has them', async () => {
    list = FOR_STAFF
    const user = userEvent.setup()
    show()

    await user.click(await screen.findByRole('radio', { name: 'Sample Exchange' }))
    await user.click(screen.getByRole('radio', { name: 'Bybit' }))
    expect(screen.getByRole('radio', { name: 'Demo' })).toBeChecked()
    expect(screen.queryByText('Real money')).toBeNull()
  })

  it('never take the keys typed for another broker, which may ask for the same fields', async () => {
    list = FOR_STAFF
    const user = userEvent.setup()
    show()

    await fillBybit(user)
    await user.click(await screen.findByRole('radio', { name: 'Sample Exchange' }))
    expect(screen.getByLabelText('API key')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Add a LIVE account' }))
    expect(await screen.findByText('API key is required.')).toBeInTheDocument()
    expect(sent).toEqual([])

    await user.click(screen.getByRole('radio', { name: 'Bybit' }))
    expect(screen.getByLabelText('API key')).toHaveValue('key-1')
  })

  it.each(["Unknown command 'brokers'.", "'brokers' is not a command you can run."])('are cTrader and Bybit on a bot from before the list (%s)', async (refused) => {
    list = { refused }
    const user = userEvent.setup()
    show()
    await waitForList()

    expect(offered()).toEqual(['cTrader', 'Bybit'])
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    await fillBybit(user)
    await user.click(screen.getByRole('button', { name: 'Add the account' }))
    expect(await screen.findByText('Added c1-bybit-1')).toBeInTheDocument()
  })

  it('say when the bot’s list could not be read, and ask for it again', async () => {
    list = { refused: 'The database is not reachable.' }
    const user = userEvent.setup()
    show()

    expect(await screen.findByText('The full list of brokers could not be loaded, so yours may be missing here.')).toBeInTheDocument()
    expect(offered()).toEqual(['cTrader', 'Bybit'])
    list = FOR_STAFF
    let arrive = () => {}
    hold = new Promise((resolve) => (arrive = resolve))
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    // Until the answer is there, what was said stays, and the button shows that it is at work.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute('aria-busy', 'true'))
    expect(screen.getByText('The full list of brokers could not be loaded, so yours may be missing here.')).toBeInTheDocument()
    arrive()
    expect(await screen.findByRole('radio', { name: 'Sample Exchange' })).toBeInTheDocument()
    expect(screen.queryByText('The full list of brokers could not be loaded, so yours may be missing here.')).toBeNull()
  })

  it('may be none at all: then the form says who adds the account', async () => {
    list = []
    show()
    expect(await screen.findByText('You can’t add an account here just now. Ask the fund to add it for you.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add the account' })).toBeNull()
  })
})

describe('while the bot’s list is read again, as when the fund links somebody another account', () => {
  const forgotten = () => act(() => queryClient.resetQueries())
  async function pickSample(user: ReturnType<typeof userEvent.setup>) {
    list = FOR_STAFF
    show()
    await user.click(await screen.findByRole('radio', { name: 'Sample Exchange' }))
    await user.type(screen.getByLabelText('API key'), 'key-1')
    await user.type(screen.getByLabelText('API secret'), 'secret-1')
  }

  it('the form keeps the broker picked and the keys typed', async () => {
    const user = userEvent.setup()
    await pickSample(user)
    list = { refused: 'The database is not reachable.' }
    await forgotten()

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Sample Exchange' })).toBeChecked()
    expect(screen.getByLabelText('API key')).toHaveValue('key-1')
    expect(screen.getByRole('button', { name: 'Add a LIVE account' })).toBeInTheDocument()
  })

  it('an open confirmation says and sends what it was opened for', async () => {
    const user = userEvent.setup()
    await pickSample(user)
    await user.click(screen.getByRole('button', { name: 'Add a LIVE account' }))
    const sheet = within(await screen.findByRole('dialog'))
    list = FOR_CLIENTS
    await forgotten()
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Sample Exchange', hidden: true })).toBeNull())

    expect(sheet.getByText('Sample Exchange LIVE')).toBeInTheDocument()
    await user.click(sheet.getByRole('button', { name: 'Add the LIVE account' }))
    await screen.findByText('Added c1-bybit-1')
    expect(sent).toEqual([expect.arrayContaining(['--broker', 'SampleExchange', '--mode', 'live', '--confirm-live', 'API_KEY=key-1'])])
  })

  it('a broker the bot offers no more leaves the form, and its real money with it', async () => {
    const user = userEvent.setup()
    await pickSample(user)
    list = FOR_CLIENTS
    await forgotten()

    await waitFor(() => expect(screen.queryByRole('radio', { name: 'Sample Exchange' })).toBeNull())
    expect(screen.getByRole('radio', { name: 'cTrader' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Demo' })).toBeChecked()
    expect(screen.getByLabelText('Client ID')).toHaveValue('')
  })
})

/** Until the bot's answer about its brokers is in. */
const waitForList = () => waitFor(() => expect(queryClient.getQueryCache().find({ queryKey: ['bot', 'add-1', 'brokers'], exact: false })?.state.fetchStatus).toBe('idle'))
