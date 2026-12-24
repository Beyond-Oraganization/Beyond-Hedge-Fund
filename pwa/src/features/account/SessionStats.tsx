import { parseIso, parseTimeSpan } from '../../api/parse/format.ts'
import { fmtRatio } from '../../language/numbers.ts'
import type { SessionSnapshot } from '../../api/types.ts'
import { Section, StatTile } from '../../components/ui.tsx'
import { fmtDuration, fmtMoney, fmtTime, tone } from '../../format.ts'
import { signedMoney } from './money.ts'

/** What happened on the account since the server opened it: trades, realized result, wins and losses, the balance it started at. */
/** `where`: the account's name, when the page shows several. */
export function SessionStats({ snapshot, title = 'Since sign-in', where = null }: { snapshot: SessionSnapshot; title?: string; where?: string | null }) {
  const s = snapshot.stats
  const currency = snapshot.account.currency
  const closes = s.wins + s.losses
  return (
    <Section label={where ? `Session statistics, ${where}` : 'Session statistics'}>
      <h2 className="h2" style={{ marginBottom: 20 }}>
        {title}
      </h2>
      <div className="tiles">
        <StatTile label="Trades" value={`${s.tradesOpened} / ${s.tradesClosed}`} sub="opened / closed by strategies" />
        <StatTile label="Realized P/L" value={signedMoney(s.realizedProfit, currency)} tone={tone(s.realizedProfit)} sub="every close at the broker" />
        <StatTile label="Wins / losses" value={`${s.wins} / ${s.losses}`} sub={closes ? `win rate ${fmtRatio((s.wins / closes) * 100, 1)}%` : 'no closes yet'} />
        <StatTile label="Start balance" value={fmtMoney(s.startBalance, currency)} sub={`signed in as ${s.user ?? '–'}`} />
        <StatTile label="Started" value={fmtTime(parseIso(s.startedAt))} sub={`UTC, up ${fmtDuration(parseTimeSpan(s.uptime))}`} />
      </div>
    </Section>
  )
}
