import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createBot, type MockBot } from '../../../mock-bot/bot.mjs'
import { createClients, type MockClients } from '../../../mock-bot/clients.mjs'
import { createDataSources } from '../../../mock-bot/data-sources.mjs'
import { createMenu, type MockMenu } from '../../../mock-bot/menu.mjs'
import { createPeople } from '../../../mock-bot/people.mjs'
import { createPublished, type MockPublished } from '../../../mock-bot/published.mjs'
import { queryClient } from '../../api/bot.ts'
import type { CommandResult } from '../../api/types.ts'
import { useConnections } from '../../state/connections.ts'
import ClientStrategies from './ClientStrategies.tsx'
import { LimitsCard } from './LimitsCard.tsx'
import { limitsArgs, offered, offerLink, sizingWords } from './menu.ts'
import MenuEditor from './MenuEditor.tsx'

/**
 * Step 16 of docs/fund-app-redesign-plan.md: a client's Strategies (what trades for them, Stop, Add from the menu within their
 * limits), the owner's Strategy menu, and a client's Limits, against the mock bot (bot.mjs, menu.mjs) over MSW. As
 * mock-bot/server.mjs does, a start or check from the menu becomes the bot's own arguments, with a client's limits first, and a
 * command acts on the account it names (X-BeyondBot-Account).
 */
const BOT_URL = 'https://fund.test:8443'
let bot: MockBot
let clients: MockClients
let menu: MockMenu
let published: MockPublished
let person: { login: string; role: string } | null = null
let sent: string[][] = []
/** The account each trading command named, in order. */
let traded: { command: string; account: string | null }[] = []
/** Accounts the trading process does not have open: the bot answers 403 for them. */
let closed: string[] = []

const result = (args: string[], answer: Omit<CommandResult, 'command' | 'elapsedMs' | 'ok'>) =>
  HttpResponse.json({ command: args.join(' '), elapsedMs: 3, ...answer, json: answer.json ?? null, ok: answer.exitCode === 0 } satisfies CommandResult)

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    let { args } = (await request.json()) as { args: string[] }
    const account = request.headers.get('X-BeyondBot-Account')
    sent.push(args)
    if (args[0] === 'trading') traded.push({ command: args[1]!, account })
    if (account && closed.includes(account))
      return HttpResponse.json({ command: args.join(' '), exitCode: 2, ok: false, elapsedMs: 1, output: '', blocks: [], error: { message: `You cannot reach the account '${account}'.`, hint: null }, json: null }, { status: 403 })
    const reach = person ? clients.reachOf(person) : ['demo']
    const connection = { accounts: reach, current: reach[0] ?? null }
    if (args[0] === 'menu' || (args[0] === 'clients' && args[1] === 'limits')) return result(args, menu.run(args, person))
    if (args[0] === 'published') return result(args, published.run(args, person))
    let check: { refusal: string | null; largest: number | null } | null = null
    if (args[0] === 'trading' && args.includes('--setup')) {
      const acting = bot.accountOf(account ?? connection.current!)
      const expanded = menu.expand(args, person, { ...acting, sessions: acting.sessions.map((session) => session.name) })
      if ('answer' in expanded) return result(args, expanded.answer)
      if (expanded.check?.refusal && args[1] === 'start') return result(args, { exitCode: 1, output: '', blocks: [], error: { message: expanded.check.refusal, hint: null }, json: null })
      ;({ args, check } = expanded)
    }
    const answer = await bot.run(args, { connection, account })
    if (check && answer.json && typeof answer.json === 'object') {
      const json = answer.json as Record<string, unknown>
      json.largestBudget = check.largest
      if (check.refusal) Object.assign(json, { wouldStart: false, refusal: check.refusal })
    }
    return result(args, answer)
  }),
)

const Address = () => <output aria-label="Address">{useLocation().search}</output>

let n = 0
function show(element: ReactElement, path = '/') {
  const id = `menu-${++n}`
  // A person's connection says it is a person's, as the app's sign-in makes it: a refusal (403) is then the fund's, not an ended connection.
  const signedIn = person ? { person: { ...person, name: person.login, role: person.role as 'client' } } : {}
  useConnections.setState({ loaded: true, connections: [{ id, name: 'Fund', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0, ...signedIn }], activeId: id, keys: { [id]: 'k'.repeat(40) } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        {element}
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  clients = createClients(createPeople().roleOf)
  const sources = createDataSources(() => clients.managed())
  bot = createBot({ ticking: false, seed: 3, addDelayMs: 0, dataSources: () => sources })
  menu = createMenu({ clientOf: (login) => clients.clientOf(login) })
  published = createPublished({ setupOf: (id) => menu.setup(id), sees: (who) => !who || who.role !== 'client' || Boolean(who.trusted) })
  person = null
  sent = []
  traded = []
  closed = []
})
afterEach(() => {
  cleanup()
  queryClient.clear()
})
afterAll(() => server.close())

const sentStart = () => sent.find((args) => args[0] === 'trading' && args[1] === 'start')

describe('A client’s Strategies', () => {
  beforeEach(() => {
    person = { login: 'carol', role: 'client' }
  })

  it('shows what trades for them and the setups the fund offers them, in words', async () => {
    show(<ClientStrategies />)

    const running = await screen.findByRole('region', { name: 'Trading for you' })
    // Started by the fund, not from the menu: no bot name ("sample") for a client, and what it trades in plain words.
    expect(await within(running).findByText('A strategy run by the fund')).toBeInTheDocument()
    expect(within(running).getByText(/^Gold · since /)).toBeInTheDocument()
    expect(within(running).queryByText(/Result so far/)).not.toBeInTheDocument()
    const offers = screen.getByRole('region', { name: 'Add a strategy' })
    expect(await within(offers).findByText('Gold trend, steady')).toBeInTheDocument()
    expect(within(offers).getByText('Euro range, careful')).toBeInTheDocument()
    expect(within(offers).getByText('25% of the budget per position.')).toBeInTheDocument()
    expect(within(offers).getByText('Careful')).toBeInTheDocument()
  })

  it('says how the fund tested a setup: its newest published backtest, in figures only', async () => {
    show(<ClientStrategies />)

    const offers = await screen.findByRole('region', { name: 'Add a strategy' })
    const gold = (await within(offers).findByText('Gold trend, steady')).closest('li')!
    expect(await within(gold).findByText(/Tested from 2024-01-01 to 2026-11-01: \+41\.20%, 86 trades, 59\.3% of them won, deepest fall 9\.4%\./)).toBeInTheDocument()
    expect(within(gold).getByText('Gold 2024–2026.')).toBeInTheDocument()
    const euro = within(offers).getByText('Euro range, careful').closest('li')!
    expect(within(euro).queryByText(/Tested from/)).toBeNull()
  })

  it('checks a budget against their limits, refuses one too large in the bot’s words, and starts one that fits', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)

    await user.click(await screen.findByRole('button', { name: 'Choose Gold trend, steady' }))
    const budget = screen.getByLabelText(/^Budget/)
    expect(await screen.findByText(/^At most [\d,]+\.\d\d EUR on this account\./)).toBeInTheDocument()

    await user.type(budget, '9000')
    await user.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText('It would not start')).toBeInTheDocument()
    expect(screen.getByText(/^A budget of 9,000\.00 EUR is more than your largest here/)).toBeInTheDocument()

    await user.clear(budget)
    await user.type(budget, '2000')
    await user.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText('It would start')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start Gold trend, steady' }))

    expect(await screen.findByText(/^Gold trend, steady is trading for you with 2,000\.00 EUR\./)).toBeInTheDocument()
    expect(sentStart()).toEqual(['trading', 'start', '--setup', '1', '--budget', '2000'])
    // The new session, under the menu's name.
    expect(await within(screen.getByRole('region', { name: 'Trading for you' })).findByText('Gold trend, steady')).toBeInTheDocument()
  })

  it('reads a budget typed with a decimal comma, says so under the field, and starts with exactly that', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)
    await user.click(await screen.findByRole('button', { name: 'Choose Gold trend, steady' }))
    const budget = await screen.findByLabelText('Budget, in EUR')

    await user.type(budget, '1.000')
    expect(budget).toHaveAccessibleDescription(/^Do you mean 1000 or 1\? Write 1000 or 1\.00\./)
    traded = []
    await user.click(screen.getByRole('button', { name: 'Check' }))
    expect(traded).toEqual([])
    expect(budget).toBeInvalid()
    expect(budget).toHaveFocus()

    await user.type(budget, ',50')
    expect(budget).toHaveAccessibleDescription(/^= 1,000\.50 EUR/)
    await user.click(screen.getByRole('button', { name: 'Check' }))
    await user.click(await screen.findByRole('button', { name: 'Start Gold trend, steady' }))

    expect(await screen.findByText(/^Gold trend, steady is trading for you with 1,000\.50 EUR\./)).toBeInTheDocument()
    expect(sentStart()).toEqual(['trading', 'start', '--setup', '1', '--budget', '1000.5'])
  })

  it.each(['1.000', '0.005', '1000,505', 'abc'])('offers no Start for “%s” after a check without a budget: that would trade the whole balance', async (typed) => {
    menu.run(['clients', 'limits', '1', '--max-budget-percent', 'none'], null)
    const user = userEvent.setup()
    show(<ClientStrategies />)
    await user.click(await screen.findByRole('button', { name: 'Choose Gold trend, steady' }))
    await user.click(await screen.findByRole('button', { name: 'Check' }))
    expect(await screen.findByRole('button', { name: 'Start Gold trend, steady' })).toBeInTheDocument()

    await user.type(screen.getByLabelText('Budget, in EUR'), typed)

    expect(screen.queryByRole('button', { name: 'Start Gold trend, steady' })).not.toBeInTheDocument()
    expect(screen.queryByText('It would start')).not.toBeInTheDocument()
    expect(sentStart()).toBeUndefined()
  })

  it('does not scold while an amount is being typed, only once the field is left', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)
    await user.click(await screen.findByRole('button', { name: 'Choose Gold trend, steady' }))
    const budget = await screen.findByLabelText('Budget, in EUR')
    const NEEDED = /An amount above 0, in the account’s currency/

    // Half of "1 000,50".
    await user.type(budget, '1 0')
    expect(budget).toBeValid()
    expect(screen.queryByText(NEEDED)).not.toBeInTheDocument()
    await user.tab()
    expect(budget).toBeInvalid()
    expect(budget).toHaveAccessibleDescription(NEEDED)
    // What they may use stays there beside the mistake.
    expect(await screen.findByText(/^At most [\d,]+\.\d\d EUR on this account\./)).toBeInTheDocument()

    await user.type(budget, '00,50')
    expect(budget).toHaveAccessibleDescription(/^= 1,000\.50 EUR/)
  })

  it('stops a strategy after asking in place, saying what stays open', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)

    await user.click(await screen.findByRole('button', { name: 'Stop the strategy run by the fund' }))
    const ask = screen.getByRole('group', { name: 'Stop the strategy run by the fund?' })
    expect(ask).toHaveTextContent(/It won’t open new trades\./)
    await user.click(within(ask).getByRole('button', { name: 'Stop it' }))

    await waitFor(() => expect(sent).toContainEqual(['trading', 'stop', '--name', 'sample']))
    expect(await screen.findByText('Nothing trades for you right now')).toBeInTheDocument()
  })

  it('keeps it running when they change their mind', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)

    await user.click(await screen.findByRole('button', { name: 'Stop the strategy run by the fund' }))
    await user.click(screen.getByRole('button', { name: 'Keep it running' }))

    expect(screen.queryByRole('group', { name: 'Stop the strategy run by the fund?' })).not.toBeInTheDocument()
    expect(sent.some((args) => args[1] === 'stop')).toBe(false)
  })
})

describe('A client’s Strategies with two accounts', () => {
  const CTRADER = 'cTrader · Demo'
  const BYBIT = 'Bybit · Demo'
  /** Links carol a Bybit account beside her cTrader one: c1-bybit-1, which is also the one the bot takes when none is named. */
  const addBybit = (mode = 'Demo') => {
    const added = clients.addAccount(['fund', 'add-account', '--broker', 'Bybit', '--mode', mode, '--confirm-live', '--client', '1', '--json'], null)
    bot.openAccount((added.json as { login: string }).login)
  }
  const startOn = (account: string) => bot.run(['trading', 'start', 'sample', '--name', 'Gold trend steady', '--budget', '1000', '-d', '--live'], { connection: { accounts: [account], current: account } })
  const trading = () => screen.findByRole('region', { name: 'Trading for you' })
  const choose = async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole('button', { name: 'Choose Gold trend, steady' }))
  const tradeOn = (name: string) => within(screen.getByRole('group', { name: 'Trade on' })).getByRole('radio', { name })

  beforeEach(() => {
    person = { login: 'carol', role: 'client' }
    addBybit()
  })

  it('shows what trades on each, under its name', async () => {
    await startOn('c1-bybit-1')
    show(<ClientStrategies />)

    const ctrader = within(await trading()).findByRole('region', { name: CTRADER })
    expect(await within(await ctrader).findByText('A strategy run by the fund')).toBeInTheDocument()
    const bybit = within(await trading()).getByRole('region', { name: BYBIT })
    expect(await within(bybit).findByText('Gold trend, steady')).toBeInTheDocument()
    expect(within(bybit).queryByText('A strategy run by the fund')).not.toBeInTheDocument()
  })

  it('narrows to one, keeps that in the address, and goes back to all', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)
    const shown = within(await screen.findByRole('group', { name: 'Show' }))
    expect(shown.getByRole('radio', { name: 'All' })).toBeChecked()

    await user.click(shown.getByRole('radio', { name: BYBIT }))

    expect(within(await trading()).queryByRole('region', { name: CTRADER })).not.toBeInTheDocument()
    expect(await screen.findByText('Nothing trades on this account right now.')).toBeInTheDocument()
    expect(screen.getByLabelText('Address')).toHaveTextContent('?account=c1-bybit-1')
    await user.click(shown.getByRole('radio', { name: 'All' }))
    expect(within(await trading()).getByRole('region', { name: CTRADER })).toBeInTheDocument()
    expect(screen.getByLabelText('Address')).toHaveTextContent('')
  })

  it('asks which account to trade on before anything else, with none picked for them', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)

    await choose(user)

    expect(tradeOn(CTRADER)).not.toBeChecked()
    expect(tradeOn(BYBIT)).not.toBeChecked()
    expect(screen.queryByLabelText(/^Budget/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check' })).not.toBeInTheDocument()
    expect(traded).toEqual([])
  })

  it('checks and starts on the account picked, with its own money, and nothing reaches the other', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)
    await choose(user)

    await user.click(tradeOn(CTRADER))
    expect(await screen.findByText(/^At most 4,005\.14 EUR on this account\./)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Budget, in EUR'), '1500')
    await user.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText('It would start')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: `Start on ${CTRADER}` }))

    expect(await screen.findByText(/^Gold trend, steady is trading for you on cTrader · Demo with 1,500\.00 EUR\./)).toBeInTheDocument()
    expect(new Set(traded.map((command) => command.account))).toEqual(new Set(['demo']))
    expect(bot.accountOf('demo').sessions.map((session) => session.name)).toEqual(['sample', 'Gold trend steady'])
    expect(bot.accountOf('c1-bybit-1').sessions).toEqual([])
  })

  it('forgets a check when the account changes: it was about the other account’s money', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)
    await choose(user)
    await user.click(tradeOn(CTRADER))
    await user.type(screen.getByLabelText('Budget, in EUR'), '1500')
    await user.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText('It would start')).toBeInTheDocument()

    await user.click(tradeOn(BYBIT))

    expect(screen.queryByText('It would start')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Start on/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument()
    expect(await screen.findByText(/^At most 2,000\.00 USDT on this account\./)).toBeInTheDocument()
  })

  it('starts with the account the page is narrowed to, as “Choose a strategy” on its page does', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />, '/my-strategies?account=c1-bybit-1')

    await choose(user)

    expect(tradeOn(BYBIT)).toBeChecked()
    expect(await screen.findByLabelText('Budget, in USDT')).toBeInTheDocument()
  })

  it('stops a strategy on its own account, and leaves the one of the same name on the other', async () => {
    const user = userEvent.setup()
    await startOn('c1-bybit-1')
    await startOn('demo')
    show(<ClientStrategies />)

    await user.click(await screen.findByRole('button', { name: `Stop Gold trend, steady on ${CTRADER}` }))
    await user.click(within(screen.getByRole('group', { name: `Stop Gold trend, steady on ${CTRADER}?` })).getByRole('button', { name: 'Stop it' }))

    await waitFor(() => expect(traded).toEqual([{ command: 'stop', account: 'demo' }]))
    await waitFor(() => expect(screen.queryByRole('button', { name: `Stop Gold trend, steady on ${CTRADER}` })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: `Stop Gold trend, steady on ${BYBIT}` })).toBeInTheDocument()
  })

  it('says which account could not be read, and still shows the other', async () => {
    closed = ['c1-bybit-1']
    show(<ClientStrategies />)

    expect(await screen.findByText(`Your strategies on ${BYBIT} could not be loaded`)).toBeInTheDocument()
    expect(await within(await trading()).findByText('A strategy run by the fund')).toBeInTheDocument()
  })

  it('is warned and asked by the bot for real money on the Live account only', async () => {
    const user = userEvent.setup()
    addBybit('Live')
    menu.run(['clients', 'limits', '1', '--live', 'yes'], null)
    show(<ClientStrategies />)
    await choose(user)

    await user.click(tradeOn(CTRADER))
    expect(screen.queryByText('This account trades real money')).not.toBeInTheDocument()
    await user.click(tradeOn('Bybit · Live'))
    expect(screen.getByText('This account trades real money')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Budget, in USDT'), '1000')
    await user.click(screen.getByRole('button', { name: 'Check' }))
    await user.click(await screen.findByRole('button', { name: 'Start on Bybit · Live' }))

    expect(await screen.findByText(/^Gold trend, steady is trading for you on Bybit · Live/)).toBeInTheDocument()
    expect(sentStart()).toEqual(['trading', 'start', '--setup', '1', '--budget', '1000', '--live'])
    expect(traded.at(-1)).toEqual({ command: 'start', account: 'c1-bybit-2' })
  })
})

describe('A client’s Strategies without the questions of several accounts', () => {
  beforeEach(() => {
    person = { login: 'carol', role: 'client' }
  })

  it('does not ask which account when there is one, and still names it to the bot', async () => {
    const user = userEvent.setup()
    show(<ClientStrategies />)
    await user.click(await screen.findByRole('button', { name: 'Choose Gold trend, steady' }))

    expect(await screen.findByLabelText('Budget, in EUR')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Show' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Trade on' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'cTrader · Demo' })).not.toBeInTheDocument()
    await waitFor(() => expect(traded).toEqual([{ command: 'check', account: 'demo' }]))
  })

  it('says so when no account is linked yet, and offers nothing to start', async () => {
    clients.run(['clients', 'unlink', '1', '--account', 'demo'])
    show(<ClientStrategies />)

    expect(await screen.findByText('No trading account is linked to you yet')).toBeInTheDocument()
    expect(await screen.findByText('Gold trend, steady')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Choose/ })).not.toBeInTheDocument()
  })
})

describe('The owner’s Strategy menu', () => {
  it('lists the setups, withdraws one, and changes another’s words', async () => {
    const user = userEvent.setup()
    show(<MenuEditor />, '/menu')

    await user.click((await screen.findAllByRole('button', { name: 'Withdraw Euro range, careful' }))[0]!)
    expect(await screen.findByText(/^Menu setup 2 is withdrawn/)).toBeInTheDocument()
    expect((await screen.findAllByText('Withdrawn')).length).toBeGreaterThan(0)

    await user.click(screen.getAllByRole('button', { name: 'Change words of Gold trend, steady' })[0]!)
    const name = screen.getAllByLabelText('Name clients read')[0]!
    await user.clear(name)
    await user.type(name, 'Gold trend, calm')
    await user.click(screen.getByRole('button', { name: 'Save words' }))
    expect(await screen.findByText(/^Menu setup 1 is now: Gold trend, calm/)).toBeInTheDocument()
  })

  it('adds a setup from the strategy form, with the words clients read', async () => {
    const user = userEvent.setup()
    show(<MenuEditor />, '/menu')

    const form = await screen.findByRole('region', { name: 'Add a setup' })
    await user.click(await within(form).findByRole('button', { name: 'Add to the menu' }))
    expect(within(form).getByText('Give the setup a name clients read.')).toBeInTheDocument()

    await user.type(within(form).getByLabelText('Name clients read'), 'Gold dips, bold')
    await user.type(within(form).getByLabelText('What it does, and when it loses'), 'Buys deeper dips with larger positions.')
    await user.selectOptions(within(form).getByLabelText('Risk'), 'bold')
    await user.click(within(form).getByRole('button', { name: 'Add to the menu' }))

    expect(await screen.findByText(/^Added menu setup 3: Gold dips, bold \(bold\)/)).toBeInTheDocument()
    const add = sent.find((args) => args[0] === 'menu' && args[1] === 'add')!
    expect(add).toEqual(expect.arrayContaining(['sample', '--symbol', 'XAUUSD', '--interval', '1h', '--name', 'Gold dips, bold', '--risk', 'bold']))
  })

  it('takes a backtest offered to clients, filled in', async () => {
    const link = offerLink({ strategy: 'sample', symbol: 'XAUUSD', interval: '1h', params: { length: 30 }, rules: ['open long on cross down below 2'], sizing: 'percent:10' })
    show(<MenuEditor />, link)

    expect(await screen.findByRole('region', { name: 'Offer this backtest to clients' })).toBeInTheDocument()
    expect(screen.getByText('From your backtest')).toBeInTheDocument()
  })
})

describe('A client’s Limits', () => {
  it('shows what the client may start and saves a change', async () => {
    const user = userEvent.setup()
    show(<LimitsCard client={1} />)

    const euro = await screen.findByRole('checkbox', { name: /Euro range, careful/ })
    expect(euro).toBeChecked()
    expect(screen.getByLabelText('Largest budget (% of the balance)')).toHaveValue('40')
    await user.click(euro)
    await user.type(screen.getByLabelText('Largest budget (amount)'), '3000')
    await user.click(screen.getByRole('button', { name: 'Save limits' }))

    expect(await screen.findByText(/^Limits saved/)).toBeInTheDocument()
    expect(sent.find((args) => args[1] === 'limits' && args.includes('--setups'))).toEqual(
      ['clients', 'limits', '1', '--setups', '1', '--max-budget', '3000', '--max-budget-percent', '40', '--max-sessions', '2', '--live', 'no', '--json'],
    )
  })

  describe('typed the way people write amounts at home', () => {
    const budget = () => screen.findByLabelText('Largest budget (amount)')
    const save = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Save limits' }))
    const saved = () => sent.find((args) => args[1] === 'limits' && args.includes('--setups'))
    const sentAs = (option: string) => saved()?.[saved()!.indexOf(option) + 1]

    it.each([
      ['1000,50', '= 1,000.50 EUR', '1000.5'],
      ['1.000,50', '= 1,000.50 EUR', '1000.5'],
      ['0,01', '= 0.01 EUR', '0.01'],
      ['3,000', '= 3,000.00 EUR', '3000'],
    ])('“%s” stands under the field as “%s” and reaches the bot as %s', async (typed, understood, argument) => {
      const user = userEvent.setup()
      show(<LimitsCard client={1} currencies={['EUR']} />)

      await user.type(await budget(), typed)
      expect(await budget()).toHaveAccessibleDescription(understood)
      await save(user)

      expect(await screen.findByText(/^Limits saved/)).toBeInTheDocument()
      expect(sentAs('--max-budget')).toBe(argument)
    })

    it('names every currency of a client with accounts in several: the amount counts in each account’s own', async () => {
      const user = userEvent.setup()
      show(<LimitsCard client={1} currencies={['EUR', 'USDT']} />)

      await user.type(await budget(), '1000,50')

      expect(await budget()).toHaveAccessibleDescription('= 1,000.50 on each account, in its own currency (EUR, USDT)')
    })

    it('saves nothing while the amount could be two, and says how to write either', async () => {
      const user = userEvent.setup()
      show(<LimitsCard client={1} currencies={['EUR']} />)

      await user.type(await budget(), '1.000')
      await save(user)

      expect(screen.getAllByText('Do you mean 1000 or 1? Write 1000 or 1.00.')).toHaveLength(1)
      expect(await budget()).toBeInvalid()
      expect(await budget()).toHaveFocus()
      expect(saved()).toBeUndefined()

      await user.clear(await budget())
      await user.type(await budget(), '1.000,00')
      await save(user)
      expect(await screen.findByText(/^Limits saved/)).toBeInTheDocument()
      expect(sentAs('--max-budget')).toBe('1000')
    })

    it('takes a decimal comma in the percent, and refuses half a session instead of saving 25', async () => {
      const user = userEvent.setup()
      show(<LimitsCard client={1} />)
      const percent = await screen.findByLabelText('Largest budget (% of the balance)')
      const sessions = screen.getByLabelText('Sessions at once')
      await user.clear(percent)
      await user.type(percent, '12,5%')
      expect(percent).toHaveAccessibleDescription('= 12.5')
      await user.clear(sessions)
      await user.type(sessions, '2,5')
      await save(user)

      expect(sessions).toHaveAccessibleDescription('A whole number, e.g. 2, or empty for no limit.')
      expect(saved()).toBeUndefined()

      await user.clear(sessions)
      await save(user)
      expect(await screen.findByText(/^Limits saved/)).toBeInTheDocument()
      expect([sentAs('--max-budget-percent'), sentAs('--max-sessions')]).toEqual(['12.5', 'none'])
    })
  })

  it.each([
    ['Largest budget (amount)', 'ten', 'An amount above 0, e.g. 3000, or empty for no limit.'],
    ['Largest budget (% of the balance)', '12,5,1', 'A percent, e.g. 40, or empty for no limit.'],
    ['Sessions at once', '2.000', 'A whole number, e.g. 2, or empty for no limit.'],
  ])('%s: “%s” is refused, and never saved as no limit', async (label, typed, why) => {
    const user = userEvent.setup()
    show(<LimitsCard client={1} />)
    const field = await screen.findByLabelText(label)
    await user.clear(field)
    await user.type(field, typed)
    await user.click(screen.getByRole('button', { name: 'Save limits' }))

    expect(field).toHaveAccessibleDescription(why)
    expect(field).toHaveFocus()
    expect(sent.some((args) => args[1] === 'limits' && args.includes('--setups'))).toBe(false)
  })

  it('sends “none” for an empty limit only: one that cannot be read reaches the bot as what it refuses', () => {
    const limits = (typed: string) => limitsArgs(1, [1], { budget: typed, percent: typed, sessions: typed }, false).slice(5, 11)
    expect(limits(' ')).toEqual(['--max-budget', 'none', '--max-budget-percent', 'none', '--max-sessions', 'none'])
    expect(limits('abc')).toEqual(['--max-budget', 'NaN', '--max-budget-percent', 'NaN', '--max-sessions', 'NaN'])
  })

  it('says a client without limits may start nothing', async () => {
    show(<LimitsCard client={2} />)

    expect(await screen.findByText('No limits yet: this client may start nothing')).toBeInTheDocument()
  })
})

describe('the menu’s words and links', () => {
  it('hands a backtest over and back', () => {
    const input = { strategy: 'sample', symbol: 'XAUUSD', interval: '1h', params: { length: 30 }, rules: ['open long on cross down below 2'], sizing: 'kelly:50' }
    const config = offered(new URLSearchParams(offerLink(input).split('?')[1]).get('offer'))
    expect(config).toMatchObject({ strategy: 'sample', market: 'XAUUSD 1h', rules: ['open long on cross down below 2'] })
    expect(offered('not base64 json')).toBeNull()
  })

  it.each([
    ['percent:25', '25% of the budget per position'],
    ['fixed:500', '500 per position'],
    ['kelly:50', 'Kelly sizing (50% of it)'],
  ])('%s', (sizing, words) => {
    expect(sizingWords(sizing)).toBe(words)
  })
})

describe('A menu setup on a market that trades at weekends', () => {
  it('is added with the choice of the switch', async () => {
    await bot.run(['market', 'add', 'BTCUSD', '1h'])
    const user = userEvent.setup()
    show(<MenuEditor />, '/menu')
    const form = await screen.findByRole('region', { name: 'Add a setup' })
    await user.selectOptions(await within(form).findByLabelText('Market'), await within(form).findByRole('option', { name: 'BTCUSD 1h' }))
    await user.click(within(form).getByRole('switch', { name: 'Also at weekends' }))
    await user.type(within(form).getByLabelText('Name clients read'), 'Coin, weekdays')
    await user.type(within(form).getByLabelText('What it does, and when it loses'), 'Buys dips on weekdays.')
    await user.click(within(form).getByRole('button', { name: 'Add to the menu' }))

    await waitFor(() => expect(sent.some((args) => args[0] === 'menu' && args[1] === 'add')).toBe(true))
    const add = sent.find((args) => args[0] === 'menu' && args[1] === 'add')!
    expect(add).toEqual(expect.arrayContaining(['--symbol', 'BTCUSD', '--weekends', 'off']))
  })
})
