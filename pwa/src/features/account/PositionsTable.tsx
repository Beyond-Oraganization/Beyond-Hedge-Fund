import { useState } from 'react'
import { useAction } from '../../api/bot.ts'
import { cmd } from '../../api/commands.ts'
import { parseIso } from '../../api/parse/format.ts'
import type { PositionSnapshot, SessionSnapshot } from '../../api/types.ts'
import { DataTable } from '../../components/DataTable.tsx'
import { ConfirmSheet } from '../../components/Sheet.tsx'
import { toast } from '../../components/Toasts.tsx'
import { Button, ButtonLink, EmptyState, MoreLink, Pill, Section } from '../../components/ui.tsx'
import { fmtMoney, fmtNumber, fmtPrice, fmtTime, tone } from '../../format.ts'
import { findBroker, type Broker } from '../accounts/brokers.ts'
import { useBrokers } from '../accounts/useBrokers.ts'
import { signedMoney } from './money.ts'

/**
 * What else closes with a position, where the broker keeps several trades as one. A client's list leaves out a broker the fund does not
 * offer them, though it may have added them an account there: then this says what may happen.
 */
function alsoCloses(broker: string, brokers: Broker[], { symbol, side }: PositionSnapshot): string | null {
  switch (findBroker(broker, brokers)?.positions) {
    case 'perOrder':
      return null
    case 'perSide':
      return `${broker} keeps one position per side: this closes your whole ${symbol} ${side} position.`
    case 'perSymbol':
      return `${broker} keeps all trades in ${symbol} as one position: this closes all of them on this account.`
    default:
      return `${broker} may keep all trades in ${symbol} as one position. If so, this closes all of them.`
  }
}

/**
 * The account's open positions and pending orders, each with Close (or Cancel order) behind a confirmation unless `closable` is
 * false (staff looking at a client's screen). `account` names the
 * account for the close (X-BeyondBot-Account) when the page shows one of several; `ordersLink` leads to the Orders screen, which
 * a client does not have.
 */
export function PositionsTable({ snapshot, account = null, ordersLink = '/orders', closable = true, where = null }: { snapshot: SessionSnapshot; account?: string | null; ordersLink?: string | null; closable?: boolean; where?: string | null }) {
  const run = useAction()
  const { brokers } = useBrokers()
  const [closing, setClosing] = useState<PositionSnapshot | null>(null)
  const converted = snapshot.positions.some((p) => p.isConverted)
  const unconverted = snapshot.positions.some((p) => !p.inAccountCurrency && !p.isPending)
  const atClose = snapshot.positions.some((p) => p.priceSource === 'lastClose')
  // Bot 2.12.0 on: what each position is worth and the margin it ties up; a bot from before sends neither, and the columns stay out.
  const margins = snapshot.positions.some((p) => p.exposure != null || p.margin != null)
  const estimated = snapshot.positions.some((p) => p.marginEstimated && p.margin != null)
  const currency = snapshot.account.currency
  const wider = closing && !closing.isPending ? alsoCloses(snapshot.account.broker, brokers, closing) : null
  return (
    <Section label={where ? `Open positions, ${where}` : 'Open positions'}>
      <div className="section-title">
        <h2 className="h2">Open positions</h2>
        {ordersLink ? <MoreLink to={ordersLink}>All orders</MoreLink> : null}
      </div>
      {snapshot.positions.length ? (
        <>
          <DataTable
            caption="Open positions and pending orders"
            rows={snapshot.positions}
            rowKey={(p) => p.id}
            columns={[
              { key: 'symbol', header: 'Symbol', card: 'title', render: (p) => p.symbol },
              { key: 'side', header: 'Side', card: 'sub', render: (p) => <Pill tone={p.side === 'Buy' ? 'solid' : undefined}>{p.side}</Pill> },
              { key: 'size', header: 'Size', align: 'right', render: (p) => fmtNumber(p.quantity) },
              { key: 'entry', header: 'Entry', align: 'right', render: (p) => fmtPrice(p.entryPrice) },
              {
                key: 'price',
                header: 'Price',
                align: 'right',
                // A last close (the market is closed, or has not ticked yet) is marked, so it is not read as live.
                render: (p) => (p.priceSource === 'lastClose' ? <span title="Last close: no live price yet">{fmtPrice(p.currentPrice)} †</span> : fmtPrice(p.currentPrice)),
              },
              {
                key: 'pnl',
                header: 'Unrealized P/L',
                align: 'right',
                render: (p) =>
                  p.isPending ? (
                    'pending'
                  ) : (
                    <span className={tone(p.unrealizedProfit) ?? undefined}>
                      {signedMoney(p.unrealizedProfit, p.profitCurrency)}
                      {p.isConverted ? ' ≈' : !p.inAccountCurrency ? ' *' : ''}
                    </span>
                  ),
              },
              ...(margins
                ? [
                    { key: 'exposure', header: 'Exposure', align: 'right' as const, render: (p: PositionSnapshot) => fmtMoney(p.exposure, currency) },
                    {
                      key: 'margin',
                      header: 'Margin',
                      align: 'right' as const,
                      render: (p: PositionSnapshot) =>
                        p.marginEstimated && p.margin != null ? <span title="Worked out from the account’s leverage">≈ {fmtMoney(p.margin, currency)}</span> : fmtMoney(p.margin, currency),
                    },
                  ]
                : []),
              { key: 'opened', header: 'Opened (UTC)', render: (p) => fmtTime(parseIso(p.openedAt)) },
              { key: 'id', header: 'Id', render: (p) => p.id },
            ]}
            actions={
              closable
                ? (p) => (
                    <Button compact variant="ghost" onClick={() => setClosing(p)}>
                      {p.isPending ? 'Cancel order' : 'Close'}
                    </Button>
                  )
                : undefined
            }
          />
          {converted || unconverted || atClose || estimated ? (
            <p className="hint" style={{ marginTop: 12 }}>
              {[
                atClose && '† last close: the market is closed or has not ticked yet, so these positions are valued at their last price',
                converted && '≈ converted from the quote currency at current prices',
                estimated && `≈ before a margin: worked out from the account’s leverage, since ${snapshot.account.broker} does not report it per position`,
                unconverted && '* in the symbol’s quote currency (no conversion available), not included in equity',
              ]
                .filter(Boolean)
                .join('; ')}
            </p>
          ) : null}
        </>
      ) : (
        <EmptyState
          title="No open positions or pending orders."
          actions={ordersLink ? <ButtonLink to={ordersLink} variant="ghost">Place an order</ButtonLink> : undefined}
        />
      )}
      <ConfirmSheet
        open={closing !== null}
        onClose={() => setClosing(null)}
        title={closing?.isPending ? 'Cancel this order?' : 'Close this position?'}
        intro={`The bot asks ${snapshot.account.broker} ${snapshot.account.mode === 'Live' ? 'LIVE' : 'DEMO'} to ${closing?.isPending ? 'cancel the order' : 'close the position at the market price'}.${wider ? ` ${wider}` : ''}`}
        review={
          closing
            ? [
                ['Position', closing.id],
                ['Symbol', closing.symbol],
                ['Side', closing.side],
                ['Size', fmtNumber(closing.quantity)],
                ['Entry', fmtPrice(closing.entryPrice)],
                ['Unrealized', signedMoney(closing.unrealizedProfit, closing.profitCurrency)],
                ...(closing.margin != null ? [['Margin it frees', `${closing.marginEstimated ? '≈ ' : ''}${fmtMoney(closing.margin, currency)}`] as [string, string]] : []),
              ]
            : []
        }
        confirmLabel={closing?.isPending ? 'Cancel order' : 'Close position'}
        danger
        onConfirm={async () => {
          if (!closing) return
          await run(cmd.ordersClose(closing.id), { invalidate: ['orders-broker', 'orders-records', 'session-of'], account })
          toast.success(closing.isPending ? 'Order cancelled' : 'Position closed', `${closing.symbol} ${closing.id}`)
        }}
      />
    </Section>
  )
}
