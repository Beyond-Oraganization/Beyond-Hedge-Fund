import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createClients, type MockClients } from '../../../mock-bot/clients.mjs'
import { createMenu, type MockMenu } from '../../../mock-bot/menu.mjs'
import { createPeople } from '../../../mock-bot/people.mjs'
import { createPortfolio } from '../../../mock-bot/portfolio.mjs'
import { queryClient } from '../../api/bot.ts'
import type { CommandResult } from '../../api/types.ts'
import { useConnections } from '../../state/connections.ts'
import ClientPage from './ClientPage.tsx'
import { readiness } from './clients.ts'
import ClientsList from './ClientsList.tsx'
import ViewAsClient from './ViewAsClient.tsx'

/**
 * Staff's clients (docs/fund-app-redesign-plan.md, step 11) against the mock bot's clients and portfolio
 * (mock-bot/clients.mjs, portfolio.mjs), which keep the real bot's rules and messages, over MSW.
 */
const BOT_URL = 'https://fund.test:8443'
let clients: MockClients
let menu: MockMenu
let sent: string[][] = []
/** The account each read of what trades named (X-BeyondBot-Account). */
let strategiesOf: (string | null)[] = []

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    sent.push(args)
    // Staff reach every managed account; each one's strategies are read for it.
    if (args[0] === 'accounts')
      return HttpResponse.json({ command: 'accounts', elapsedMs: 1, ok: true, exitCode: 0, output: '', blocks: [], error: null, account: null, connection: null,
        json: ['demo', 'fund-gold'].map((login) => ({ login, broker: 'CTrader', mode: 'Demo', current: login === 'demo', connected: true, balance: 1000, currency: 'EUR', strategies: 1 })) })
    if (args[0] === 'session') {
      const account = request.headers.get('X-BeyondBot-Account')
      strategiesOf.push(account)
      const running = [{ name: account === 'demo' ? 'Gold steady' : 'Staff only', strategy: 'sample', market: { symbol: 'XAUUSD', interval: 'OneHour' }, parameters: {}, rules: [], sizing: { method: 'Percent', value: 10, kelly: null },
        startedAt: '2026-12-01T10:00:00Z', ticks: 1, trades: 0, lastTick: null, lastError: null, lastErrorAt: null, nextTickAt: '2026-12-01T11:00:00Z', budget: null }]
      return HttpResponse.json({ command: 'session', elapsedMs: 1, ok: true, exitCode: 0, output: '', blocks: [], error: null, account, connection: null, json: running })
    }
    const fund = createPortfolio(() => Date.now())
    const answer = args[0] === 'portfolio' ? fund.portfolio(args) : args[0] === 'activity' ? fund.activity(args) : args[0] === 'menu' || args[1] === 'limits' ? menu.run(args) : clients.run(args)
    return HttpResponse.json({ command: args.join(' '), elapsedMs: 3, ok: answer.exitCode === 0, account: null, connection: null, ...answer } satisfies CommandResult)
  }),
)

let n = 0
function show(path: string, role?: 'staff') {
  const id = `clients-${++n}`
  useConnections.setState({ loaded: true, connections: [{ id, name: 'Fund', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0, ...(role ? { person: { login: 'sam', name: 'Sam Example', role, device: null } } : {}) }], activeId: id, keys: { [id]: 'k'.repeat(40) } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/clients" element={<ClientsList />} />
          <Route path="/clients/:id" element={<ClientPage />} />
          <Route path="/clients/:id/view" element={<ViewAsClient />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  clients = createClients(createPeople().roleOf)
  menu = createMenu({ clientOf: (login) => clients.clientOf(login) })
  sent = []
  strategiesOf = []
})
afterEach(() => {
  cleanup()
  queryClient.clear()
})
afterAll(() => server.close())

describe('Clients', () => {
  it('lists each client with their account, its value and this month, who signs in, and that nothing is missing', async () => {
    show('/clients')

    expect((await screen.findAllByRole('link', { name: 'Carol Example' }))[0]).toHaveAttribute('href', '/clients/1')
    expect(await screen.findAllByText(/^[\d,]+\.\d\d EUR$/)).not.toHaveLength(0)
    expect(screen.getAllByText('carol').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Ready').length).toBeGreaterThan(0)
  })

  it('adds a client and opens their page, which says what is missing', async () => {
    const user = userEvent.setup()
    show('/clients')

    await user.type(await screen.findByLabelText('Name'), 'Dana Example')
    await user.click(screen.getByRole('button', { name: 'Add client' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Dana Example' })).toBeInTheDocument()
    expect(screen.getByText('No account linked')).toBeInTheDocument()
    expect(sent).toContainEqual(['clients', 'add', 'Dana Example', '--json'])
  })

  it('asks for a name before adding', async () => {
    const user = userEvent.setup()
    show('/clients')

    await user.click(await screen.findByRole('button', { name: 'Add client' }))

    expect(screen.getByText('Give the client a name.')).toBeInTheDocument()
    expect(sent.some((args) => args[1] === 'add')).toBe(false)
  })
})

describe('Editing and deleting a client from the list', () => {
  // The list is drawn as a table and, for phones, as cards.
  const press = async (user: ReturnType<typeof userEvent.setup>, name: string) => user.click((await screen.findAllByRole('button', { name }))[0]!)

  it('renames a client: the form starts in the name, and the list shows the new one', async () => {
    const user = userEvent.setup()
    show('/clients')

    await press(user, 'Edit Carol Example')
    const form = within(screen.getByRole('region', { name: 'Edit Carol Example' }))
    expect(form.getByLabelText('Client’s name')).toHaveFocus()
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.clear(form.getByLabelText('Client’s name'))
    await user.type(form.getByLabelText('Client’s name'), ' Carol & Sons ')
    await user.click(form.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Client 1 is now Carol & Sons.')).toBeInTheDocument()
    expect(sent).toContainEqual(['clients', 'rename', '1', 'Carol & Sons'])
    expect((await screen.findAllByRole('link', { name: 'Carol & Sons' }))[0]).toHaveAttribute('href', '/clients/1')
    expect(screen.queryByRole('region', { name: /^Edit/ })).not.toBeInTheDocument()
  })

  it('keeps the form and what was typed when the bot refuses the name', async () => {
    const user = userEvent.setup()
    show('/clients')
    await press(user, 'Edit Carol Example')
    clients.run(['clients', 'delete', '1', '--yes'])

    await user.type(screen.getByLabelText('Client’s name'), ' Smith')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText("No client 1. 'clients list' shows them.")).toBeInTheDocument()
    expect(screen.getByLabelText('Client’s name')).toHaveValue('Carol Example Smith')
  })

  it('deletes only after asking in place, saying what stays; Keep changes nothing', async () => {
    const user = userEvent.setup()
    show('/clients')
    const asked = () => within(screen.getAllByRole('group', { name: 'Delete Carol Example?' })[0]!)

    await press(user, 'Delete Carol Example')
    expect(asked().getByText('Deletes the client and its limits for good. carol can still sign in, but will see no account. demo and its strategies keep running.')).toBeInTheDocument()
    await user.click(asked().getByRole('button', { name: 'Keep' }))
    expect(sent.some((args) => args[1] === 'delete')).toBe(false)

    await press(user, 'Delete Carol Example')
    await user.click(asked().getByRole('button', { name: 'Delete for good' }))

    expect(await screen.findByText(/^Deleted client 1, Carol Example\./)).toBeInTheDocument()
    expect(sent).toContainEqual(['clients', 'delete', '1', '--yes'])
    expect(await screen.findByText('No client yet')).toBeInTheDocument()
  })

  it('lets staff edit, not delete', async () => {
    show('/clients', 'staff')

    expect(await screen.findAllByRole('button', { name: 'Edit Carol Example' })).not.toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Delete Carol Example' })).not.toBeInTheDocument()
  })
})

describe('A client’s page', () => {
  it('shows what the client sees, their account and who signs in', async () => {
    show('/clients/1')

    expect(await screen.findByRole('heading', { level: 1, name: 'Carol Example' })).toBeInTheDocument()
    const sees = screen.getByRole('region', { name: 'What the client sees' })
    expect(await within(sees).findByText(/^[\d,]+\.\d\d EUR$/)).toBeInTheDocument()
    expect(within(sees).getByRole('link', { name: 'View as client' })).toHaveAttribute('href', '/clients/1/view')
    const accounts = screen.getByRole('region', { name: 'Accounts' })
    expect(within(accounts).getByText('demo')).toBeInTheDocument()
    expect(await within(accounts).findByText(/CTrader Demo/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Who signs in' })).getByText('carol')).toBeInTheDocument()
  })

  it('unlinks an account and links it again, without asking (a link is undone by linking)', async () => {
    const user = userEvent.setup()
    show('/clients/1')
    const accounts = await screen.findByRole('region', { name: 'Accounts' })

    await user.click(await within(accounts).findByRole('button', { name: 'Unlink demo' }))
    expect(await within(accounts).findByText('No account linked yet.')).toBeInTheDocument()

    await user.selectOptions(within(accounts).getByLabelText('Managed account'), 'demo')
    await user.click(within(accounts).getByRole('button', { name: 'Link account' }))
    expect(await within(accounts).findByRole('button', { name: 'Unlink demo' })).toBeInTheDocument()
    expect(sent).toContainEqual(['clients', 'unlink', '1', '--account', 'demo'])
    expect(sent).toContainEqual(['clients', 'link', '1', '--account', 'demo'])
  })

  it('shows the bot’s reason when a person cannot be linked', async () => {
    const user = userEvent.setup()
    show('/clients/1')
    const people = await screen.findByRole('region', { name: 'Who signs in' })

    await user.type(within(people).getByLabelText(/Login of a person/), 'sam')
    await user.click(within(people).getByRole('button', { name: 'Link person' }))

    expect(await within(people).findByText('sam is staff: staff and the owner reach every managed account already.')).toBeInTheDocument()
  })

  it('says so for a client that does not exist', async () => {
    show('/clients/99')

    expect(await screen.findByText('No client 99')).toBeInTheDocument()
  })
})

describe('Viewing as a client', () => {
  it('shows the client’s Home for their accounts only, and says whose it is', async () => {
    show('/clients/1/view')

    expect(await screen.findByText('You are seeing what Carol Example sees')).toBeInTheDocument()
    expect(await screen.findByText('Your portfolio')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'All activity' })).not.toBeInTheDocument()
  })

  it('shows what trades for the client, read for their accounts only, never all of staff’s', async () => {
    show('/clients/1/view', 'staff')

    const trading = await screen.findByRole('region', { name: 'Trading for you' })
    expect(await within(trading).findByText('Gold steady')).toBeInTheDocument()
    expect(screen.queryByText('Staff only')).not.toBeInTheDocument()
    expect(within(trading).queryByRole('link', { name: 'Strategies' })).not.toBeInTheDocument()
    expect(new Set(strategiesOf)).toEqual(new Set(['demo']))
  })

  it('shows a client without an account what they would see', async () => {
    clients.run(['clients', 'add', 'Dana Example'])
    show('/clients/2/view')

    expect(await screen.findByText('No account is linked to you yet')).toBeInTheDocument()
  })
})

describe('what is missing for a client', () => {
  const client = { id: 1, name: 'A', createdAt: '', people: ['carol'], accounts: ['demo'] }
  const valued = { login: 'demo', currency: 'EUR', value: 1, valuedAt: null, returns: { today: null, month: null, sinceStart: null }, series: [], cashFlows: [], cashFlowsConfirmedUntil: null }

  it.each([
    [{ ...client, accounts: [] }, [], 'No account linked'],
    [{ ...client, people: [] }, [], 'Nobody signs in'],
    [client, [{ ...valued, value: null }], 'First value within the hour'],
    [client, [valued], 'Ready'],
  ])('%#: %s', (c, portfolios, words) => {
    expect(readiness(c, portfolios).words).toBe(words)
  })
})
