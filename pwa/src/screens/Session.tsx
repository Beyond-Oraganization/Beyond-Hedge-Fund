import { useCommand } from '../api/bot.ts'
import { cmd } from '../api/commands.ts'
import { intervalCode, marketLabel, parseInterval } from '../api/intervals.ts'
import { parseTimeSpan } from '../api/parse/format.ts'
import { parseOrders } from '../api/parse/orders.ts'
import { isOrderingBug } from '../api/session.ts'
import type { SessionSnapshot } from '../api/types.ts'
import { FailurePanel, RawAnswer } from '../components/Answer.tsx'
import { DataTable } from '../components/DataTable.tsx'
import { ButtonLink, Callout, MoreLink, Pill, Section, Skeleton } from '../components/ui.tsx'
import { AccountBand } from '../features/account/AccountBand.tsx'
import { PositionsTable } from '../features/account/PositionsTable.tsx'
import { SessionStats } from '../features/account/SessionStats.tsx'
import { StrategyTiles } from '../features/account/StrategyTiles.tsx'
import { fmtBytes, fmtClock, fmtDuration, fmtElapsed, fmtNumber, fmtPrice } from '../format.ts'
import { useTitle } from '../hooks/env.ts'
import { clockOffset, useSessionData } from '../hooks/session.ts'

function SystemStrip({ snapshot }: { snapshot: SessionSnapshot }) {
  const sys = snapshot.system
  const latency = parseTimeSpan(sys.broker.lastLatency)
  return (
    <Section variant="alt" label="System">
      <details className="system-details">
        <summary>
          <h2 className="h3">System</h2>
        </summary>
        <p style={{ margin: '12px 0' }}>
          <MoreLink to="/system">The bot’s health check</MoreLink>
        </p>
      <dl className="dl">
        <dt>Broker</dt>
        <dd>{sys.broker.isConnected ? `connected${latency != null ? `, ${fmtElapsed(latency * 1000)}` : ''}` : `disconnected${sys.broker.lastError ? `: ${sys.broker.lastError}` : ''}`}</dd>
        <dt>Database</dt>
        <dd>{sys.database ? (sys.database.isConnected ? `${sys.database.database}@${sys.database.server}, schema v${sys.database.schemaVersion}` : `unavailable: ${sys.database.error ?? ''}`) : 'not checked'}</dd>
        <dt>Market data</dt>
        <dd>
          {sys.markets.length
            ? sys.markets.map((m) => {
                const age = parseTimeSpan(m.age)
                const stale = age != null && age * 1000 > 2 * (parseInterval(m.market.interval)?.ms ?? Infinity)
                return (
                  <span key={marketLabel(m.market)} className="nowrap" style={{ marginRight: 16 }}>
                    {m.market.symbol} {intervalCode(m.market.interval)} {age != null ? `(${fmtDuration(age)} old)` : '(empty)'}
                    {stale ? ' ' : ''}
                    {stale ? <Pill tone="accent">Stale</Pill> : null}
                  </span>
                )
              })
            : 'none loaded'}
        </dd>
        <dt>Version</dt>
        <dd>
          {sys.version}, up {fmtDuration(parseTimeSpan(sys.processUptime))}
        </dd>
        <dt>Memory</dt>
        <dd>
          {fmtBytes(sys.managedMemoryBytes)} managed, {fmtBytes(sys.workingSetBytes)} working set
        </dd>
      </dl>
      </details>
    </Section>
  )
}

/** When the bot cannot build its session view, the broker's positions still answer. */
function OrderingBug({ message }: { message: string }) {
  const broker = useCommand('orders-broker', cmd.ordersList({ broker: true }), parseOrders)
  return (
    <>
      <Section variant="dark" labelledBy="screen-title">
        <p className="kicker">Session</p>
        <h1 className="title" id="screen-title">
          The bot cannot show its session.
        </h1>
        <div style={{ marginTop: 24, maxWidth: '44em' }}>
          <Callout label="A known bot bug" tone="error">
            <p>{message}</p>
            <p className="hint">
              The bot fails to build its session view as soon as two or more markets are in memory (for example after a backtest of a second market). Trading is not affected. Restarting the bot clears it until then; the fix belongs in the bot (Session/SystemProbe.cs).
            </p>
          </Callout>
        </div>
      </Section>
      <Section label="Positions at the broker">
        <h2 className="h2" style={{ marginBottom: 16 }}>
          Positions at the broker
        </h2>
        {broker.data?.parsed.ok ? (
          <DataTable
            rows={broker.data.parsed.value}
            rowKey={(o) => o.id}
            caption="Positions at the broker"
            columns={[
              { key: 'symbol', header: 'Symbol', card: 'title', render: (o) => o.symbol },
              { key: 'side', header: 'Side', card: 'sub', render: (o) => o.side },
              { key: 'id', header: 'Id', render: (o) => o.id },
              { key: 'qty', header: 'Quantity', align: 'right', render: (o) => fmtNumber(o.quantity) },
              { key: 'price', header: 'Price', align: 'right', render: (o) => fmtPrice(o.price) },
              { key: 'status', header: 'Status', render: (o) => o.status },
            ]}
          />
        ) : broker.error ? (
          <FailurePanel failure={broker.error} />
        ) : (
          <Skeleton />
        )}
        <div className="btn-row" style={{ marginTop: 20 }}>
          <ButtonLink to="/orders" variant="ghost">
            Close or cancel in Orders
          </ButtonLink>
        </div>
      </Section>
    </>
  )
}

export default function Session() {
  useTitle('Session')
  const query = useSessionData()
  const data = query.data
  const error = query.error

  if (!data) {
    if (error?.kind === 'signedOut')
      return (
        <Section variant="dark" labelledBy="screen-title">
          <p className="kicker">Session</p>
          <h1 className="title" id="screen-title">
            No trading account yet.
          </h1>
          <p className="lead on-band" style={{ marginTop: 16 }}>
            This device reaches a trading account only after signing in to it with the account’s password, even one the bot is already trading. Markets and backtests work without one.
          </p>
          <div className="btn-row" style={{ marginTop: 28 }}>
            <ButtonLink to="/account">Add a trading account</ButtonLink>
            <ButtonLink to="/markets" variant="ghost">
              Markets
            </ButtonLink>
          </div>
        </Section>
      )
    if (error && isOrderingBug(error.message)) return <OrderingBug message={error.message} />
    return (
      <Section variant="dark" labelledBy="screen-title">
        <p className="kicker">Session</p>
        <h1 className="title" id="screen-title">
          {error ? 'No session yet.' : 'Reading the session…'}
        </h1>
        <div style={{ marginTop: 24 }}>{error ? <FailurePanel failure={error} onRetry={() => void query.refetch()} /> : <Skeleton lines={3} />}</div>
      </Section>
    )
  }

  if (!data.parsed.ok)
    return (
      <Section labelledBy="screen-title">
        <p className="kicker">Session</p>
        <h1 className="title" id="screen-title">
          Session
        </h1>
        <div style={{ marginTop: 24 }}>
          <RawAnswer result={data.result} reason={data.parsed.reason} />
        </div>
      </Section>
    )

  const snapshot = data.parsed.value
  return (
    <>
      <AccountBand snapshot={snapshot} updatedAt={data.at} />
      {error ? (
        <Section label="Refresh problem">
          {isOrderingBug(error.message) ? (
            <Callout label="The last refresh failed" tone="error">
              <p>{error.message}</p>
              <p className="hint">A known bot bug: its session view fails while two or more markets are in memory. The figures below are from {fmtClock(data.at)} UTC.</p>
            </Callout>
          ) : (
            <FailurePanel label="Could not refresh" failure={error} onRetry={() => void query.refetch()} />
          )}
        </Section>
      ) : null}
      <PositionsTable snapshot={snapshot} />
      <StrategyTiles snapshot={snapshot} offset={clockOffset(data)} />
      <SessionStats snapshot={snapshot} />
      <SystemStrip snapshot={snapshot} />
    </>
  )
}
