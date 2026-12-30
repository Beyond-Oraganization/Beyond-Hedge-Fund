/**
 * The bot's HTTP command API, as Api/CommandResult.cs serializes it (camelCase, nulls written), and the
 * session snapshot that `session --json` prints (Session/SessionSnapshot.cs, Trading/TradingEvents.cs,
 * Strategies/*.cs; enums as names, TimeSpan in .NET's "c" format, decimals as numbers).
 */

export type TextBlock = { type: 'text'; text: string }
export type TableBlock = { type: 'table'; title: string | null; columns: string[]; rows: string[][] }
export type GridBlock = { type: 'grid'; rows: string[][] }
export type SectionBlock = { type: 'section'; title: string; blocks: OutputBlock[] }
export type OutputBlock = TextBlock | TableBlock | GridBlock | SectionBlock

/**
 * What failed, in a sentence, and how to fix it. `code` is what the app decides by (the bot's Api/ErrorCodes.cs: the sentence may be
 * shown in another language or rewritten); `about` says which market for `market-missing`. A bot from before codes sends neither.
 */
export type CommandError = { message: string; hint: string | null; code?: string | null; about?: ErrorAbout | null }
export type ErrorAbout = { symbol: string; interval: string }

export type CommandResult = {
  /** The command as run, with passwords and credential values shown as ***. */
  command: string
  exitCode: number
  ok: boolean
  /** How long the command ran, without its wait in the bot's queue. */
  elapsedMs: number
  output: string
  blocks: OutputBlock[]
  error: CommandError | null
  json: unknown
  /** The trading account the command acted on; null when the connection holds none (or the bot predates accounts). */
  account?: string | null
  /** Only in the answer to the login that created this device's connection: its token. */
  connection?: string | null
}

/** Cli/ErrorReporter.cs */
export const ExitCode = { Success: 0, Failure: 1, Usage: 2, NotSignedIn: 3, Cancelled: 130 } as const

/** ISO 8601, UTC ("…Z"). */
export type Iso = string
/** .NET TimeSpan "c" format: [-][d.]hh:mm:ss[.fffffff] */
export type Span = string

export type IntervalName =
  | 'OneMinute'
  | 'ThreeMinutes'
  | 'FiveMinutes'
  | 'FifteenMinutes'
  | 'ThirtyMinutes'
  | 'OneHour'
  | 'TwoHours'
  | 'FourHours'
  | 'SixHours'
  | 'EightHours'
  | 'TwelveHours'
  | 'OneDay'
  | 'ThreeDays'
  | 'OneWeek'
  | 'OneMonth'

export type MarketIdJson = { symbol: string; interval: IntervalName }
export type OrderSide = 'Buy' | 'Sell' | 'None'
export type OrderStatus = 'New' | 'PartiallyFilled' | 'Filled' | 'Canceled' | 'Rejected' | 'None'
export type OrderType = 'Market' | 'Limit' | 'StopLoss' | 'TakeProfit' | 'None'

export type AccountSnapshot = {
  broker: string
  mode: 'Demo' | 'Live'
  accountId: string | null
  balance: number | null
  currency: string
  equity: number | null
  equityIsComplete: boolean
  unrealizedProfit: number | null
  changeSinceStart: number | null
  changeSinceStartPercent: number | null
  leverage: number | null
  exposure: number
  updatedAt: Iso | null
  error: string | null
  /**
   * Bot 2.12.0 on (ADR 0010): the margin the open positions tie up (the broker's figures, or estimated from the account's
   * leverage), the equity less it, and the equity over it in percent (null without margin). A bot from before sends none.
   */
  marginUsed?: number | null
  freeMargin?: number | null
  marginLevel?: number | null
  /** What to know about the balance, e.g. other coins there that the bot does not count (bot 2.13.0); null for nothing. */
  note?: string | null
}

export type PositionSnapshot = {
  id: string
  symbol: string
  side: OrderSide
  quantity: number
  entryPrice: number
  currentPrice: number | null
  unrealizedProfit: number | null
  profitCurrency: string
  inAccountCurrency: boolean
  isConverted: boolean
  isPending: boolean
  openedAt: Iso
  /**
   * Where the price comes from (bot 2.5): "quote" (live), "lastClose" (the newest stored candle's close: the market is closed or
   * has not ticked yet), or null (none). A bot from before sends none.
   */
  priceSource?: 'quote' | 'lastClose' | null
  /** Bot 2.12.0 on: what the position is worth and the margin it ties up, in the account's currency. */
  exposure?: number | null
  margin?: number | null
  /** The margin is worked out from the account's leverage: the broker does not report one per position. */
  marginEstimated?: boolean
}

export type SessionStats = {
  user: string | null
  startedAt: Iso
  uptime: Span
  startBalance: number | null
  tradesOpened: number
  tradesClosed: number
  realizedProfit: number
  wins: number
  losses: number
}

/**
 * A close names its side; a bot from before rules closed the newest position of any side ('CloseNewest'). A bot from
 * before position sizing also sent the share of the balance an open spends; since, the session's `sizing` says it.
 */
export type Signal = { action: 'None' | 'Open' | 'Close' | 'CloseNewest'; side: OrderSide; balanceShare?: number }
/** `isLevel`: a price level the candle was compared with, such as a band (bots from before rules send no flag). */
export type InsightValue = { name: string; value: number; isLevel?: boolean }
export type StrategyInsight = { signal: Signal; reason: string; values: InsightValue[] }

export type Candle = {
  openTime: Iso
  closeTime: Iso
  open: number
  high: number
  low: number
  close: number
  volume: number
  isFlat?: boolean
  range?: number
}

export type OrderJson = {
  orderId: string
  symbol: string
  quantity: number
  price: number
  status: OrderStatus
  type: OrderType
  side: OrderSide
  createdAt: Iso
}

export type TradeExecuted = { market: MarketIdJson; strategy: string; action: 'Opened' | 'Closed'; order: OrderJson; time: Iso }

export type TickOutcome = 'Evaluated' | 'Preview' | 'NoNewCandle' | 'MarketClosed' | 'Failed'

export type TickReport = {
  market: MarketIdJson
  strategy: string
  time: Iso
  outcome: TickOutcome
  candle: Candle | null
  insight: StrategyInsight | null
  candlesAdded: number
  trade: TradeExecuted | null
  elapsed: Span
  nextTickAt: Iso
  error: string | null
}

/** The numbers behind a Kelly percent: a backtest's closed trades (Sizing/KellyEstimate.cs). */
export type KellyEstimate = {
  trades: number
  wins: number
  losses: number
  /** The average return of the winning trades per unit of position value (0.012 is +1.2 %). */
  averageWin: number
  /** The average size of the losing trades' returns, positive. */
  averageLoss: number
  winProbability: number
  lossProbability: number
  payoffRatio: number | null
  /** Kelly in percent. */
  percent: number | null
  whyUnusable: string | null
}

/** How a running session sizes its positions (Sizing/PositionSizing.cs). */
export type SessionSizing = {
  method: 'Percent' | 'Fixed' | 'Kelly' | 'Risk'
  /** Fixed: the amount per position; Percent and Kelly: the percent of the balance; Risk: the amount lost at the stop. */
  value: number
  /** Where a Kelly percent came from; null for the other methods. */
  kelly: { estimate: KellyEstimate; shareOfKelly: number; backtestId: number; backtestedAt: Iso; from: Iso; to: Iso } | null
}

export type TradingSessionState = {
  /** The session's name (several can trade one market); a bot from before names sends none: use `sessionName`. */
  name?: string
  market: MarketIdJson
  strategy: string
  parameters: Record<string, number>
  /** The rules it trades by, in order (a bot from before rules sends none). */
  rules?: string[]
  /** How it sizes its positions (a bot from before sizing sends none: half the balance). */
  sizing?: SessionSizing
  startedAt: Iso
  ticks: number
  trades: number
  lastTick: TickReport | null
  lastError: string | null
  lastErrorAt: Iso | null
  nextTickAt: Iso
  /** What it trades with (bot 2.4.0): none trades the whole balance, with no limit on positions at once. */
  budget?: SessionBudget | null
  /**
   * Bot 2.12.0 on: the leverage it sizes at, as `--leverage` took it: "broker" (what the broker gives), a number capping it
   * ("10" is at most 1:10), or "1" for none (every session started before). A bot from before sends none.
   */
  leverage?: string
  /**
   * Where its strategy's candles come from when that is another account's broker (bot 2.13.0, ADR 0011); null when they are the
   * traded market's own. `market` is then only where its orders go: use `signalMarket` for the one it reads.
   */
  data?: SessionData | null
  /** For one leg of a pair (bot 2.17.0 on): the symbol and the name of the session that trades the other, and whether that one is the first. */
  pair?: { symbol: string; session: string; isFirst: boolean } | null
}

/** Trading/SessionData.cs: the account (empty for a client), its broker and the market there that a session's strategy reads. */
export type SessionData = { from: string; broker: string; market: MarketIdJson }

/** Trading/TradingEvents.cs BudgetView: what a session was given and, once read, what it carries now (null until then). */
export type SessionBudget = {
  amount: number
  currency: string
  since: Iso
  results?: number | null
  money?: number | null
  size?: number | null
  quantity?: number | null
  room?: number | null
  open?: number | null
  canOpen?: boolean | null
  /** All of it in a sentence. */
  text?: string | null
}

export type BrokerConnection = { isConnected: boolean; connectedSince: Iso | null; lastLatency: Span | null; lastError: string | null }

export type DatabaseHealth = {
  isConnected: boolean
  server: string
  database: string
  schemaVersion: number
  serverVersion: string | null
  latency: Span
  error: string | null
}

export type MarketFreshness = { market: MarketIdJson; candles: number; newestOpenTime: Iso | null; age: Span | null }

export type SystemSnapshot = {
  version: string
  processUptime: Span
  broker: BrokerConnection
  database: DatabaseHealth | null
  databaseCheckedAt: Iso | null
  markets: MarketFreshness[]
  managedMemoryBytes: number
  workingSetBytes: number
  logPath: string | null
}

export type SessionSnapshot = {
  time: Iso
  account: AccountSnapshot
  positions: PositionSnapshot[]
  stats: SessionStats
  strategies: TradingSessionState[]
  system: SystemSnapshot
}
