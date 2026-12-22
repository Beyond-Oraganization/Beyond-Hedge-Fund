// A fair bot's portfolios (Fund/Portfolios.cs, Fund/Statements.cs, Fund/Activity.cs in Beyond-Bot-Bybit), from what happened on its
// accounts: the value it recorded each hour, the trades it closed, the deposits, and strategies started and stopped. portfolio.mjs
// answers the same commands with one made-up history, which the tests know; here a visitor of the demo sees their own.
import { option } from './policy.mjs'

const DAY = 86_400_000
const HOUR = 3600_000
const MONTH = /^(\d{4})-(\d{2})$/
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z')
const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10)
const round = (value, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits
const answer = (json, text, args) => ({ exitCode: 0, output: args.includes('--json') ? JSON.stringify(json, null, 2) : text, blocks: [{ type: 'text', text }], error: null, json: args.includes('--json') ? json : null })
const failed = (message) => ({ exitCode: 1, output: message, blocks: [], error: { message, hint: null }, json: null })

/** The days with what was paid in on each and how the money grew since the first, deposits left out (ADR 0004). */
function daysOf({ values, flows }) {
  let growth = 1
  return values.map(({ date, value, at }, i) => {
    // What is there on the first day is where it starts, not a deposit into it.
    const cashFlow = i ? round(flows.filter((flow) => dateOf(flow.at) === date).reduce((sum, flow) => sum + flow.amount, 0)) : 0
    if (i && values[i - 1].value > 0) growth *= (value - cashFlow) / values[i - 1].value
    return { date, value, cashFlow, growth, at }
  })
}
const between = (from, to) => (from && to && from !== to ? round(to.growth / from.growth - 1, 6) : null)

/** `accounts()`: the caller's ({ login, currency, balance }). `client`: whose statements these are ({ id, name }). */
export function createLedger(bot, accounts) {
  const mine = (args) => {
    const asked = option(args, '--account')?.toLowerCase()
    return accounts().filter(({ login }) => !asked || login === asked)
  }
  const unknown = (args) => (option(args, '--account') != null && !mine(args).length ? failed(`'${option(args, '--account')}' is not one of your accounts.`) : null)
  const flowOf = (login, currency) => (flow, i) => ({ id: i + 1, account: login, at: iso(flow.at), amount: flow.amount, kind: flow.amount < 0 ? 'withdrawal' : 'deposit', currency, source: 'broker', note: flow.note ?? null, createdBy: null })

  function portfolioOf({ login, currency, balance }) {
    const ledger = bot.ledgerOf(login)
    const days = daysOf(ledger)
    const last = days.at(-1)
    const at = (ms) => days.find((day) => day.date === dateOf(ms))
    const today = bot.now()
    const month = new Date(today).toISOString().slice(0, 7)
    const hour = iso(Math.floor(today / HOUR) * HOUR)
    return {
      login, currency, value: last?.value ?? null, balance, valuedAt: last ? iso(Math.floor(last.at / HOUR) * HOUR) : null,
      returns: { today: between(at(today - DAY), last), month: between(days.findLast((day) => day.date.slice(0, 7) < month) ?? days[0], last), sinceStart: between(days[0], last) },
      series: days.map((day) => ({ date: day.date, value: day.value, cashFlow: day.cashFlow, return: round(day.growth - 1, 6) })),
      cashFlows: ledger.flows.map(flowOf(login, currency)), cashFlowsConfirmedUntil: hour,
    }
  }

  function statementOf({ login, currency }, from, end) {
    const within = (at) => at >= from && at < end
    const ledger = bot.ledgerOf(login)
    const days = daysOf(ledger)
    const inMonth = days.filter((day) => within(Date.parse(day.date)))
    const opening = days.findLast((day) => Date.parse(day.date) < from) ?? inMonth[0] ?? null
    const closing = inMonth.at(-1) ?? null
    const flows = ledger.flows.filter((flow) => within(flow.at))
    const sum = (list) => round(list.reduce((total, amount) => total + amount, 0))
    // Paid in after the opening value: the first day's own money is the opening.
    const moved = sum(inMonth.filter((day) => day !== opening).map((day) => day.cashFlow))
    const trades = ledger.trades.filter((trade) => within(trade.closedAt))
    const counted = (list) => ({ trades: list.length, wins: list.filter((trade) => trade.result > 0).length, losses: list.filter((trade) => trade.result < 0).length })
    return {
      login, currency,
      opening: opening?.value ?? null, openingAt: opening ? iso(opening.at) : null, closing: closing?.value ?? null, closingAt: closing ? iso(closing.at) : null,
      deposits: sum(flows.filter((flow) => flow.amount > 0).map((flow) => flow.amount)), withdrawals: -sum(flows.filter((flow) => flow.amount < 0).map((flow) => flow.amount)) || 0,
      change: opening && closing ? round(closing.value - opening.value - moved) : null, return: between(opening, closing), cashFlowsConfirmed: true,
      ...counted(trades), realized: sum(trades.map((trade) => trade.result)),
      strategies: [...new Set(trades.map((trade) => trade.strategy))].map((name) => {
        const own = trades.filter((trade) => trade.strategy === name)
        return { name, ...counted(own), result: sum(own.map((trade) => trade.result)) }
      }),
      tradeList: trades.map((trade) => ({ openedAt: iso(trade.openedAt), closedAt: iso(trade.closedAt), symbol: trade.symbol, side: trade.side.toLowerCase(), quantity: trade.quantity, entryPrice: trade.entryPrice, result: trade.result, strategy: trade.strategy })),
      cashFlows: flows.map(flowOf(login, currency)),
      events: ledger.events.filter((event) => within(event.at)).map((event) => ({ at: iso(event.at), text: event.text })),
      days: inMonth.map((day) => ({ date: day.date, value: day.value, cashFlow: day.cashFlow, return: opening ? round(day.growth / opening.growth - 1, 6) : null })),
    }
  }

  return {
    portfolio: (args) => {
      const list = mine(args).map(portfolioOf)
      return unknown(args) ?? answer({ accounts: list }, list.map((account) => `${account.login}: ${account.value} ${account.currency}`).join('\n'), args)
    },

    activity(args) {
      const items = mine(args).flatMap(({ login }) => {
        const { trades, flows, events } = bot.ledgerOf(login)
        return [
          ...trades.map((trade) => ({ at: trade.closedAt, kind: 'close', text: `Closed ${trade.symbol} ${trade.side.toLowerCase()} ${trade.quantity} at a ${trade.result < 0 ? 'loss' : 'gain'} of ${Math.abs(trade.result).toFixed(2)}`, amount: trade.result })),
          ...flows.map((flow) => ({ at: flow.at, kind: 'cashFlow', text: `${flow.amount < 0 ? 'Withdrawal' : 'Deposit'}${flow.note ? `: ${flow.note}` : ''}`, amount: flow.amount })),
          ...events.map((event) => ({ at: event.at, kind: 'strategy', text: event.text, amount: null })),
        ].map((item) => ({ ...item, account: login }))
      })
      const list = items.sort((a, b) => b.at - a.at).slice(0, Number(option(args, '--last') ?? 50)).map((item) => ({ ...item, at: iso(item.at) }))
      return unknown(args) ?? answer(list, list.map((item) => item.text).join('\n'), args)
    },

    statement(args, client) {
      const now = bot.now()
      const first = accounts().flatMap(({ login }) => bot.ledgerOf(login).values.slice(0, 1).map((day) => day.date.slice(0, 7))).sort()[0]
      const thisMonth = new Date(now).toISOString().slice(0, 7)
      if (args.includes('--list')) {
        const months = []
        for (let [year, month] = thisMonth.split('-').map(Number); first && `${year}-${String(month).padStart(2, '0')}` >= first; month > 1 ? month-- : (year--, (month = 12))) months.push(`${year}-${String(month).padStart(2, '0')}`)
        return answer({ clientId: client.id, client: client.name, months }, months.length ? `${client.name}: ${months.join(', ')}` : `No statement for ${client.name} yet.`, args)
      }
      const month = option(args, '--month')
      const [, year, number] = MONTH.exec(month ?? '') ?? []
      if (!year) return failed(month ? `'${month}' is not a month: write it 2026-10.` : 'Give the month: --month 2026-10 (or --list for the months there are).')
      const [from, end] = [Date.UTC(Number(year), Number(number) - 1, 1), Date.UTC(Number(year), Number(number), 1)]
      if (from > now) return failed(`${month} has not begun: a statement covers a month that has.`)
      const list = accounts().map((account) => statementOf(account, from, end))
      const totals = [...new Set(list.map((account) => account.currency))].map((currency) => {
        const own = list.filter((account) => account.currency === currency)
        const sum = (of) => (own.some((account) => account[of] == null) ? null : round(own.reduce((total, account) => total + account[of], 0)))
        return { currency, accounts: own.length, opening: sum('opening'), closing: sum('closing'), deposits: sum('deposits'), withdrawals: sum('withdrawals'), change: sum('change'), realized: sum('realized') }
      })
      const json = { clientId: client.id, client: client.name, month, from: iso(from), to: iso(Math.min(end, now)), isComplete: end <= now, generatedAt: iso(now), accounts: list, totals }
      return answer(json, `${client.name}, statement for ${month}`, args)
    },
  }
}
