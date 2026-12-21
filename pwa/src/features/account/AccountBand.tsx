import type { SessionSnapshot } from '../../api/types.ts'
import { useId } from 'react'
import { Callout, Figure, Pill, Section } from '../../components/ui.tsx'
import { fmtClock, fmtDuration, fmtMoney, fmtNumber, fmtPercent, fmtSignedPercent, tone } from '../../format.ts'
import { useNow } from '../../hooks/env.ts'
import { signedMoney } from './money.ts'

/**
 * The account at a glance: equity, balance, unrealized result, change, leverage and exposure, the margin its positions tie up
 * (bot 2.12.0 on), and whether the broker answers.
 * The owner's Account page (screens/Session.tsx) and a client's Trading account (MyAccount.tsx) open with it; `kicker` and
 * `title` name it on each.
 */
export function AccountBand({ snapshot, updatedAt, kicker = 'Session', title = 'Session', details = true, since = 'Since sign-in' }: { snapshot: SessionSnapshot; updatedAt: number; kicker?: string; title?: string; details?: boolean; since?: string }) {
  const a = snapshot.account
  const now = useNow(1000)
  // An id of its own: "View as client" shows one band for each of the client's accounts.
  const titleId = useId()
  return (
    <Section variant="dark" ruled labelledBy={titleId}>
      <div className="spread" style={{ marginBottom: 20 }}>
        <p className="kicker" style={{ margin: 0 }}>
          {kicker}
        </p>
        <div className="pills">
          <Pill tone={a.mode === 'Live' ? 'accent' : 'solid'}>{a.mode === 'Live' ? 'LIVE ACCOUNT' : 'DEMO'}</Pill>
          <Pill>
            {a.broker} {a.accountId ?? ''}
          </Pill>
        </div>
      </div>
      <h1 className="vh" id={titleId}>
        {title}
      </h1>
      {a.mode === 'Live' ? (
        <Callout label="Live account" tone="warn">
          <p>This bot trades a live account: orders use real money.</p>
        </Callout>
      ) : null}
      <div className="figures" style={{ marginTop: 8 }}>
        <Figure label="Equity" big value={fmtMoney(a.equity, a.currency)} sub={a.equityIsComplete ? `Balance ${fmtMoney(a.balance, a.currency)}` : 'Excludes positions in another currency'} />
      </div>
      {a.note ? (
        <div style={{ marginTop: 24 }}>
          <Callout label="About this balance" tone="warn">
            <p>{a.note}</p>
          </Callout>
        </div>
      ) : null}
      <div className="figures" style={{ marginTop: 28 }}>
        <Figure label="Unrealized P/L" value={signedMoney(a.unrealizedProfit, a.currency)} tone={tone(a.unrealizedProfit)} />
        <Figure label={since} value={signedMoney(a.changeSinceStart, a.currency)} sub={fmtSignedPercent(a.changeSinceStartPercent)} tone={tone(a.changeSinceStart)} />
        <Figure label="Leverage" value={a.leverage ? `1:${fmtNumber(a.leverage)}` : '–'} />
        <Figure label="Exposure" value={fmtMoney(a.exposure, a.currency)} />
      </div>
      {a.marginUsed != null ? (
        <div className="figures" style={{ marginTop: 28 }}>
          <Figure label="Margin used" value={fmtMoney(a.marginUsed, a.currency)} />
          <Figure label="Free margin" value={fmtMoney(a.freeMargin, a.currency)} sub="Equity less the margin used" />
          <Figure label="Margin level" value={a.marginLevel != null ? fmtPercent(a.marginLevel, 0) : '–'} sub={a.marginLevel != null ? 'Equity over the margin used' : 'No margin in use'} />
        </div>
      ) : null}
      {a.error ? (
        <div style={{ marginTop: 24 }}>
          <Callout label="The broker" tone="error">
            <p>{a.error}</p>
            <p className="hint">Stored data still works; commands that need the broker retry the connection.</p>
          </Callout>
        </div>
      ) : null}
      <p className="updated" style={{ marginTop: 20 }}>
        Updated {fmtClock(updatedAt)} UTC ({fmtDuration((now - updatedAt) / 1000)} ago)
      </p>
      {details ? (
        <details className="foot">
          <summary>Details</summary>
          <p>session --json · prices refresh while the app watches</p>
        </details>
      ) : null}
    </Section>
  )
}
