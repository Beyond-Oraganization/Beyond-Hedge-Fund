import { useEffect, useRef } from 'react'
import { marketLabel } from '../api/intervals.ts'
import { sessionName } from '../api/session.ts'
import type { OrderSide, SessionSnapshot, TradingSessionState } from '../api/types.ts'
import { toast } from '../components/Toasts.tsx'
import { fmtNumber, fmtPrice, fmtSignedMoney } from '../format.ts'
import { useSettings } from '../state/settings.ts'
import { onceEach } from '../strategy/pairs.ts'
import { say, t } from '../language/index.ts'

/** A system notification while the app runs in the background (asked for in Settings only), plus the toast. */
async function notify(title: string, body: string, tone: 'info' | 'success' | 'error') {
  toast.show({ tone, title, text: body })
  if (!useSettings.getState().notifications || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  if (document.visibilityState === 'visible') return
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration) await registration.showNotification(title, { body, icon: 'pwa-192x192.png', badge: 'pwa-64x64.png', tag: `${title}:${body}` })
    else new Notification(title, { body, icon: 'pwa-192x192.png' })
  } catch {
    // notifications blocked: the toast is enough
  }
}

/** One sentence a side: the word cannot be fitted into another language's sentence. */
const opened = (market: string, side: OrderSide) =>
  side === 'Buy' ? t`${market}: opened buy` : side === 'Sell' ? t`${market}: opened sell` : t`${market}: opened ${side.toLowerCase()}`

// By name as well: several strategies can trade one market, and two pairs often share a symbol.
const same = (a: TradingSessionState, b: TradingSessionState) => marketLabel(a.market) === marketLabel(b.market) && a.strategy === b.strategy && sessionName(a) === sessionName(b)

/**
 * Compares each new snapshot with the one before: there is no push channel from the bot, so this is how trades,
 * strategy errors, a stopped strategy, a lost broker and closes at the broker are noticed. Also sets the app
 * badge to the number of open positions where the platform supports it.
 */
export function useSnapshotAlerts(snapshot: SessionSnapshot | null) {
  const previous = useRef<SessionSnapshot | null>(null)
  useEffect(() => {
    if (!snapshot) return
    const before = previous.current
    previous.current = snapshot
    const badge = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
    const open = snapshot.positions.filter((p) => !p.isPending).length
    void (open ? badge.setAppBadge?.(open) : badge.clearAppBadge?.())?.catch(() => {})
    if (!before || before.stats.user !== snapshot.stats.user) return
    const currency = snapshot.account.currency

    let strategyClosed = false
    for (const session of snapshot.strategies) {
      const old = before.strategies.find((s) => same(s, session))
      const tick = session.lastTick
      if (tick?.trade && tick.time !== old?.lastTick?.time) {
        const order = tick.trade.order
        const market = marketLabel(session.market)
        if (tick.trade.action === 'Opened')
          void notify(opened(market, order.side), t`${fmtNumber(order.quantity)} ${order.symbol} @ ${fmtPrice(order.price)} by ${session.strategy}`, 'success')
        else {
          strategyClosed = true
          void notify(t`${market}: closed a position`, t`Position ${order.orderId} closed by ${session.strategy}`, 'info')
        }
      }
      if (session.lastError && session.lastErrorAt !== old?.lastErrorAt)
        void notify(t`${marketLabel(session.market)}: a tick failed`, say(session.lastError), 'error')
    }
    // A pair's two sessions stop as one strategy.
    for (const old of onceEach(before.strategies.filter((s) => !snapshot.strategies.some((now) => same(now, s)))))
      void notify(t`${old.pair ? `${marketLabel(old.market)} / ${old.pair.symbol}` : marketLabel(old.market)} stopped trading`, t`${old.strategy} is no longer running.`, 'info')

    if (before.system.broker.isConnected && !snapshot.system.broker.isConnected)
      void notify(t`Broker disconnected`, snapshot.system.broker.lastError ? say(snapshot.system.broker.lastError) : t`The bot lost its connection to the broker.`, 'error')

    const realized = snapshot.stats.realizedProfit - before.stats.realizedProfit
    if (Math.abs(realized) >= 0.005 && !strategyClosed)
      void notify(t`A position closed at the broker`, t`Realized ${fmtSignedMoney(realized, currency)}`, realized >= 0 ? 'success' : 'info')
  }, [snapshot])
}
