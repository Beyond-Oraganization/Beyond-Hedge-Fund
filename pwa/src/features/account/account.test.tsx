import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createBot, type MockBot } from '../../../mock-bot/bot.mjs'
import { brokers } from '../../../mock-bot/brokers.mjs'
import { queryClient } from '../../api/bot.ts'
import type { CommandResult } from '../../api/types.ts'
import { useConnections, type DemoVisit } from '../../state/connections.ts'
import MyAccount, { TradingAccount } from './MyAccount.tsx'

/**
 * A client's Trading account (docs/fund-features-plan.md, F2, in Beyond-Bot-Bybit): what the owner's Account page shows of
 * one account, read with that account named on each request, and Close as the only action. The network is MSW; the answers
 * come from the mock bot.
 */
const BOT_URL = 'https://bot.test:8443'
const KEY = 'k'.repeat(40)

let bot: MockBot
let sent: { args: string[]; account: string | null }[] = []
let accounts: string[] = ['demo']
/** Marks every position's margin as worked out from the account's leverage, as for a broker that does not report it. */
let estimated = false
/** What the bot says to know about the balance, as for a Bybit account holding other coins. */
let note: string | null = null
/** The broker of the account shown, and who asks for the list of brokers. */
let broker: string | null = null
let role = 'client'

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    const account = request.headers.get('X-BeyondBot-Account')
    sent.push({ args, account })
    if (args[0] === 'accounts') {
      const json = accounts.map((login, i) => ({ login, broker: 'CTrader', mode: 'Demo', current: i === 0, connected: true, balance: 1000, currency: 'EUR', strategies: 0 }))
      return HttpResponse.json({ command: args.join(' '), exitCode: 0, ok: true, elapsedMs: 1, output: '', blocks: [], error: null, json } satisfies CommandResult)
    }
    const result = args[0] === 'brokers' ? brokers(args, { login: 'someone', role }) : await bot.run(args)
    if (broker && args[0] === 'session') (result.json as { account: { broker: string } }).account.broker = broker
    if (args[0] === 'session') (result.json as { account: { note: string | null } }).account.note = note
    if (estimated && args[0] === 'session') for (const position of (result.json as { positions: { marginEstimated: boolean }[] }).positions) position.marginEstimated = true
    return HttpResponse.json({ command: args.join(' '), elapsedMs: 7, ...result, json: result.json ?? null, ok: result.exitCode === 0 } satisfies CommandResult)
  }),
)

let n = 0
function show(element: React.ReactElement, path = '/my-account', demo?: DemoVisit) {
  const id = `account-${++n}`
  useConnections.setState({ loaded: true, connections: [{ id, name: 'Test bot', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0, demo }], activeId: id, keys: { [id]: KEY } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  bot = createBot({ ticking: false, seed: 3 })
  sent = []
  accounts = ['demo']
  estimated = false
  note = null
  broker = null
  role = 'client'
})
afterEach(() => {
  cleanup()
  bot.stop()
  queryClient.clear()
})
afterAll(() => server.close())

describe('a client’s Trading account', () => {
  it('shows what the owner’s Account page shows, read for that account', async () => {
    show(<MyAccount />)

    expect(await screen.findByText('Equity')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Open positions' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Since the server opened this account' })).toBeInTheDocument()
    expect(sent.find((request) => request.args[0] === 'session')?.account).toBe('demo')
  })

  it('says what the balance leaves out, when the bot does, and nothing otherwise', async () => {
    show(<MyAccount />)
    await screen.findByText('Equity')
    expect(screen.queryByText('About this balance')).toBeNull()

    cleanup()
    queryClient.clear()
    note = 'This account also holds 400 USDC, which is not counted.'
    show(<MyAccount />)
    expect(await screen.findByText('This account also holds 400 USDC, which is not counted.')).toBeInTheDocument()
  })

  it('leaves out what is the fund’s: placing orders, the Orders screen, the server’s health', async () => {
    show(<MyAccount />)
    await screen.findByText('Equity')

    expect(screen.queryByRole('link', { name: 'All orders' })).toBeNull()
    expect(screen.queryByText('Place an order')).toBeNull()
    expect(screen.queryByText('System')).toBeNull()
    expect(screen.queryByText(/session --json/)).toBeNull()
  })

  it('closes one of their positions after asking, on that account', async () => {
    const user = userEvent.setup()
    show(<MyAccount />)
    const table = within(await screen.findByRole('table', { name: /Open positions/ }))

    await user.click(table.getAllByRole('button', { name: 'Close' })[0]!)
    await user.click(await screen.findByRole('button', { name: 'Close position' }))

    const close = await waitForRequest((request) => request.args[0] === 'orders' && request.args[1] === 'close')
    expect(close.args).toEqual(['orders', 'close', expect.any(String), '--yes'])
    expect(close.account).toBe('demo')
  })

  it.each([
    { at: 'cTrader', as: 'client', says: 'The bot asks cTrader DEMO to close the position at the market price.' },
    { at: 'Bybit', as: 'client', says: 'The bot asks Bybit DEMO to close the position at the market price. Bybit keeps one position per side: this closes your whole XAUUSD Buy position.' },
    { at: 'Sample Exchange', as: 'staff', says: 'The bot asks Sample Exchange DEMO to close the position at the market price. Sample Exchange keeps all trades in XAUUSD as one position: this closes all of them on this account.' },
    // A client's list leaves out what the fund does not offer them, though the fund may have added them an account there.
    { at: 'Sample Exchange', as: 'client', says: 'The bot asks Sample Exchange DEMO to close the position at the market price. Sample Exchange may keep all trades in XAUUSD as one position. If so, this closes all of them.' },
  ])('says before closing what else closes with it, at $at for $as', async ({ at, as, says }) => {
    broker = at
    role = as
    const user = userEvent.setup()
    show(<MyAccount />)
    const table = within(await screen.findByRole('table', { name: /Open positions/ }))
    await waitForRequest((request) => request.args[0] === 'brokers')

    await user.click(table.getAllByRole('button', { name: 'Close' })[0]!)
    expect(await within(await screen.findByRole('dialog')).findByText(says)).toBeInTheDocument()
  })

  it('offers a choice when the fund linked several accounts, and keeps it in the address', async () => {
    accounts = ['demo', 'second']
    const user = userEvent.setup()
    show(<MyAccount />)

    await user.click(await screen.findByRole('radio', { name: 'cTrader · Demo (second)' }))

    await waitForRequest((request) => request.args[0] === 'session' && request.account === 'second')
  })

  it('says when no account is linked yet', async () => {
    accounts = []
    show(<MyAccount />)
    expect(await screen.findByText('No trading account is linked to you yet')).toBeInTheDocument()
  })

  it('shows the margin used, the free margin and the margin level, and each position’s exposure and margin (bot 2.12.0)', async () => {
    show(<MyAccount />)

    expect(await screen.findByText('Margin used')).toBeInTheDocument()
    expect(screen.getByText('Free margin')).toBeInTheDocument()
    expect(screen.getByText('Margin level')).toBeInTheDocument()
    const table = within(screen.getByRole('table', { name: /Open positions/ }))
    expect(table.getByRole('columnheader', { name: 'Exposure' })).toBeInTheDocument()
    expect(table.getByRole('columnheader', { name: 'Margin' })).toBeInTheDocument()
    // The mock's gold position: about 4,900 EUR at the account's 1:30.
    expect(table.getByText(/^1\d\d\.\d\d EUR$/)).toBeInTheDocument()
    expect(screen.queryByText(/≈ before a margin/)).toBeNull()
  })

  it('marks a margin worked out from the account’s leverage, and says why', async () => {
    estimated = true
    show(<MyAccount />)

    const table = within(await screen.findByRole('table', { name: /Open positions/ }))
    expect(table.getByText(/^≈ 1\d\d\.\d\d EUR$/)).toBeInTheDocument()
    expect(screen.getByText(/≈ before a margin: worked out from the account’s leverage, since cTrader does not report it per position/)).toBeInTheDocument()
  })

  it('names the bot’s brokers in the demo, and takes no keys there', async () => {
    role = 'staff'
    show(<MyAccount />, '/my-account', { email: 'anna@example.com', mayWrite: false, seed: 1, skipped: 0, tried: [], token: null, toldAt: null, askedAt: null, askTold: false })
    expect(await screen.findByText(/^As a client you add your own account at cTrader, Bybit, or Sample Exchange here\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add the account' })).toBeNull()
  })

  it('shows staff a client’s account without Close', async () => {
    show(<TradingAccount login="demo" preview />)
    await screen.findByText('Equity')
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
  })
})

async function waitForRequest(match: (request: { args: string[]; account: string | null }) => boolean) {
  for (let i = 0; i < 50; i++) {
    const found = sent.find(match)
    if (found) return found
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(`No such request; sent: ${sent.map((request) => `${request.args.join(' ')} @${request.account}`).join(', ')}`)
}
