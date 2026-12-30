import { Link } from 'react-router'
import { marketLabel } from '../../api/intervals.ts'
import { parseIso } from '../../api/parse/format.ts'
import { sessionName } from '../../api/session.ts'
import type { SessionSnapshot } from '../../api/types.ts'
import { ButtonLink, EmptyState, MoreLink, Section } from '../../components/ui.tsx'
import { fmtClock, fmtRelative } from '../../format.ts'
import { marketWords } from '../../strategy/pairs.ts'
import { signalWords } from '../../strategy/signals.ts'
import { useNow } from '../../hooks/env.ts'
import { lastSignalWords, plural } from '../../words.ts'

/**
 * The account's running strategies: last signal, next tick, ticks and trades. `linkTo` is where a tile leads (the owner's
 * Sessions, a client's Strategies); `startLabel` the empty state's way to start one, or null for none.
 */
export function StrategyTiles({ snapshot, offset, linkTo = '/trading', startLabel = 'Start a strategy', emptyText = 'Start a strategy on a stored market; it trades until you stop it or the bot logs out.', where = null }: { snapshot: SessionSnapshot; offset: number; linkTo?: string; startLabel?: string | null; emptyText?: string; where?: string | null }) {
  const now = useNow(1000) + offset
  return (
    <Section variant="alt" label={where ? `Strategies, ${where}` : 'Strategies'}>
      <div className="section-title">
        <h2 className="h2">Strategies</h2>
        <MoreLink to={linkTo}>{linkTo.startsWith('/trading') ? 'Trading' : 'Strategies'}</MoreLink>
      </div>
      {snapshot.strategies.length ? (
        <div className="tiles">
          {snapshot.strategies.map((session) => {
            const next = parseIso(session.nextTickAt)
            return (
              <Link key={`${sessionName(session)} ${marketLabel(session.market)}`} to={linkTo} className="tile">
                <span className="label mute">{sessionName(session) === session.strategy ? session.strategy : `${sessionName(session)} · ${session.strategy}`}</span>
                <span className="h3">{marketWords(marketLabel(session.market), session.pair?.symbol)}</span>
                {session.data ? <span className="mono small">Signals: {signalWords(session.data)}</span> : null}
                <span className="mono small">Last signal: {lastSignalWords(session.lastTick)}</span>
                <span className="mono small">
                  Next tick {next ? `${fmtClock(next)} UTC (${fmtRelative(next, now)})` : '–'}
                </span>
                <span className="mono small">
                  {plural(session.ticks, 'tick')} · {plural(session.trades, 'trade')}
                </span>
                {session.lastError ? <span className="field-error small">{session.lastError}</span> : null}
              </Link>
            )
          })}
        </div>
      ) : (
        <EmptyState title="Nothing is trading." actions={startLabel ? <ButtonLink to={linkTo}>{startLabel}</ButtonLink> : undefined}>
          {emptyText}
        </EmptyState>
      )}
    </Section>
  )
}
