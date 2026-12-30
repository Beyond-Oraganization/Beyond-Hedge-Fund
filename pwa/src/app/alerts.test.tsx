import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionSnapshot, TradingSessionState } from '../api/types.ts'
import { toast } from '../components/Toasts.tsx'
import { useSnapshotAlerts } from './alerts.ts'

/** What one snapshot after another tells: here where several strategies share a market, as two pairs with one symbol do. */
const leg = (name: string, symbol: string, other: string, partner: string, isFirst: boolean) =>
  ({ name, market: { symbol, interval: 'OneHour' }, strategy: 'two', lastTick: null, lastErrorAt: null, pair: { symbol: other, session: partner, isFirst } }) as unknown as TradingSessionState
const pair = (name: string, first: string, second: string) => [leg(`${name} A`, first, second, `${name} B`, false), leg(`${name} B`, second, first, `${name} A`, true)]
const opened = (session: TradingSessionState, id: string) =>
  ({ ...session, lastTick: { time: '2026-12-01T09:00:05Z', trade: { action: 'Opened', order: { orderId: id, symbol: session.market.symbol, side: 'Buy', quantity: 1, price: 100 } } } }) as unknown as TradingSessionState
const snapshot = (strategies: TradingSessionState[]) =>
  ({ strategies, positions: [], account: { currency: 'EUR' }, stats: { user: 'demo', realizedProfit: 0 }, system: { broker: { isConnected: true } } }) as unknown as SessionSnapshot

const metals = pair('metals', 'XAUUSD', 'XAGUSD')
const platinum = pair('platinum', 'XAUUSD', 'XPTUSD')

describe('Alerts of strategies that share a market', () => {
  let shown: ReturnType<typeof vi.spyOn>
  const titles = () => shown.mock.calls.map(([one]: unknown[]) => (one as { title: string }).title)
  beforeEach(() => {
    shown = vi.spyOn(toast, 'show').mockImplementation(() => undefined as never)
  })
  afterEach(() => shown.mockRestore())

  it('says once that a pair stopped, also while another one trades on its first symbol', () => {
    const { rerender } = renderHook(({ now }) => useSnapshotAlerts(now), { initialProps: { now: snapshot([...metals, ...platinum]) } })
    rerender({ now: snapshot(platinum) })
    expect(titles()).toEqual(['XAUUSD 1h / XAGUSD stopped trading'])
  })

  it('tells each one’s own trades, and none twice', () => {
    const [first, second] = platinum as [TradingSessionState, TradingSessionState]
    const { rerender } = renderHook(({ now }) => useSnapshotAlerts(now), { initialProps: { now: snapshot([...metals, ...platinum]) } })
    rerender({ now: snapshot([...metals, opened(first, '7'), second]) })
    rerender({ now: snapshot([...metals, opened(first, '7'), second]) })
    expect(titles()).toEqual(['XAUUSD 1h: opened buy'])
  })
})
