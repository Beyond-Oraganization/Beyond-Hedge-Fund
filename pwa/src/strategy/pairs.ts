import type { StrategyInput } from '../api/commands.ts'
import { sessionName } from '../api/session.ts'
import type { TradingSessionState } from '../api/types.ts'
import type { MarketRow } from '../api/parse/markets.ts'
import type { StrategyDefinition } from '../api/parse/strategies.ts'

/**
 * Strategies that trade two symbols against each other (bot 2.17.0 on, its ADR 0027): one is bought while the other is
 * sold. The bot's catalog says which do (`against`, the second symbol of the strategy's own market); both symbols are read
 * at one interval.
 */

/** The symbols that can stand against `market` ("XAUUSD 1h"): stored at its interval, and not itself. */
export function secondSymbols(markets: MarketRow[], market: string): string[] {
  const [symbol, interval] = market.split(' ')
  return [...new Set(markets.filter((m) => m.interval && m.interval === interval && m.symbol !== symbol).map((m) => m.symbol))]
}

/**
 * The second symbol to begin with: the strategy's own beside its own first one, and none beside another, which would be a
 * pair nobody asked for (the bot goes by the same rule). Undefined for a strategy of one market.
 */
export function firstSecond(definition: StrategyDefinition | undefined, markets: MarketRow[], market: string): string | undefined {
  if (!definition?.against) return undefined
  const usual = market.split(' ')[0] === definition.defaultMarket?.symbol ? definition.against : ''
  return secondSymbols(markets, market).includes(usual) ? usual : ''
}

/** "XAUUSD 1h", or "XAUUSD 1h against XAGUSD". */
export const marketWords = (market: string, against?: string | null) => (against ? `${market} against ${against}` : market)

export const inputMarket = (input: Pick<StrategyInput, 'symbol' | 'interval' | 'against'>) => marketWords(`${input.symbol} ${input.interval}`, input.against)

type Session = Pick<TradingSessionState, 'name' | 'strategy' | 'pair'>

/**
 * What a session is called as a strategy: for one leg of a pair the name its two sessions share ("metals" of "metals A" and
 * "metals B"), by which the bot stops both.
 */
export const strategyOf = (session: Session) => (session.pair ? sessionName(session).replace(/ [AB]$/, '') : sessionName(session))

/** A pair's two sessions are one strategy: every session but the second leg of a pair whose first is there too. */
export const onceEach = <T extends Session>(sessions: T[]): T[] =>
  sessions.filter((session) => !(session.pair?.isFirst && sessions.some((other) => sessionName(other) === session.pair!.session)))
