import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createBot, type MockBot } from '../../../mock-bot/bot.mjs'
import { createDataSources } from '../../../mock-bot/data-sources.mjs'
import { queryClient } from '../../api/bot.ts'
import { ACCOUNT_HEADER } from '../../api/client.ts'
import type { CommandResult } from '../../api/types.ts'
import { changeLanguage, missing } from '../../language/index.ts'
import Trading from '../../screens/Trading.tsx'
import { useConnections } from '../../state/connections.ts'
import { exposureHint, readBudget, readCheck, readLeverage, textWithoutWarnings, warningGroups, warningTitle } from './check.ts'

/**
 * Trading's step 13 (docs/fund-app-redesign-plan.md): a session's budget, checked with `trading check` before it starts,
 * and every session of every account in one table. Against the mock bot over MSW.
 */
const BOT_URL = 'https://fund.test:8443'
let bot: MockBot
let sent: string[][] = []
/** Answers by account for the two-account table (account header → strategies). */
let perAccount: Record<string, unknown[]> | null = null
/** A bot from before session names: what it runs has none. */
let beforeNames = false
/** The next check fails, as when the bot cannot be reached. */
let failCheck = false
/** Holds the bot's answer to a check back until it is resolved. */
let slowCheck: Promise<void> | null = null
/** The warnings the next checks answer with, each with its kind, as a bot says them. */
let warned: { kind: string; text: string }[] | null = null

const ok = (json: unknown, command = 'x') => HttpResponse.json({ command, exitCode: 0, ok: true, elapsedMs: 3, output: '', blocks: [], error: null, json } satisfies CommandResult)

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    sent.push(args)
    if (perAccount && args[0] === 'accounts')
      return ok(Object.keys(perAccount).map((login, index) => ({ login, broker: 'CTrader', mode: 'Demo', current: index === 0, connected: true, accountId: '1', balance: 10000, currency: 'EUR', strategies: 1, signedInAt: '2026-11-15T08:00:00Z', error: null })))
    if (perAccount && args[0] === 'session' && args[1] === 'strategies') return ok(perAccount[request.headers.get(ACCOUNT_HEADER) ?? ''] ?? [])
    if (slowCheck && args[1] === 'check') await slowCheck
    if (failCheck && args[1] === 'check') {
      failCheck = false
      return HttpResponse.error()
    }
    const result = await bot.run(args)
    if (warned && args[1] === 'check') result.json = { ...(result.json as object), warnings: warned.map((warning) => warning.text), warningDetails: warned }
    if (beforeNames && args[0] === 'session') for (const session of (result.json as { strategies?: { name?: string }[] } | null)?.strategies ?? []) delete session.name
    return HttpResponse.json({ command: args.join(' '), elapsedMs: 5, ...result, json: result.json ?? null, ok: result.exitCode === 0 } satisfies CommandResult)
  }),
)

let n = 0
function show() {
  const id = `trading-${++n}`
  useConnections.setState({ loaded: true, connections: [{ id, name: 'Fund', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0 }], activeId: id, keys: { [id]: 'k'.repeat(40) } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Trading />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  bot = createBot({ ticking: false, seed: 3, addDelayMs: 0 })
  sent = []
  perAccount = null
  beforeNames = false
  slowCheck = null
  failCheck = false
  warned = null
})
afterEach(() => {
  cleanup()
  queryClient.clear()
})
afterAll(() => server.close())

async function fillBudget(user: ReturnType<typeof userEvent.setup>, amount: string) {
  await user.type(await screen.findByLabelText('Budget (optional)'), amount)
  await user.click(screen.getByRole('button', { name: 'Start trading' }))
}

describe('A name for a new session', () => {
  it('can be given to the first session of an account, with nothing running yet', async () => {
    const user = userEvent.setup()
    expect((await bot.run(['trading', 'stop'])).exitCode).toBe(0)
    show()
    expect(await screen.findByRole('heading', { name: 'Nothing is trading.', level: 1 })).toBeInTheDocument()

    await user.type(await screen.findByLabelText('Session name (optional)'), 'Gold, slow')
    await user.click(screen.getByRole('button', { name: 'Start trading' }))
    expect(screen.getByText(/^1 to 40 letters, digits, spaces/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Session name (optional)'))
    await user.type(screen.getByLabelText('Session name (optional)'), 'Gold slow')
    await user.click(screen.getByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Gold slow')).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Start trading' }))
    expect(await screen.findByText('Gold slow · sample')).toBeInTheDocument()
    for (const sub of ['check', 'start']) expect(sent.find((args) => args[1] === sub)!.join(' ')).toContain('--name Gold slow')
  })

  it('is not asked for while a bot from before names runs a session, which a start on its market replaces', async () => {
    beforeNames = true
    show()
    expect(await screen.findByText(/Starting replaces that session with these settings\./)).toBeInTheDocument()
    expect(screen.queryByLabelText('Session name (optional)')).not.toBeInTheDocument()
  })
})

describe('A strategy that trades two symbols', () => {
  it('shows both on each of its sessions, and stopping one stops the pair', async () => {
    const leg = (name: string, symbol: string, other: string, session: string, isFirst: boolean) => ({
      name, market: { symbol, interval: 'OneHour' }, strategy: 'two', parameters: {}, rules: [], startedAt: '2026-12-01T08:00:00Z', ticks: 3, trades: 2, lastTick: null, lastError: null, lastErrorAt: null,
      nextTickAt: '2026-12-01T12:00:00Z', pair: { symbol: other, session, isFirst },
    })
    const legs = [leg('metals A', 'XAUUSD', 'XAGUSD', 'metals B', false), leg('metals B', 'XAGUSD', 'XAUUSD', 'metals A', true)]
    const real = bot.run.bind(bot)
    bot.run = async (args: string[]) => {
      const result = await real(args[1] === 'stop' ? ['status'] : args)
      if (args[0] === 'session' && result.json && 'strategies' in (result.json as object)) (result.json as { strategies: unknown[] }).strategies = legs
      return result
    }
    const user = userEvent.setup()
    show()

    expect(await screen.findByText('XAUUSD 1h against XAGUSD')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '1 strategy trading.' })).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Stop' })[1]!)
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText(/both of its sessions stop/)).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Stop' }))

    await waitFor(() => expect(sent.find((args) => args[1] === 'stop')).toEqual(['trading', 'stop', '--name', 'metals']))
  })
})

describe('A budget for a new session', () => {
  it('is checked before starting: the confirmation says what it carries, and the start sends it', async () => {
    const user = userEvent.setup()
    show()

    await fillBudget(user, '4,000')

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Before starting')).toBeInTheDocument()
    expect(within(sheet).getByText(/^Budget 4,000\.00 EUR\. .*room for \d+ positions? at once/)).toBeInTheDocument()
    expect(sent.find((args) => args[1] === 'check')).toEqual(expect.arrayContaining(['trading', 'check', '--budget', '4000', '--json']))

    await user.click(within(sheet).getByRole('button', { name: 'Start trading' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(sent.find((args) => args[1] === 'start')).toEqual(expect.arrayContaining(['--budget', '4000']))
  })

  it('typed with a decimal comma is that amount, said under the field and sent to the bot', async () => {
    const user = userEvent.setup()
    show()

    await user.type(await screen.findByLabelText('Budget (optional)'), '1000,50')
    expect(screen.getByText('= 1,000.50 EUR')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('1,000.50 EUR')).toBeInTheDocument()
    expect(sent.find((args) => args[1] === 'check')).toEqual(expect.arrayContaining(['--budget', '1000.5']))
  })

  it('starts with what was checked, whatever is typed while the bot checks', async () => {
    const user = userEvent.setup()
    let answer = () => {}
    slowCheck = new Promise((resolve) => (answer = resolve))
    show()
    await fillBudget(user, '4000')
    const budget = screen.getByLabelText('Budget (optional)')
    await user.clear(budget)
    await user.type(budget, '1.000')
    answer()

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('4,000.00 EUR')).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Start trading' }))

    await waitFor(() => expect(sent.find((args) => args[1] === 'start')).toEqual(expect.arrayContaining(['--budget', '4000'])))
  })

  describe('is checked afresh with another amount', () => {
    const budgets = (command: string) => sent.filter((args) => args[1] === command).map((args) => args[args.indexOf('--budget') + 1])
    async function another(user: ReturnType<typeof userEvent.setup>) {
      const budget = screen.getByLabelText('Budget (optional)')
      await user.clear(budget)
      await user.type(budget, '500')
      await user.click(screen.getByRole('button', { name: 'Start trading' }))
      const sheet = await screen.findByRole('dialog')
      expect(within(sheet).getByText('500.00 EUR')).toBeInTheDocument()
      await user.click(within(sheet).getByRole('button', { name: 'Start trading' }))
      await waitFor(() => expect(budgets('start')).toEqual(['500']))
    }

    it('after the bot refused the first', async () => {
      const user = userEvent.setup()
      show()
      await fillBudget(user, '999999')
      expect(await screen.findByText('It would not start')).toBeInTheDocument()

      await another(user)
      expect(budgets('check')).toEqual(['999999', '500'])
    })

    it('after the check itself failed', async () => {
      failCheck = true
      const user = userEvent.setup()
      show()
      await fillBudget(user, '4000')
      await waitFor(() => expect(screen.getByRole('button', { name: 'Start trading' })).toBeEnabled())

      await another(user)
      expect(budgets('check').at(-1)).toBe('500')
    })

    it('after the confirmation was closed', async () => {
      const user = userEvent.setup()
      show()
      await fillBudget(user, '4000')
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

      await another(user)
      expect(budgets('check')).toEqual(['4000', '500'])
    })
  })

  it('that could be two amounts is asked about, and nothing is sent', async () => {
    const user = userEvent.setup()
    show()

    await fillBudget(user, '1.000')

    expect(screen.getAllByText('Do you mean 1000 or 1? Write 1000 or 1.00.')).toHaveLength(1)
    expect(screen.getByLabelText('Budget (optional)')).toHaveAccessibleDescription(/^Do you mean 1000 or 1\?/)
    // The form is long: the field that is wrong comes into view, and a screen reader hears why.
    expect(screen.getByLabelText('Budget (optional)')).toHaveFocus()
    expect(sent.some((args) => args[1] === 'check' || args[1] === 'start')).toBe(false)
  })

  it('that the balance does not carry is refused before anything opens, with the bot’s reason', async () => {
    const user = userEvent.setup()
    show()

    await fillBudget(user, '999999')

    expect(await screen.findByText('It would not start')).toBeInTheDocument()
    expect(screen.getByText(/A budget of 999,999\.00 EUR does not fit/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(sent.some((args) => args[1] === 'start')).toBe(false)
  })

  it('that is not an amount is said at the field, and nothing is sent', async () => {
    const user = userEvent.setup()
    show()

    await fillBudget(user, 'lots')

    expect(await screen.findByText(/An amount above 0/)).toBeInTheDocument()
    expect(sent.some((args) => args[1] === 'check' || args[1] === 'start')).toBe(false)
  })

  it('left empty, the session trades the whole balance: still checked, no budget sent', async () => {
    const user = userEvent.setup()
    show()

    await user.click(await screen.findByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).queryByText('Budget')).not.toBeInTheDocument()
    expect(sent.find((args) => args[1] === 'check')).not.toContain('--budget')
  })
})

describe('A leverage for a new session (bot 2.12.0)', () => {
  it('left empty takes the broker’s: no --leverage is sent, and the confirmation warns apart from the check', async () => {
    const user = userEvent.setup()
    show()

    await user.click(await screen.findByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    expect(sent.find((args) => args[1] === 'check')).not.toContain('--leverage')
    expect(within(sheet).getByText('the broker’s, 1:30 here')).toBeInTheDocument()
    // The mock's default, percent:50 at the broker's 1:30, is fifteen times the balance in each position.
    expect(within(sheet).getByText('Much larger than your money')).toBeInTheDocument()
    expect(within(sheet).getByText(/^Each position is worth [\d,.]+ EUR in exposure: 15× the [\d,.]+ EUR balance\.$/)).toBeInTheDocument()
    expect(within(sheet).getByText(/Leverage the broker's: 1:30 here, so each position is [\d,.]+ EUR margin = [\d,.]+ EUR exposure\.$/)).toBeInTheDocument()
    expect(within(sheet).queryByText(/⚠/)).not.toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: 'Start trading' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(sent.find((args) => args[1] === 'start')).not.toContain('--leverage')
  })

  it('a number caps it: the check and the start send it, and the running session shows it', async () => {
    const user = userEvent.setup()
    show()

    await user.type(await screen.findByLabelText('Leverage (optional)'), '1:5')
    await user.click(screen.getByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    expect(sent.find((args) => args[1] === 'check')).toEqual(expect.arrayContaining(['--leverage', '5']))
    expect(within(sheet).getByText('at most 1:5')).toBeInTheDocument()
    expect(within(sheet).queryByText('Much larger than your money')).not.toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: 'Start trading' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(sent.find((args) => args[1] === 'start')).toEqual(expect.arrayContaining(['--leverage', '5']))
    await queryClient.invalidateQueries()
    expect(await screen.findByText('at most 1:5')).toBeInTheDocument()
  })

  it('that is not one is said at the field, and nothing is sent', async () => {
    const user = userEvent.setup()
    show()

    await user.type(await screen.findByLabelText('Leverage (optional)'), '2000')
    await user.click(screen.getByRole('button', { name: 'Start trading' }))

    expect(await screen.findByText(/“broker”, or a number from 1 to 1000/)).toBeInTheDocument()
    expect(sent.some((args) => args[1] === 'check' || args[1] === 'start')).toBe(false)
  })
})

describe('Every session of every account', () => {
  const session = (name: string, symbol: string, extra: Record<string, unknown> = {}) => ({
    name, market: { symbol, interval: 'Hour1' }, strategy: 'sample', parameters: {}, startedAt: '2026-11-15T08:00:00Z', ticks: 3, trades: 2,
    lastTick: null, lastError: null, lastErrorAt: null, nextTickAt: '2026-11-15T19:00:00Z', ...extra,
  })

  it('shows each account’s sessions in one table, with their budgets and a failed tick as an error', async () => {
    perAccount = {
      'client-a': [session('gold', 'XAUUSD', { leverage: 'broker', budget: { amount: 4000, currency: 'EUR', since: '2026-11-15T08:00:00Z', money: 4084.1, room: 4, open: 1 } })],
      'client-b': [session('euro', 'EURPLN', { lastTick: { market: { symbol: 'EURPLN', interval: 'Hour1' }, strategy: 'sample', time: '2026-11-15T18:00:02Z', outcome: 'Failed', candle: null, insight: null, candlesAdded: 0, trade: null, elapsed: '00:00:00.1', nextTickAt: '2026-11-15T19:00:00Z', error: 'Market data is 3 hours old.' } })],
    }
    show()

    const table = await screen.findByRole('region', { name: 'Every session, every account' })
    expect(await within(table).findAllByText('gold')).not.toHaveLength(0)
    expect(await within(table).findAllByText('client-b')).not.toHaveLength(0)
    expect(within(table).getAllByText('4,084.10 EUR, room 4, 1 open').length).toBeGreaterThan(0)
    expect(within(table).getAllByText('Whole balance').length).toBeGreaterThan(0)
    expect(within(table).getAllByText('Failed 18:00').length).toBeGreaterThan(0)
    expect(within(table).getAllByText('Market data is 3 hours old.').length).toBeGreaterThan(0)
    expect(within(table).getAllByText('the broker’s').length).toBeGreaterThan(0)
    expect(sent.filter((args) => args[0] === 'session' && args[1] === 'strategies')).toHaveLength(2)
  })

  it('is left out with one account, whose sessions the screen shows already', async () => {
    show()

    await screen.findAllByText(/sample/)
    expect(screen.queryByRole('region', { name: 'Every session, every account' })).not.toBeInTheDocument()
  })
})

describe('reading a budget and a check', () => {
  it.each([
    ['', null, null],
    ['4000', 4000, null],
    ['4,000.50', 4000.5, null],
    ['1000,50', 1000.5, null],
    ['0,01', 0.01, null],
    ['1.000,50', 1000.5, null],
    ['1.000', null, 'Do you mean 1000 or 1? Write 1000 or 1.00.'],
    ['0.005', null, 'An amount has at most two decimals, e.g. 1000.50.'],
    [' 250 ', 250, null],
    ['0', null, 'An amount above 0, in the account’s currency, e.g. 4000.'],
    ['-5', null, 'An amount above 0, in the account’s currency, e.g. 4000.'],
    ['ten', null, 'An amount above 0, in the account’s currency, e.g. 4000.'],
  ])('“%s”', (text, amount, error) => {
    expect(readBudget(text)).toEqual({ amount, error })
  })

  it('reads the check, and nothing from an answer without one', () => {
    expect(readCheck({ json: { wouldStart: false, refusal: 'No.', text: 'No.', budget: { room: 0 }, unchecked: null } } as CommandResult)).toEqual({
      wouldStart: false, refusal: 'No.', text: 'No.', room: 0, unchecked: null,
      // A bot from before 2.12.0 says nothing of leverage.
      currency: null, leverage: null, effectiveLeverage: null, margin: null, exposure: null, warnings: [],
      // Nor one from before 2.13.0 of where the signals come from.
      tradedSymbol: null, data: null,
    })
    expect(readCheck({ json: null } as CommandResult)).toBeNull()
  })

  it('reads the leverage, margin, exposure and warnings of a check from 2.12.0, and its text without the warnings', () => {
    const check = readCheck({
      json: {
        wouldStart: true, refusal: null, unchecked: null, currency: 'EUR', leverage: 'broker', effectiveLeverage: 30, margin: 500, exposure: 15000,
        warnings: ['Each position is worth 15,000.00 EUR in exposure: 15× the 1,000.00 EUR balance.'],
        text: 'Position sizing: 50% of the balance. Leverage the broker’s: 1:30 here. ⚠ Each position is worth 15,000.00 EUR in exposure: 15× the 1,000.00 EUR balance. ✓ It would start.',
      },
    } as CommandResult)!
    expect(check).toMatchObject({ currency: 'EUR', leverage: 'broker', effectiveLeverage: 30, margin: 500, exposure: 15000 })
    expect(textWithoutWarnings(check)).toBe('Position sizing: 50% of the balance. Leverage the broker’s: 1:30 here. ✓ It would start.')
  })

  it.each([
    ['', null, null],
    ['broker', null, null],
    ['Broker’s', null, null],
    ['10', '10', null],
    ['1:30', '30', null],
    ['1', '1', null],
    ['0.5', null, '“broker”, or a number from 1 to 1000: 10 for 1:10, 1 for none.'],
    ['1001', null, '“broker”, or a number from 1 to 1000: 10 for 1:10, 1 for none.'],
    ['lots', null, '“broker”, or a number from 1 to 1000: 10 for 1:10, 1 for none.'],
  ])('leverage “%s”', (text, arg, error) => {
    expect(readLeverage(text)).toEqual({ arg, error })
  })
})

describe('Signals from another account’s broker (bot 2.13.0, ADR 0011)', () => {
  /** demo is Bybit's here and reads the candles of gold-demo, cTrader's: it trades XAUUSDT on XAUUSD. */
  const onGoldsCandles = () => {
    const accounts = [{ login: 'demo', broker: 'Bybit', open: true }, { login: 'gold-demo', broker: 'CTrader', open: true }]
    const sources = createDataSources(() => accounts)
    sources.run(['data-source', 'set', 'demo', '--from', 'gold-demo'])
    bot = createBot({ ticking: false, seed: 3, trading: false, dataSources: () => sources })
  }

  it('the confirmation names the symbol it trades, where its signals come from and that the prices differ; the session shows both', async () => {
    const user = userEvent.setup()
    onGoldsCandles()
    show()

    await user.click(await screen.findByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog', { name: 'Start trading XAUUSDT 1h?' })
    expect(within(sheet).getByText('XAUUSD 1h at cTrader, through gold-demo')).toBeInTheDocument()
    expect(within(sheet).getByText('Signals at another price')).toBeInTheDocument()
    expect(within(sheet).getByText(/^The signals come from XAUUSD \(XAU\/USD\) at cTrader, the orders go to XAUUSDT \(XAU\/USDT\) at Bybit/)).toBeInTheDocument()
    // The warning about size stays apart, under its own heading.
    expect(within(sheet).getByText('Much larger than your money')).toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: 'Start trading' }))
    const card = (await screen.findByText('XAUUSDT 1h', { selector: '.h2' })).closest('li')!
    expect(within(card).getByText('XAUUSD 1h at cTrader, through gold-demo')).toBeInTheDocument()
    // Bybit's own XAUUSDT candles are not stored: the chart is of the ones it reads.
    expect(within(card).getByRole('link', { name: 'Chart' })).toHaveAttribute('href', '/markets/XAUUSD/1h')
  })

  it('a start the bot cannot match to a symbol is refused with its reason', async () => {
    const user = userEvent.setup()
    const accounts = [{ login: 'demo', broker: 'Bybit', open: true }, { login: 'gold-demo', broker: 'CTrader', open: true }]
    const sources = createDataSources(() => accounts)
    sources.run(['data-source', 'set', 'demo', '--from', 'gold-demo'])
    bot = createBot({ ticking: false, seed: 3, trading: false, dataSources: () => sources })
    show()

    await user.selectOptions(await screen.findByLabelText('Market'), 'EURUSD 4h')
    await user.click(screen.getByRole('button', { name: 'Start trading' }))

    expect(await screen.findByText(/^Bybit has no symbol that matches EURUSD \(EUR\/USD\) at cTrader\. Name the one to trade: data-source map demo EURUSD <SYMBOL>\.$/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('another session on the same signals counts as trading the market already', async () => {
    const user = userEvent.setup()
    onGoldsCandles()
    await bot.run(['trading', 'start', 'sample', '-d', '--symbol', 'XAUUSD', '--interval', '1h'])
    show()

    expect(await screen.findByText(/XAUUSD 1h is already traded by “sample”/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByRole('dialog', { name: 'Stop “sample”?' })).toHaveTextContent('XAUUSDT 1h')
  })

  it('every account’s table says where a session’s signals come from, and nothing for its own candles', async () => {
    onGoldsCandles()
    await bot.run(['trading', 'start', 'sample', '-d', '--symbol', 'XAUUSD', '--interval', '1h'])
    const [session] = (await bot.run(['session', 'strategies', '--json'])).json as Record<string, unknown>[]
    perAccount = { 'client-a': [session], 'client-b': [{ ...session, name: 'own', data: null }] }
    show()

    const table = within(await screen.findByRole('table', { name: 'Strategy sessions' }))
    expect(await table.findByText('Signals: XAUUSD 1h at cTrader, through gold-demo')).toBeInTheDocument()
    expect(table.getAllByText(/^Signals:/)).toHaveLength(1)
  })

  it('a check from a bot before data sources reads as none', () => {
    const before = readCheck({ json: { wouldStart: true } } as unknown as CommandResult)!
    const after = readCheck({ json: { wouldStart: true, tradedSymbol: 'XAUUSDT', data: { from: '', broker: 'cTrader', market: { symbol: 'XAUUSD', interval: 'OneHour' } } } } as unknown as CommandResult)!

    expect([before.data, before.tradedSymbol]).toEqual([null, null])
    expect(after.data).toEqual({ from: '', broker: 'cTrader', market: { symbol: 'XAUUSD', interval: 'OneHour' } })
  })
})

/** Every kind a bot says a warning of today, and the title it stands under; the last ones are of no kind the app knows. */
const KINDS: [kind: string | undefined, title: string][] = [
  ['instrument', 'Signals at another price'],
  ['price', 'Signals at another price'],
  ['exposure', 'Much larger than your money'],
  ['risk', 'Much at stake'],
  ['margin', 'Margin not named by the broker'],
  ['tooSmall', 'Too small for the broker'],
  ['leverage', 'Leverage for both strategies'],
  ['size', 'Look at the size'],
  ['inTrade', 'Worth knowing'],
  ['against', 'Worth knowing'],
  ['toString', 'Worth knowing'],
  ['', 'Worth knowing'],
  [undefined, 'Worth knowing'],
]

const checkWith = (warningDetails: { kind?: string; text: string }[] | undefined, warnings = warningDetails?.map((warning) => warning.text) ?? []) =>
  readCheck({ json: { wouldStart: true, warnings, warningDetails } } as unknown as CommandResult)!

describe('The title a warning of a start stands under', () => {
  it.each(KINDS)('of the kind “%s” is “%s”', (kind, title) => {
    expect(warningTitle(kind)).toBe(title)
  })

  it('goes by the kind, whatever the sentence says', () => {
    const groups = warningGroups(checkWith([{ kind: 'size', text: 'Each position is worth 5,000.00 EUR in exposure: 15× the balance.' }]))

    expect(groups.map((group) => group.title)).toEqual(['Look at the size'])
  })

  it('holds every warning of its kinds, in the order the bot first says one, and no other', () => {
    const groups = warningGroups(
      checkWith([
        { kind: 'instrument', text: 'a' },
        { kind: 'size', text: 'b' },
        { kind: 'against', text: 'c' },
        { kind: 'price', text: 'd' },
        { kind: 'size', text: 'e' },
        { kind: 'somethingNew', text: 'f' },
      ]),
    )

    expect(groups.map((group) => [group.title, group.warnings])).toEqual([
      ['Signals at another price', ['a', 'd']],
      ['Look at the size', ['b', 'e']],
      ['Worth knowing', ['c', 'f']],
    ])
  })

  it('is the neutral one for a warning the bot sends without a kind', () => {
    const groups = warningGroups(checkWith([{ kind: 'exposure', text: 'a' }, { text: 'b' }], ['a', 'b', 'c']))

    expect(groups.map((group) => [group.title, group.warnings])).toEqual([
      ['Much larger than your money', ['a']],
      ['Worth knowing', ['b', 'c']],
    ])
  })

  it('is as it was for a bot from before the kinds, which warned of the size and of the signals only', () => {
    const groups = warningGroups(
      checkWith(undefined, ['The signals come from XAUUSD at cTrader, the orders go to XAUUSDT at Bybit: their prices are not the same.', 'Each position is worth 5,000.00 EUR in exposure: 15× the 300.00 EUR balance.']),
    )

    expect(groups.map((group) => [group.title, group.warnings.length])).toEqual([
      ['Signals at another price', 1],
      ['Much larger than your money', 1],
    ])
  })

  it('stands over each warning on the confirmation, with what brings a large size down under that one only', async () => {
    const user = userEvent.setup()
    warned = [
      { kind: 'instrument', text: 'Another instrument.' },
      { kind: 'size', text: 'A budget above the balance.' },
      { kind: 'exposure', text: 'Fifteen times the balance.' },
      { kind: 'risk', text: 'One stop would lose it all.' },
      { kind: 'tooSmall', text: 'Below the smallest order.' },
      { kind: 'margin', text: 'No margin named.' },
      { kind: 'leverage', text: 'The leverage holds for both.' },
      { kind: 'price', text: 'Twice apart.' },
      { kind: 'somethingNew', text: 'Something new.' },
    ]
    show()

    await user.click(await screen.findByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    const shown = [...sheet.querySelectorAll('.callout')].map((callout) => [callout.querySelector('.label')!.textContent, ...[...callout.querySelectorAll('p:not(.hint)')].map((p) => p.textContent)])
    expect(shown).toEqual([
      ['Signals at another price', 'Another instrument.', 'Twice apart.'],
      ['Look at the size', 'A budget above the balance.'],
      ['Much larger than your money', 'Fifteen times the balance.'],
      ['Much at stake', 'One stop would lose it all.'],
      ['Too small for the broker', 'Below the smallest order.'],
      ['Margin not named by the broker', 'No margin named.'],
      ['Leverage for both strategies', 'The leverage holds for both.'],
      ['Worth knowing', 'Something new.'],
    ])
    const hints = [...sheet.querySelectorAll('.callout .hint')]
    expect(hints).toHaveLength(1)
    expect(hints[0]!.closest('.callout')!.querySelector('.label')).toHaveTextContent('Much larger than your money')
  })

  it('says for a large size by risk that only a smaller amount at the stop brings it down', () => {
    expect(exposureHint('percent:50')).toMatch(/A smaller sizing, a budget or a lower leverage brings it down\.$/)
    expect(exposureHint(undefined)).toBe(exposureHint('percent:50'))
    expect(exposureHint('risk:200')).toMatch(/A smaller amount at the stop brings it down\.$/)
  })

  it('does not tell a Kelly sizing to lower the leverage, which leaves its size as it is', () => {
    for (const sizing of ['kelly', 'kelly:50']) expect(exposureHint(sizing)).toMatch(/A smaller sizing or a budget brings it down\.$/)
  })

  it.each(['uk', 'pl', 'de'] as const)('is said in %s, the hints too', async (language) => {
    const english = [...KINDS.map(([kind]) => warningTitle(kind)), exposureHint('percent:50'), exposureHint('risk:200'), exposureHint('kelly')]
    try {
      await changeLanguage(language)
      missing.clear()
      const said = [...KINDS.map(([kind]) => warningTitle(kind)), exposureHint('percent:50'), exposureHint('risk:200'), exposureHint('kelly')]

      expect([...missing]).toEqual([])
      expect(said.filter((words) => english.includes(words))).toEqual([])
      // Kinds that share a title in English share one here, and no others do.
      expect(said.map((words) => said.indexOf(words))).toEqual(english.map((words) => english.indexOf(words)))
    } finally {
      await changeLanguage('en')
    }
  })
})

describe('A start on a market that trades at weekends', () => {
  const sentFor = (sub: string) => sent.filter((args) => args[1] === sub || args[0] === sub).at(-1)!
  const choice = (args: string[]) => (args.includes('--weekends') ? args[args.indexOf('--weekends') + 1] : null)

  async function onBitcoin(user: ReturnType<typeof userEvent.setup>) {
    await bot.run(['market', 'add', 'BTCUSD', '1h'])
    show()
    await user.selectOptions(await screen.findByLabelText('Market'), await screen.findByRole('option', { name: 'BTCUSD 1h' }))
  }

  it('sends the switch to the signal, the check and the start, and says it before starting', async () => {
    const user = userEvent.setup()
    await onBitcoin(user)
    await user.click(screen.getByRole('switch', { name: 'Also at weekends' }))
    await user.click(screen.getByRole('button', { name: 'Preview the decision' }))
    await waitFor(() => expect(sent.some((args) => args[0] === 'signal')).toBe(true))
    expect(choice(sentFor('signal'))).toBe('off')
    await user.click(screen.getByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Not at weekends')).toBeInTheDocument()
    expect(within(sheet).getByText('At weekends')).toBeInTheDocument()
    expect(within(sheet).getByText('It does not trade on Saturdays and Sundays. Positions open on Friday stay open until Monday, and nobody looks after them.')).toBeInTheDocument()
    expect(choice(sentFor('check'))).toBe('off')

    await user.click(within(sheet).getByRole('button', { name: 'Start trading' }))
    await waitFor(() => expect(sent.some((args) => args[1] === 'start')).toBe(true))
    expect(choice(sentFor('start'))).toBe('off')
  })

  it('sends “on” when the switch is left alone', async () => {
    const user = userEvent.setup()
    await onBitcoin(user)
    await user.click(screen.getByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('Also at weekends')).toBeInTheDocument()
    expect(choice(sentFor('check'))).toBe('on')
  })

  it('says nothing about weekends for a market that is closed then', async () => {
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Start trading' }))

    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).queryByText(/at weekends/i)).not.toBeInTheDocument()
    expect(choice(sentFor('check'))).toBeNull()
  })
})
