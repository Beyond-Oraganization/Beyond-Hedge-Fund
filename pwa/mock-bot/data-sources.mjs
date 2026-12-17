// The mock bot's data sources (Trading/DataSources.cs, AccountFeed.cs and SymbolMatcher.cs, Cli/Commands/DataSourceCommands.cs in
// Beyond-Bot-Bybit; ADR 0011): whose candles an account's strategies read, `data-source list|set|map|unmap`, and which of an
// account's own symbols trades another broker's. With the real bot's rules and messages; nothing is set to start with.

/** What each broker trades, as `market symbols` lists it: name, base, quote and kind. */
export const BROKER_SYMBOLS = {
  CTrader: [
    ['EURPLN', 'EUR', 'PLN', 'Currency'],
    ['EURUSD', 'EUR', 'USD', 'Currency'],
    ['GBPUSD', 'GBP', 'USD', 'Currency'],
    ['USDJPY', 'USD', 'JPY', 'Currency'],
    ['XAGUSD', 'XAG', 'USD', 'Metal'],
    ['XAUUSD', 'XAU', 'USD', 'Metal'],
  ],
  Bybit: [
    ['BTCUSDT', 'BTC', 'USDT', 'Crypto'],
    ['ETHUSDT', 'ETH', 'USDT', 'Crypto'],
    ['XAGUSDT', 'XAG', 'USDT', 'Crypto'],
    ['XAUTUSDT', 'XAUT', 'USDT', 'Crypto'],
    ['XAUUSDT', 'XAU', 'USDT', 'Crypto'],
  ],
}
const symbolsOf = (broker) => (BROKER_SYMBOLS[broker] ?? BROKER_SYMBOLS.CTrader).map(([symbol, base, quote, kind]) => ({ symbol, base, quote, instrument: `${base}/${quote}`, kind }))
const shownName = (broker) => (broker === 'CTrader' ? 'cTrader' : broker)
const same = (a, b) => (a === 'USDT' ? 'USD' : a) === (b === 'USDT' ? 'USD' : b)

const answer = (text, json = null) => ({ exitCode: 0, output: json ? JSON.stringify(json, null, 2) : text, blocks: [{ type: 'text', text }], error: null, json })
const failed = (message) => ({ exitCode: 1, output: message, blocks: [], error: { message, hint: null }, json: null })

/** `managed()`: the managed accounts ({ login, broker, open }); `sessions()`: every session ({ account, name, data }). */
export function createDataSources(managed, sessions = () => []) {
  const sources = new Map() // login → the account its candles come from
  const links = new Map() // login → Map(data symbol → traded symbol)
  const accountOf = (login) => managed().find((m) => m.login === login?.toLowerCase())
  const linksOf = (login) => [...(links.get(login) ?? new Map())].sort(([a], [b]) => a.localeCompare(b)).map(([data, traded]) => ({ data, traded }))

  const view = (account) => {
    const from = sources.get(account.login) ?? null
    return {
      login: account.login, broker: account.open ? account.broker : null, from, fromBroker: from ? (accountOf(from)?.broker ?? null) : null, links: linksOf(account.login),
      sessionsOnAnotherSource: sessions().filter((s) => s.account === account.login && (s.data?.from ?? null) !== from).map((s) => s.name),
    }
  }

  /**
   * The symbol `login` trades for a strategy on `symbol`, and where that strategy's candles come from: null without a data
   * source. Throws the real bot's refusals as plain errors.
   */
  function marketsOf(login, symbol) {
    const from = sources.get(login?.toLowerCase())
    if (!from) return null
    const account = accountOf(login)
    const source = accountOf(from)
    if (!source) throw new Error("The account this one's candles come from is not managed any more, so it may be closed: manage it again (fund manage), or set another data source (data-source set).")
    const data = symbolsOf(source.broker).find((s) => s.symbol === symbol)
    if (!data) throw new Error(`This account's candles come from another account's broker, ${shownName(source.broker)}, which did not give ${symbol}: Unknown ${shownName(source.broker)} symbol: ${symbol}`)
    const own = symbolsOf(account?.broker)
    const linked = links.get(login.toLowerCase())?.get(symbol)
    const matches = linked ? own.filter((s) => s.symbol === linked)
      : [own.filter((s) => s.symbol === symbol), own.filter((s) => s.base === data.base && s.quote === data.quote), own.filter((s) => s.base === data.base && same(s.quote, data.quote))].find((fit) => fit.length) ?? []
    if (!matches.length)
      throw new Error(`${shownName(account?.broker)} has no symbol that matches ${symbol} (${data.instrument}) at ${shownName(source.broker)}. Name the one to trade: data-source map ${login} ${symbol} <SYMBOL>.`)
    const traded = matches[0]
    return {
      traded: traded.symbol, data: { from, broker: shownName(source.broker) },
      warning: traded.instrument === data.instrument ? null
        : `The signals come from ${symbol} (${data.instrument}) at ${shownName(source.broker)}, the orders go to ${traded.symbol} (${traded.instrument}) at ${shownName(account?.broker)}: their prices are not the same.`,
    }
  }

  return {
    marketsOf,
    /** A managed account's broker and mode, for the accounts `fund add-account` made; null for one that is not managed. */
    accountOf: (login) => accountOf(login) ?? null,
    /** `market symbols` of the account's own broker. */
    symbolsOf: (login) => symbolsOf(accountOf(login)?.broker ?? 'CTrader'),
    /** Why `login` may not stop being managed (DataSources.EnsureNobodyReadsAsync), or null. */
    readersOf(login) {
      const readers = [...sources].filter(([, from]) => from === login).map(([reader]) => `'${reader}'`)
      return readers.length ? `'${login}' gives the candles of ${readers.join(', ')}: set another data source there first (data-source set <LOGIN> --own, or --from another account).` : null
    },
    run(args) {
      const login = args[2]?.toLowerCase()
      const known = args[1] === 'list' || accountOf(login)
      if (!known) return failed(`No account '${args[2] ?? ''}'.`)
      switch (args[1]) {
        case 'list': {
          const all = managed().map(view)
          const text = all.map((s) => `${s.login}: candles from ${s.from ?? 'its own broker'}`).join('\n')
          return args.includes('--json') ? answer(text, all) : answer(text)
        }
        case 'set': {
          const at = args.indexOf('--from')
          const from = at >= 0 ? args[at + 1]?.toLowerCase() : args.find((a) => a.startsWith('--from='))?.slice(7).toLowerCase()
          if (args.includes('--own') === Boolean(from)) return failed('Give either --from <LOGIN> or --own.')
          if (!from) {
            return sources.delete(login)
              ? answer(`The strategies ${login} starts from now on read its own broker's candles. Those running keep the source they started with.`)
              : answer(`${login} reads its own broker's candles already.`)
          }
          if (from === login) return failed(`'${login}' reads its own broker's candles with: data-source set ${login} --own.`)
          if (!accountOf(from)) return failed(`'${from}' is not a managed account. A data source has to be, so the trading process keeps it open and opens it again after every restart: fund manage ${from}.`)
          sources.set(login, from)
          return answer(`The strategies ${login} starts from now on read ${from}'s candles, and trade ${login}'s own symbols. Those running keep the source they started with.`)
        }
        case 'map': {
          const [data, traded] = [args[3]?.toUpperCase(), args[4]?.toUpperCase()]
          const from = sources.get(login)
          if (!from) return failed(`'${login}' reads its own broker's candles, so it trades the symbol the signals come from. Set where they come from first: data-source set ${login} --from <LOGIN>.`)
          for (const [symbol, broker] of [[data, accountOf(from)?.broker], [traded, accountOf(login).broker]])
            if (!symbolsOf(broker).some((s) => s.symbol === symbol)) return failed(`Unknown ${shownName(broker)} symbol: ${symbol}`)
          if (!links.has(login)) links.set(login, new Map())
          links.get(login).set(data, traded)
          return answer(`On the signals of ${data}, ${login} trades ${traded} from the next start on.`)
        }
        case 'unmap': {
          const data = args[3]?.toUpperCase()
          if (!links.get(login)?.delete(data)) return failed(`${login} has no link for ${data}.`)
          return answer(`${data} has no link any more: ${login} trades the symbol that matches it.`)
        }
        default:
          return { ...failed(`Unknown command '${args[1] ?? ''}'.`), exitCode: 2 }
      }
    },
  }
}
