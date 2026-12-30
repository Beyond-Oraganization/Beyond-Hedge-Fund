import { marketLabel } from '../../api/intervals.ts'
import { sessionName } from '../../api/session.ts'
import type { TradingSessionState } from '../../api/types.ts'
import { Section, Skeleton } from '../../components/ui.tsx'
import { fmtMoney } from '../../format.ts'
import { useAccountSessions } from '../../hooks/accountSessions.ts'
import { useAccounts } from '../../hooks/accounts.ts'
import { leverageWords } from '../../strategy/leverage.ts'
import { marketWords } from '../../strategy/pairs.ts'
import { signalWords } from '../../strategy/signals.ts'
import { outcomeWords } from '../../words.ts'
import { Badge, Banner, Card, DataTable, type Column } from '../../shared/ui/index.ts'

type Row = TradingSessionState & { account: string }

/** "14:00" (UTC). */
const hhmm = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(11, 16) : '–')

/** "4,000.00 EUR, room 4, 1 open", or "Whole balance" for a session without a budget. */
function budgetWords(row: Row) {
  const budget = row.budget
  if (!budget) return 'Whole balance'
  const money = fmtMoney(budget.money ?? budget.amount, budget.currency)
  if (budget.room == null) return money
  return `${money}, room ${budget.room}${budget.open ? `, ${budget.open} open` : ''}`
}

function lastTick(row: Row) {
  const tick = row.lastTick
  if (!tick) return <span>Not yet</span>
  if (tick.outcome === 'Failed')
    return (
      <span className="k-cell-stack">
        <Badge tone="error">Failed {hhmm(tick.time)}</Badge>
        {tick.error ? <span className="k-hint">{tick.error}</span> : null}
      </span>
    )
  return <span>{`${outcomeWords(tick.outcome)} ${hhmm(tick.time)}`}</span>
}

/**
 * Every strategy session of every account this connection holds (two or more), in one table (docs/fund-app-redesign-plan.md,
 * step 13): staff see all the fund's managed accounts at once. Each account's sessions are its own read
 * (`session strategies --json` for that account), so one account that fails does not hide the others.
 */
export function AllSessions() {
  const { accounts } = useAccounts()
  const reads = useAccountSessions(accounts.map((account) => account.login))

  // With one account, the screen's own session cards already show every session.
  if (reads.length < 2) return null
  const rows = reads.flatMap(({ login, query }) => (query.data?.parsed.ok ? query.data.parsed.value.map((session): Row => ({ ...session, account: login })) : []))
  const failed = reads.map(({ login, query }) => (query.error ? `${login}: ${query.error.message}` : query.data && !query.data.parsed.ok ? `${login}: ${query.data.parsed.reason}` : null)).filter(Boolean)

  const columns: Column<Row>[] = [
    { key: 'account', header: 'Account', card: 'sub', render: (row) => row.account },
    { key: 'name', header: 'Session', card: 'title', render: (row) => sessionName(row) },
    {
      key: 'market',
      header: 'Market',
      wrap: true,
      render: (row) => (
        <span className="k-cell-stack">
          <span>{`${marketWords(marketLabel(row.market), row.pair?.symbol)} · ${row.strategy}`}</span>
          {row.data ? <span className="k-hint">Signals: {signalWords(row.data)}</span> : null}
        </span>
      ),
    },
    { key: 'budget', header: 'Trades with', wrap: true, render: budgetWords },
    // Bot 2.12.0 on: what each session sizes at; a bot from before sends none, and the column stays out.
    ...(rows.some((row) => row.leverage != null) ? [{ key: 'leverage', header: 'Leverage', render: (row: Row) => leverageWords(row.leverage) ?? '–' }] : []),
    { key: 'trades', header: 'Trades', align: 'right', render: (row) => String(row.trades) },
    { key: 'last', header: 'Last tick (UTC)', wrap: true, render: lastTick },
    { key: 'next', header: 'Next', align: 'right', render: (row) => hhmm(row.nextTickAt) },
  ]

  return (
    <Section label="Every session">
    <Card title="Every session, every account">
      {failed.length ? <Banner tone="warn" title="Some accounts could not be read">{failed.join(' · ')}</Banner> : null}
      {reads.some(({ query }) => query.isPending) && !rows.length ? (
        <Skeleton lines={3} />
      ) : rows.length ? (
        <DataTable surface="paper" columns={columns} rows={rows} rowKey={(row) => `${row.account}/${sessionName(row)}`} caption="Strategy sessions" />
      ) : (
        <p className="k-hint">No strategy trades on any of these accounts.</p>
      )}
    </Card>
    </Section>
  )
}
