import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createBot, type MockBot } from '../../mock-bot/bot.mjs'
import { brokers } from '../../mock-bot/brokers.mjs'
import { createDataSources, type MockDataSources } from '../../mock-bot/data-sources.mjs'
import { queryClient } from '../api/bot.ts'
import { ACCOUNT_HEADER } from '../api/client.ts'
import type { CommandResult } from '../api/types.ts'
import { useConnections } from '../state/connections.ts'
import Markets from './Markets.tsx'

/**
 * Adding a market: the symbols offered are those of the broker the current account's candles come from (bot 2.13.0, ADR 0011),
 * by name or by instrument. demo is Bybit's here, and gold-demo cTrader's. Against the mock bot over MSW.
 */
const BOT_URL = 'https://markets.test:8443'
let bot: MockBot
let sources: MockDataSources
let sent: { args: string[]; account: string | null }[] = []
/** A bot from before `market symbols` and `data-source`. */
let before = false
/** The broker of the account demo. */
let broker = 'Bybit'

const answer = (args: string[], result: object) => HttpResponse.json({ command: args.join(' '), exitCode: 0, ok: true, elapsedMs: 1, output: '', blocks: [], error: null, json: null, ...result } as CommandResult)

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    const account = request.headers.get(ACCOUNT_HEADER)
    sent.push({ args, account })
    if (args[0] === 'accounts')
      return answer(args, { json: ['demo', 'gold-demo'].map((login, i) => ({ login, broker: i ? 'CTrader' : broker, mode: 'Demo', current: i === 0, connected: true, balance: 1000, currency: 'EUR', strategies: 0 })) })
    if (before && (args[0] === 'data-source' || args[1] === 'symbols')) return answer(args, { exitCode: 2, ok: false, error: { message: `Unknown command '${args[1]}'.`, hint: null } })
    if (args[0] === 'brokers') return answer(args, brokers(args, null))
    if (args[0] === 'data-source') return answer(args, sources.run(args))
    if (args[1] === 'symbols') return answer(args, { json: sources.symbolsOf(account ?? 'demo') })
    const result = await bot.run(args)
    return answer(args, { ...result, json: result.json ?? null, ok: result.exitCode === 0 })
  }),
)

function show(path = '/markets?add=EURUSD') {
  useConnections.setState({ loaded: true, connections: [{ id: 'markets', name: 'Fund', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0 }], activeId: 'markets', keys: { markets: 'k'.repeat(40) } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Markets />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  bot = createBot({ ticking: false, seed: 3, addDelayMs: 0 })
  broker = 'Bybit'
  const accounts = [{ login: 'demo', broker: 'Bybit', open: true }, { login: 'gold-demo', broker: 'CTrader', open: true }]
  sources = createDataSources(() => accounts)
  sent = []
  before = false
})
afterEach(() => {
  cleanup()
  bot.stop()
  queryClient.clear()
})
afterAll(() => server.close())

describe('adding a market', () => {
  it('offers the symbols of the broker the signals come from, and takes an instrument for a name', async () => {
    sources.run(['data-source', 'set', 'demo', '--from', 'gold-demo'])
    const user = userEvent.setup()
    show()

    expect(await screen.findByText('6 to choose from at cTrader, where this account’s signals come from. Type a name, or an instrument such as EUR/USD.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Symbol'))
    await user.type(screen.getByLabelText('Symbol'), 'gbp/usd')
    await user.click(screen.getByRole('button', { name: 'Add and download' }))

    await waitFor(() => expect(sent.map((request) => request.args)).toContainEqual(['market', 'add', 'GBPUSD', '1h']))
    expect(await screen.findByText('GBPUSD 1h is stored')).toBeInTheDocument()
  })

  it('offers the account’s own broker’s without a data source', async () => {
    show()
    expect(await screen.findByText('5 to choose from at Bybit. Type a name, or an instrument such as EUR/USD.')).toBeInTheDocument()
  })

  it('keeps the few usual names for a bot from before', async () => {
    before = true
    show()
    await waitFor(() => expect(sent.some((request) => request.args[1] === 'symbols')).toBe(true))
    expect(screen.getByText(/^As your broker names it\./)).toBeInTheDocument()
  })
  const intervals = () => within(screen.getByRole('group', { name: 'Candle interval' })).getAllByRole('radio').map((radio) => radio.closest('label')!.textContent)

  it('offers the candle intervals of the account’s broker', async () => {
    broker = 'SampleExchange'
    show()
    expect(await screen.findByText('Sample Exchange’s intervals. 1m is a minute, 1M a month.')).toBeInTheDocument()
    expect(intervals()).toEqual(['1m', '5m', '15m', '1h', '4h', '1d'])
    expect(screen.getByRole('radio', { name: '1h' })).toBeChecked()
  })

  it('takes an hour for an interval the broker does not have', async () => {
    broker = 'SampleExchange'
    const user = userEvent.setup()
    show('/markets?add=EURUSD&interval=1w')
    await screen.findByText(/^Sample Exchange’s intervals\./)
    expect(screen.getByRole('radio', { name: '1h' })).toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Add and download' }))
    await waitFor(() => expect(sent.map((request) => request.args)).toContainEqual(['market', 'add', 'EURUSD', '1h']))
  })

  it('offers cTrader’s while the bot names none for the broker', async () => {
    show()
    await screen.findByText(/to choose from at Bybit/)
    expect(screen.getByText('cTrader’s intervals. 1m is a minute, 1M a month.')).toBeInTheDocument()
    expect(intervals()).toEqual(['1m', '3m', '5m', '15m', '30m', '1h', '4h', '12h', '1d', '1w', '1M'])
  })
})
