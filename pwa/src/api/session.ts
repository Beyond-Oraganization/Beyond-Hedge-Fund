import type { CommandResult, SessionSnapshot, TradingSessionState } from './types.ts'
import { parsed, unreadable, type Parsed } from './parse/blocks.ts'
import { z } from './zod.ts'
import { t } from '../language/index.ts'

/** A session's name: its own, or the strategy's for a bot from before names (one session per market). */
export const sessionName = (session: { name?: string; strategy: string }) => session.name ?? session.strategy

/** What the bot accepts as a session name (TradingSupervisor.ValidName): 1 to 40 letters, digits, spaces, '.', '_', '-'. */
export const SESSION_NAME = /^[\p{L}\p{N} ._-]{1,40}$/u

const num = z.number()
const numOrNull = z.number().nullable()
const str = z.string()
const strOrNull = z.string().nullable()
const market = z.object({ symbol: str, interval: str })
// A bot from before position sizing sends the share of the balance an open spends; one since sends none.
const signal = z.object({ action: str, side: str, balanceShare: num.optional() })
const kellyEstimate = z.object({
  trades: num,
  wins: num,
  losses: num,
  averageWin: num,
  averageLoss: num,
  winProbability: num,
  lossProbability: num,
  payoffRatio: numOrNull,
  percent: numOrNull,
  whyUnusable: strOrNull,
})
const sizing = z.object({
  method: str,
  value: num,
  kelly: z.object({ estimate: kellyEstimate, shareOfKelly: num, backtestId: num, backtestedAt: str, from: str, to: str }).nullable(),
})
// A session's budget (Trading/TradingEvents.cs BudgetView, bot 2.4.0): what it was given and, once read from the order
// records, what it carries now. A session without one trades the whole balance; a bot from before budgets sends none.
const budget = z.object({
  amount: num,
  currency: str,
  since: str,
  results: numOrNull.optional(),
  money: numOrNull.optional(),
  size: numOrNull.optional(),
  quantity: numOrNull.optional(),
  room: numOrNull.optional(),
  open: numOrNull.optional(),
  canOpen: z.boolean().nullable().optional(),
  text: strOrNull.optional(),
})
const insight = z.object({ signal, reason: str, values: z.array(z.object({ name: str, value: num, isLevel: z.boolean().optional() })) })
const candle = z.object({ openTime: str, closeTime: str, open: num, high: num, low: num, close: num, volume: num })
const order = z.object({ orderId: str, symbol: str, quantity: num, price: num, status: str, type: str, side: str, createdAt: str })

const tick = z.object({
  market,
  strategy: str,
  time: str,
  outcome: str,
  candle: candle.nullable(),
  insight: insight.nullable(),
  candlesAdded: num,
  trade: z.object({ market, strategy: str, action: str, order, time: str }).nullable(),
  elapsed: str,
  nextTickAt: str,
  error: strOrNull.optional().default(null),
})

/** What the app needs from `session --json`; extra fields from a newer bot are ignored. */
export const SessionSchema = z.object({
  time: str,
  account: z.object({
    broker: str,
    mode: str,
    accountId: strOrNull,
    balance: numOrNull,
    currency: str,
    equity: numOrNull,
    equityIsComplete: z.boolean(),
    unrealizedProfit: numOrNull,
    changeSinceStart: numOrNull,
    changeSinceStartPercent: numOrNull,
    leverage: numOrNull,
    exposure: num,
    updatedAt: strOrNull,
    error: strOrNull,
    // The margin the open positions tie up, what is left, and the margin level (bot 2.12.0); a bot from before sends none.
    marginUsed: numOrNull.optional(),
    freeMargin: numOrNull.optional(),
    marginLevel: numOrNull.optional(),
    note: strOrNull.optional(),
  }),
  positions: z.array(
    z.object({
      id: str,
      symbol: str,
      side: str,
      quantity: num,
      entryPrice: num,
      currentPrice: numOrNull,
      unrealizedProfit: numOrNull,
      profitCurrency: str,
      inAccountCurrency: z.boolean(),
      isConverted: z.boolean(),
      // Where the price comes from: a live quote, or the last stored close (a closed or quiet market). A bot from before sends none.
      priceSource: z.enum(['quote', 'lastClose']).nullish(),
      isPending: z.boolean(),
      openedAt: str,
      // What it is worth and the margin it ties up, estimated when the broker does not say (bot 2.12.0); none from before.
      exposure: numOrNull.optional(),
      margin: numOrNull.optional(),
      marginEstimated: z.boolean().optional(),
    }),
  ),
  stats: z.object({
    user: strOrNull,
    startedAt: str,
    uptime: str,
    startBalance: numOrNull,
    tradesOpened: num,
    tradesClosed: num,
    realizedProfit: num,
    wins: num,
    losses: num,
  }),
  strategies: z.array(
    z.object({
      // The session's name: several sessions can trade one market. A bot from before names sends none.
      name: str.optional(),
      market,
      strategy: str,
      parameters: z.record(z.string(), num),
      rules: z.array(str).optional(),
      // How it sizes its positions; a bot from before position sizing sends none.
      sizing: sizing.optional(),
      startedAt: str,
      ticks: num,
      trades: num,
      lastTick: tick.nullable(),
      lastError: strOrNull,
      lastErrorAt: strOrNull,
      nextTickAt: str,
      budget: budget.nullish(),
      // The leverage it sizes at, as --leverage took it ("broker", "10", "1"; bot 2.12.0); a bot from before sends none.
      leverage: str.optional(),
      // Where its signals come from when that is another account's broker (bot 2.13.0); none from a bot before.
      data: z.object({ from: str, broker: str, market }).nullish(),
      // One leg of a pair (bot 2.17.0): the session that trades the other.
      pair: z.object({ symbol: str, session: str, isFirst: z.boolean() }).nullish(),
    }),
  ),
  system: z.object({
    version: str,
    processUptime: str,
    broker: z.object({ isConnected: z.boolean(), connectedSince: strOrNull, lastLatency: strOrNull, lastError: strOrNull }),
    database: z
      .object({ isConnected: z.boolean(), server: str, database: str, schemaVersion: num, serverVersion: strOrNull, latency: str, error: strOrNull })
      .nullable(),
    databaseCheckedAt: strOrNull,
    markets: z.array(z.object({ market, candles: num, newestOpenTime: strOrNull, age: strOrNull })),
    managedMemoryBytes: num,
    workingSetBytes: num,
    logPath: strOrNull,
  }),
})

/** The sessions from a `session strategies --json` answer (one account's), checked. */
export function parseStrategies(result: CommandResult): Parsed<TradingSessionState[]> {
  const checked = SessionSchema.shape.strategies.safeParse(result.json)
  if (!checked.success) return unreadable(t`The sessions have an unexpected shape: ${checked.error.issues[0]?.path.join('.') ?? ''}`)
  return parsed(checked.data as unknown as TradingSessionState[])
}

/** The snapshot from a `session --json` answer, checked; null fields from a broker that never answered are fine. */
export function parseSession(result: CommandResult): Parsed<SessionSnapshot> {
  const checked = SessionSchema.safeParse(result.json)
  if (!checked.success) return unreadable(t`The session snapshot has an unexpected shape: ${checked.error.issues[0]?.path.join('.') ?? ''}`)
  return parsed(checked.data as unknown as SessionSnapshot)
}

/**
 * The bot cannot build its session view when two or more markets are loaded (Session/SystemProbe.cs sorts
 * MarketId, which has no ordering). Recognised so the app can explain it instead of showing a bare error.
 */
export const isOrderingBug = (message: string | null | undefined) => /Failed to compare two elements in the array/i.test(message ?? '')
