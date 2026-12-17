import { marketLabel } from '../api/intervals.ts'
import type { MarketIdJson, SessionData } from '../api/types.ts'
import { brokerLabel } from '../features/accounts/brokers.ts'

/**
 * Where a session's signals come from (Beyond-Bot-Bybit ADR 0011): an account can trade on another account's candles, so a
 * session has two markets, the one its orders go to (`market`) and the one its strategy reads. They are the same without a
 * data source, and for a bot from before them.
 */
export const signalMarket = (session: { market: MarketIdJson; data?: SessionData | null }): MarketIdJson => session.data?.market ?? session.market

/** "XAUUSD 1h at cTrader, through gold-demo"; a client is not told through whose account. */
export const signalWords = (data: SessionData) => `${marketLabel(data.market)} at ${brokerLabel(data.broker)}${data.from ? `, through ${data.from}` : ''}`
