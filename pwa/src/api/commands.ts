/**
 * Every command the app sends, built in one place. Options take the `--option=value` form wherever a value
 * might start with "-" (passwords), and every command passes what a terminal would have asked for
 * (`-y` after the app's own confirmation, the strategy values with `-d`), because nobody can answer a question
 * over the API.
 */

export type SessionSection = 'account' | 'positions' | 'stats' | 'strategies' | 'system'

/** Whether a trading account trades real money. */
export type Mode = 'demo' | 'live'

export type StrategyInput = {
  strategy: string
  symbol: string
  /** The second symbol of a pair (bot 2.17.0 on), read at the same interval; none for a strategy of one market. */
  against?: string
  /** Interval code, e.g. "1h". */
  interval: string
  params: Record<string, number>
  /** The rules, in the order they are tried; none means the strategy's defaults. */
  rules?: string[]
  /** How big each position is, as `--sizing` takes it (`percent:25`, `fixed:500`, `kelly:50`); none means the bot's default. */
  sizing?: string
  /**
   * Whether it trades on Saturdays and Sundays (bot 2.16.0). Said only for a market that trades then: a bot from before does
   * not know the option, and left unsaid the engine and the bot go by different rules.
   */
  weekends?: boolean
}

/** Invariant decimal without grouping or exponent: what `decimal.TryParse(…, InvariantCulture)` reads. */
export const plainNumber = (value: number) =>
  value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 })

/**
 * A UTC date/time without "Z": the bot's option parser may turn a "Z" time into local time before it marks
 * the value as UTC, so the bare form is the safe one.
 */
export function utcArg(value: Date | number | string): string {
  const date = value instanceof Date ? value : new Date(value)
  return date.toISOString().slice(0, 19)
}

const strategyArgs = ({ strategy, symbol, against, interval, params, rules = [], weekends }: StrategyInput) => [
  strategy,
  '--symbol',
  symbol,
  ...(against ? ['--against', against] : []),
  '--interval',
  interval,
  ...Object.entries(params).flatMap(([name, value]) => ['--set', `${name}=${plainNumber(value)}`]),
  ...rules.flatMap((rule) => ['--rule', rule]),
  ...(weekends == null ? [] : ['--weekends', weekends ? 'on' : 'off']),
  '-d',
]

/** `--sizing` for the commands that size positions (backtest, trading start); `signal` has no such option. */
const sizingArgs = ({ sizing }: StrategyInput) => (sizing ? ['--sizing', sizing] : [])

/**
 * `--leverage` (bot 2.12.0 on): a number capping the leverage; none leaves the bot's default, the broker's, so the command
 * also runs on a bot from before.
 */
const leverageArgs = (leverage: string | null | undefined) => (leverage ? ['--leverage', leverage] : [])

const credentialArgs = (credentials: [string, string][]) => credentials.flatMap(([key, value]) => ['--credential', `${key}=${value}`])

export const cmd = {
  help: (path: string[] = []) => (path.length ? [...path, '--help'] : ['--help']),
  status: () => ['status'],
  session: (section?: SessionSection) => (section ? ['session', section, '--json'] : ['session', '--json']),

  /** Adds the account to this device's connection; the accounts signed in before stay signed in. */
  login: (login: string, password: string) => ['login', login, `--password=${password}`],
  /** Lets go of an account (the current one by default); with `stop`, also stops its strategies and disconnects it. */
  logout: (login?: string | null, stop = false) => ['logout', ...(login ? [login] : []), ...(stop ? ['--stop', '-y'] : [])],
  accounts: () => ['accounts', '--json'],
  /** Makes one of this connection's accounts the one commands act on. */
  use: (login: string) => ['use', login],
  /** Where an account can be added, and what each broker asks for (`broker` below takes its `name`). */
  brokers: () => ['brokers', '--json'],
  /** A new trading account; a live one only after the app's own confirmation (--confirm-live). */
  register: (login: string, password: string, broker: string, mode: Mode, credentials: [string, string][]) => [
    'register',
    login,
    `--password=${password}`,
    '--broker',
    broker,
    '--mode',
    mode,
    ...(mode === 'live' ? ['--confirm-live'] : []),
    ...credentialArgs(credentials),
  ],
  /**
   * A client's trading account in one step (`fund add-account`, Beyond-Bot-Bybit ADR 0009): registered, managed, checked with the
   * broker and linked. A client adds their own; staff name the client. A live one only after the app's own confirmation.
   */
  fundAddAccount: (broker: string, mode: Mode, credentials: [string, string][], client: number | null = null) => [
    'fund',
    'add-account',
    '--broker',
    broker,
    '--mode',
    mode,
    ...(mode === 'live' ? ['--confirm-live'] : []),
    ...credentialArgs(credentials),
    ...(client != null ? ['--client', String(client)] : []),
    '--json',
  ],
  credentials: (current: string, next: string | null, credentials: [string, string][]) => [
    'credentials',
    `--password=${current}`,
    ...(next ? [`--new-password=${next}`] : []),
    ...credentialArgs(credentials),
  ],

  clientRename: (id: number, name: string) => ['clients', 'rename', String(id), name],
  /** For good, after the app's own confirmation; the client's people and accounts stay. */
  clientDelete: (id: number) => ['clients', 'delete', String(id), '--yes'],

  /** Whose candles each account's strategies read (bot's ADR 0011); `from` null is the account's own broker's. */
  dataSourceList: () => ['data-source', 'list', '--json'],
  dataSourceSet: (login: string, from: string | null) => ['data-source', 'set', login, ...(from ? ['--from', from] : ['--own'])],
  /** On the signals of `data`, a symbol of its data source, the account trades its own `traded`. */
  dataSourceMap: (login: string, data: string, traded: string) => ['data-source', 'map', login, data, traded],
  dataSourceUnmap: (login: string, data: string) => ['data-source', 'unmap', login, data],

  /** As JSON (bot 2.16.0), which also says which markets trade at weekends; a bot from before answers with a usage error. */
  marketList: () => ['market', 'list', '--json'],
  marketListText: () => ['market', 'list'],
  /** What the account's broker trades (bot 2.13.0). */
  marketSymbols: () => ['market', 'symbols', '--json'],
  marketAdd: (symbol: string, interval: string) => ['market', 'add', symbol, interval],
  marketSync: (symbol?: string, interval?: string) => (symbol && interval ? ['market', 'sync', symbol, interval] : ['market', 'sync']),
  marketRemove: (symbol: string, interval?: string | null) => ['market', 'remove', symbol, ...(interval ? [interval] : []), '--yes'],

  candlesShow: (symbol: string, interval: string, { last, from, to }: { last?: number; from?: Date | number | null; to?: Date | number | null } = {}) => [
    'candles',
    'show',
    symbol,
    interval,
    ...(last ? ['--last', String(last)] : []),
    ...(from != null ? ['--from', utcArg(from)] : []),
    ...(to != null ? ['--to', utcArg(to)] : []),
  ],
  candlesOldest: (symbol: string, interval: string) => ['candles', 'oldest', symbol, interval],
  /**
   * A page of stored candles, oldest first, from `from` (the first stored when null): how this device copies a
   * market's history to backtest it (bot 2.1.0 or later).
   */
  candlesExport: (symbol: string, interval: string, from: Date | number | null, limit = 5000) => [
    'candles',
    'export',
    symbol,
    interval,
    '--limit',
    String(limit),
    ...(from != null ? ['--from', utcArg(from)] : []),
    '--json',
  ],

  strategies: () => ['strategies', '--json'],
  /** The catalog of a bot from before rules, which has no --json. */
  strategiesText: () => ['strategies'],
  signal: (input: StrategyInput) => ['signal', ...strategyArgs(input)],
  backtest: (input: StrategyInput, { balance, from, to }: { balance?: number; from?: Date | number | null; to?: Date | number | null } = {}) => [
    'backtest',
    ...strategyArgs(input),
    ...sizingArgs(input),
    ...(balance != null ? ['--balance', plainNumber(balance)] : []),
    ...(from != null ? ['--from', utcArg(from)] : []),
    ...(to != null ? ['--to', utcArg(to)] : []),
  ],

  /**
   * The Kelly sizing the bot would trade the setup with, `share` percent of Kelly (bot 2.1.0 or later): a device
   * backtest with Kelly sizing sizes by it, as live trading would.
   */
  kelly: (input: StrategyInput, share: number) => ['kelly', ...strategyArgs(input), '--share', plainNumber(share), '--json'],

  /**
   * Starts a strategy session, sized as `input.sizing` says. `name` names it (several can trade one market; a running
   * session of that name is replaced); without one the bot names it after the strategy. On a live account, `live`
   * confirms trading real money (--live) after the app's own confirmation.
   */
  tradingStart: (input: StrategyInput, live = false, name?: string | null, budget?: number | null, leverage?: string | null) => [
    'trading',
    'start',
    ...strategyArgs(input),
    ...sizingArgs(input),
    ...(name ? ['--name', name] : []),
    ...(budget != null ? ['--budget', plainNumber(budget)] : []),
    ...leverageArgs(leverage),
    ...(live ? ['--live'] : []),
  ],
  /**
   * What a start would trade with, without starting (bot 2.4.0): with a budget, its room and whether the balance carries it.
   * `name` is the session a start would replace, whose budget is not counted.
   */
  tradingCheck: (input: StrategyInput, name?: string | null, budget?: number | null, leverage?: string | null) => [
    'trading',
    'check',
    ...strategyArgs(input),
    ...sizingArgs(input),
    ...(name ? ['--name', name] : []),
    ...(budget != null ? ['--budget', plainNumber(budget)] : []),
    ...leverageArgs(leverage),
    '--json',
  ],
  tradingStop: (symbol?: string, interval?: string) => ['trading', 'stop', ...(symbol ? [symbol] : []), ...(symbol && interval ? [interval] : [])],
  /** Stops one session by name. */
  tradingStopSession: (name: string) => ['trading', 'stop', '--name', name],
  tradingStatus: () => ['trading', 'status'],

  ordersList: ({ broker = false, symbol }: { broker?: boolean; symbol?: string | null } = {}) => [
    'orders',
    'list',
    ...(broker ? ['--broker'] : []),
    ...(symbol ? ['--symbol', symbol] : []),
  ],
  ordersPlace: (symbol: string, side: 'buy' | 'sell', quantity: number) => ['orders', 'place', symbol, side, plainNumber(quantity), '--yes'],
  ordersClose: (id: string) => ['orders', 'close', id, '--yes'],
  ordersClear: () => ['orders', 'clear', '--yes'],
}

/** Commands that change the bot or the broker: the Console asks before sending them. */
export function isDestructive(args: string[]): boolean {
  const [first, second] = args.map((arg) => arg.toLowerCase())
  if (first === 'orders' && (second === 'place' || second === 'close' || second === 'clear')) return true
  if (first === 'market' && second === 'remove') return true
  if (first === 'trading' && (second === 'stop' || second === 'start')) return true
  if (first === 'logout' && args.some((arg) => arg === '--stop')) return true
  if (first === 'credentials') return true
  if (args.some((arg) => arg === '--live' || arg === '--confirm-live')) return true
  return false
}
