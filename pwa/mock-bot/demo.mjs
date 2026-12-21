// The app's demo (src/demo, docs/adr/0013 in Beyond-Bot-Bybit): the mock bot as a client's fund, in a visitor's browser. The visitor is
// a client with two practice accounts and seventy days behind them; prices, trades and money are made up, and move by chance alone
// (`fair` in bot.mjs). Nothing here reaches the real bot.
import { createFund } from './core.mjs'
import { createLedger } from './ledger.mjs'
import { refusalFor } from './policy.mjs'

const DAY = 86_400_000
const WEEK_OF_HOURS = 7 * 24
/** What the demo keeps on the device, and how: another number starts it over, instead of reading what it would not understand. */
export const DEMO_VERSION = 1

const ACCOUNTS = [
  { login: 'practice-1', broker: 'CTrader', mode: 'Demo', open: true, sessions: 0, managedAt: '2026-01-01T00:00:00Z' },
  { login: 'practice-2', broker: 'Bybit', mode: 'Demo', open: true, sessions: 0, managedAt: '2026-01-01T00:00:00Z' },
]
const setup = (id, name, risk, description, market, parameters, rules, sizing) => ({ id, name, description, risk, strategy: 'sample', market, parameters, rules, sizing, backtestId: null, withdrawn: false, createdAt: '2026-01-01T00:00:00Z' })
const MENU = [
  setup(1, 'Gold trend, steady', 'steady', 'Buys gold when it dips and sells into strength. Loses in weeks when the dips keep going.', 'XAUUSD 1h', { length: 20, spread: 1, lines: 2 }, ['open long on cross down below 2', 'close long on cross up above 2'], 'percent:25'),
  setup(2, 'Euro range, careful', 'careful', 'Trades the euro back and forth inside its usual range, with small positions. Loses when the euro leaves the range.', 'EURUSD 4h', { length: 30, spread: 1, lines: 2 }, ['open long on cross down below 1', 'close long on cross up above 1'], 'percent:20'),
  setup(3, 'Bitcoin swings, bold', 'bold', 'Buys Bitcoin after sharp falls and sells after rises, day and night. Its value moves a lot, both ways.', 'BTCUSDT 1h', { length: 20, spread: 3, lines: 2 }, ['open long on cross down below 2', 'close long on cross up above 1'], 'percent:25'),
]
const LIMITS = [{ client: 1, setups: [1, 2, 3], maxBudget: null, maxBudgetPercent: 40, maxSessions: 2, liveAllowed: false, updatedAt: '2026-01-01T00:00:00Z' }]
/** A market of the menu as each broker calls it; what a broker does not have, nobody can trade there. */
const AT_BROKER = { cTrader: { XAUUSD: 'XAUUSD', EURUSD: 'EURUSD' }, Bybit: { XAUUSD: 'XAUUSDT', BTCUSDT: 'BTCUSDT' } }
const WHAT = { XAUUSD: 'gold', EURUSD: 'the euro', BTCUSDT: 'Bitcoin' }
const failed = (message) => ({ exitCode: 1, output: message, blocks: [], error: { message, hint: null }, json: null })

/** The demo's only person. They have no sign-in: whoever opens the app on this device is them. */
function visitorOf(name) {
  const person = { login: 'visitor', name, email: null, role: 'client', trusted: false }
  const notHere = () => failed('That is not part of the demo.')
  return {
    person,
    roleOf: (login) => (login === person.login ? person.role : null),
    refusal: refusalFor,
    me: (_, args, reach) => {
      const json = { via: 'person', login: person.login, name, email: null, role: person.role, device: null, endsAt: null, trusted: false, ...reach }
      return { exitCode: 0, output: args.includes('--json') ? JSON.stringify(json) : name, blocks: [], error: null, json: args.includes('--json') ? json : null }
    },
    signin: notHere,
    signout: notHere,
    keys: notHere,
    manage: notHere,
    withEmail: () => null,
  }
}

/** A menu setup's start or check, on the account it acts on: that broker's own market, and no more money at work than the budget. */
function placeOrder(args, { broker }) {
  const at = args.indexOf('--symbol') + 1
  const own = AT_BROKER[broker]?.[args[at]]
  if (!own) return { answer: failed(`${broker} does not trade ${WHAT[args[at]] ?? args[at]}. Choose your other account for this strategy.`) }
  return { args: [...args.slice(0, at), own, ...args.slice(at + 1), '--leverage', '1'] }
}

/**
 * `saved`: what `save()` gave, to go on with; `seed`: which prices a new one gets; `now`: when it is. `prepare()` brings a new or a saved
 * demo up to now, a week at a time, and gives the page its turn in between.
 */
export function createDemo({ name, seed, now = Date.now(), saved = null, ticking = true }) {
  const known = saved?.version === DEMO_VERSION ? saved : null
  const visitor = visitorOf(name)
  const caller = { kind: 'person', person: visitor.person, session: null, token: null }
  const fund = createFund({
    botOptions: {
      fair: true, saved: known?.bot ?? null, seed, start: now - 70 * DAY, signedIn: false, ticking, addDelayMs: 0,
      markets: [['XAUUSD', '1h', 400], ['EURUSD', '4h', 300], ['XAUUSDT', '1h', 400], ['BTCUSDT', '1h', 400]],
    },
    newPeople: () => visitor,
    parts: {
      clients: { managed: ACCOUNTS.map((account) => ({ ...account })), clients: [{ id: 1, name, createdAt: '2026-01-01T00:00:00Z', people: ['visitor'], accounts: ACCOUNTS.map((account) => account.login) }] },
      menu: { setups: MENU, limits: LIMITS },
      published: [],
      portfolio: createLedger,
      place: placeOrder,
    },
  })
  const { bot } = fund
  const run = (args, account) => fund.answer(args, { caller, account })
  const pause = () => new Promise((resolve) => setTimeout(resolve))
  /** Trades what passed, a week at a time. */
  async function goOn() {
    while (bot.catchUp(WEEK_OF_HOURS)) await pause()
  }

  /** Seventy days: the first money, the fund's first strategy after a day, and a second deposit. */
  async function begin() {
    const [ctrader, bybit] = ACCOUNTS.map((account) => account.login)
    for (const login of [ctrader, bybit]) bot.openAccount(login)
    bot.deposit(ctrader, 8000, 'First transfer')
    bot.deposit(bybit, 5000, 'First transfer')
    bot.advance(DAY)
    await goOn()
    await run(['trading', 'start', '--setup', '1', '--budget', '2000'], ctrader)
    bot.advance(40 * DAY)
    await goOn()
    bot.deposit(ctrader, 2000, 'Second transfer')
  }

  return {
    visitor: visitor.person,
    now: () => bot.now(),
    /** `time`: when it is for the visitor: the device's clock and the days they skipped. */
    async prepare(time = Date.now()) {
      if (!known) await begin()
      if (time > bot.now()) bot.advance(time - bot.now())
      await goOn()
    },
    /** A command of the app's, answered as the bot would (core.mjs): { status, body }. */
    answer(args, { account = null, signal } = {}) {
      // Somebody could take this for the real thing and paste their broker's keys.
      if (args[0] === 'fund' && args[1] === 'add-account')
        return Promise.resolve({ status: 200, body: { command: 'fund add-account', elapsedMs: 1, account: null, connection: null, ok: false, ...failed('The demo has two practice accounts of its own. Never type the keys of a real account here.') } })
      return fund.answer(args, { caller, account, signal })
    },
    /** Lets days pass. Gold and currencies rest at the weekend, so it goes on to Monday. Returns how many days it was. */
    async skip(days) {
      const target = new Date(bot.now() + days * DAY)
      const rest = { 6: 2, 0: 1 }[target.getUTCDay()] ?? 0
      bot.advance((days + rest) * DAY)
      await goOn()
      return days + rest
    },
    save: () => ({ version: DEMO_VERSION, bot: bot.save() }),
    stop: () => fund.stop(),
  }
}
