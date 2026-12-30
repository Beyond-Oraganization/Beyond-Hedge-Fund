import { lazy, Suspense } from 'react'
import { useBot } from '../../api/bot.ts'
import { sessionName } from '../../api/session.ts'
import type { TradingSessionState } from '../../api/types.ts'
import { Section, Skeleton } from '../../components/ui.tsx'
import { fmtMoney } from '../../format.ts'
import { useAccountSessions, type AccountSessions } from '../../hooks/accountSessions.ts'
import { useMyAccounts } from '../../hooks/accounts.ts'
import { useNow, useTitle } from '../../hooks/env.ts'
import { personNow } from '../../state/clock.ts'
import { Banner, Button, ButtonLink, Card, Change, EmptyState, KeyFigure, Stat } from '../../shared/ui/index.ts'
import { useMenu } from '../menu/menu.ts'
import { ActivityList } from './ActivityList.tsx'
import { ClientRead } from './ClientRead.tsx'
import { marketWords, onceEach } from '../../strategy/pairs.ts'
import { cashFlowsUnconfirmed, useActivity, usePortfolio, type AccountPortfolio } from './portfolio.ts'
import { shortDate, ValueChart } from './ValueChart.tsx'
import { marketName, strategyName } from './words.ts'

// Only a visitor of the demo sees these.
const ThingsToTry = lazy(() => import('../../demo/OnHome.tsx').then((module) => ({ default: module.ThingsToTry })))
const AskToJoin = lazy(() => import('../../demo/OnHome.tsx').then((module) => ({ default: module.AskToJoin })))

/** A return as the kit's Change shows it: the bot's fraction (0.021) in percent units (2.1). */
const percent = (fraction: number | null) => (fraction == null ? null : fraction * 100)

/** "14:00 UTC today" or "7 Nov, 14:00 UTC". */
function valuedWhen(at: string, now = personNow()) {
  const time = `${new Date(at).toISOString().slice(11, 16)} UTC`
  return at.slice(0, 10) === new Date(now).toISOString().slice(0, 10) ? `${time} today` : `${shortDate(at)}, ${time}`
}

/** `name`: what the client calls the account, when they have several. */
export function AccountValue({ account, name }: { account: AccountPortfolio; name: string | null }) {
  const named = name !== null
  const currency = account.currency ?? ''
  if (account.value == null)
    return (
      <Card title={name ?? undefined}>
        <EmptyState title="Your portfolio is being set up">
          The fund records your account’s value every hour. It shows here after the first one.
        </EmptyState>
      </Card>
    )
  const first = account.series[0]
  return (
    <>
      <Card title={name ?? undefined}>
        <KeyFigure label="Your portfolio" value={fmtMoney(account.value, currency)}>
          <Stat label="Today" value={<Change kind="percent" value={percent(account.returns.today)} />} />
          <Stat label="This month" value={<Change kind="percent" value={percent(account.returns.month)} />} />
          <Stat label="Since joining" value={<Change kind="percent" value={percent(account.returns.sinceStart)} />} />
        </KeyFigure>
        <p className="k-hint">
          Deposits and withdrawals are not counted as gains or losses.{account.valuedAt ? ` Value at ${valuedWhen(account.valuedAt)}.` : ''}
        </p>
      </Card>
      {cashFlowsUnconfirmed(account) ? (
        <Banner tone="info" title="Deposits not confirmed yet">
          The fund has not checked this account’s latest deposits and withdrawals with the broker. Until it does, a recent deposit may show as a gain.
        </Banner>
      ) : null}
      <Card title="Value since joining" label={named ? `Value of ${name} since joining` : undefined} level={named ? 3 : 2} actions={first ? <span className="k-hint">{shortDate(first.date)} to today</span> : null}>
        {account.series.length >= 2 ? (
          <ValueChart series={account.series} currency={account.currency} title={`Value of account ${account.login} since joining`} />
        ) : (
          <EmptyState title="The chart starts tomorrow">It shows one value a day, so it needs two days.</EmptyState>
        )}
      </Card>
    </>
  )
}

/** A session whose last tick failed, or that failed since its last tick: the fund has to look at it. */
export const failing = (session: TradingSessionState) =>
  session.lastTick?.outcome === 'Failed' || (session.lastError != null && (!session.lastTick || (session.lastErrorAt ?? '') >= session.lastTick.time))

/** Older than this, the recorded value is late: the fund records it every hour. */
const LATE_MS = 3 * 3600_000

type OnAccount = { login: string; session: TradingSessionState }

/**
 * "Is anything wrong?" and "What is trading for me?" (plan, section 7): one line that says everything is running, or what
 * needs the fund's attention, and the strategies trading for the client under the menu's names, on each of their `logins`.
 * Everything is running only when every account was read just now and nothing failed: an account that could not be read
 * says so instead.
 */
function Running({ valuedAt, logins, nameOf, preview }: { valuedAt: string | null; logins: string[]; nameOf: (login: string) => string; preview: boolean }) {
  useNow(60_000)
  const now = personNow()
  const reads = useAccountSessions(logins)
  const menu = useMenu()
  const setups = menu.data?.parsed.ok ? menu.data.parsed.value : []
  const several = logins.length > 1
  const late = valuedAt != null && now - Date.parse(valuedAt) > LATE_MS

  function status(running: OnAccount[], unread: AccountSessions[]) {
    const troubled = running.filter(({ session }) => failing(session))
    const where = (login: string) => (several ? ` on ${nameOf(login)}` : '')
    // A pair that fails in both of its sessions is one strategy.
    const names = [...new Set(troubled.map(({ login, session }) => `${strategyName(session, setups)}${where(login)}`))]
    return names.length ? (
      <Banner tone="warn" title={`${names.length === 1 ? 'A strategy' : `${names.length} strategies`} could not trade just now`}>
        {names.join(', ')}. The fund sees this too and looks after it. Nothing else needs you.
      </Banner>
    ) : unread.length ? (
      <Banner
        tone="warn"
        title={`${unread.map(({ login }) => nameOf(login)).join(' and ')} could not be read just now`}
        action={
          <Button variant="secondary" icon="refresh" onClick={() => unread.forEach(({ query }) => void query.refetch())}>
            Try again
          </Button>
        }
      >
        What trades there is not shown below. The rest is up to date.
      </Banner>
    ) : late ? (
      <Banner tone="warn" title="Your value is late">
        The fund records it every hour; the last one is from {valuedWhen(valuedAt!, now)}. The fund sees this too.
      </Banner>
    ) : (
      <Banner tone="ok" title="Everything is running">
        {running.length ? 'Your strategies trade as usual.' : 'Nothing trades for you right now.'}
      </Banner>
    )
  }

  const list = (running: OnAccount[]) => (
    <Card title="Trading for you" actions={preview ? null : <ButtonLink to="/my-strategies" variant="quiet">Strategies</ButtonLink>}>
      {running.length ? (
        <ul className="k-feed">
          {running.filter(({ login, session }) => onceEach(running.filter((other) => other.login === login).map((other) => other.session)).includes(session)).map(({ login, session }) => (
            <li key={`${login}/${sessionName(session)}`} className="k-running">
              <span className="k-feed-text">
                <strong>{strategyName(session, setups)}</strong>
                <span className="k-feed-account">
                  {' '}
                  · {marketWords(marketName(session.market.symbol), session.pair && marketName(session.pair.symbol))}, since {shortDate(session.startedAt)}
                  {several ? ` · ${nameOf(login)}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="k-hint">Nothing trades for you right now. Strategies lists what the fund offers you.</p>
      )}
    </Card>
  )

  // One account: its read says itself what went wrong, as every read on a client's screen does.
  if (reads.length === 1) {
    const [{ login, query }] = reads as [AccountSessions]
    return (
      <ClientRead query={query} what="strategies">
        {(sessions) => {
          const running = sessions.map((session) => ({ login, session }))
          return (
            <>
              {query.error ? null : status(running, [])}
              {list(running)}
            </>
          )
        }}
      </ClientRead>
    )
  }
  if (reads.some(({ query }) => query.isPending)) return <Skeleton lines={4} />
  const ended = reads.find(({ query }) => query.error?.kind === 'unauthorized')
  if (ended)
    return (
      <ClientRead query={ended.query} what="strategies">
        {() => null}
      </ClientRead>
    )
  const read = reads.filter(({ query }) => !query.error && query.data?.parsed.ok)
  const running = read.flatMap(({ login, query }) => (query.data?.parsed.ok ? query.data.parsed.value.map((session) => ({ login, session })) : []))
  return (
    <>
      {status(running, reads.filter((one) => !read.includes(one)))}
      {list(running)}
    </>
  )
}

/**
 * What a client sees on Home: their accounts' value and returns, then the latest of what happened. `only` limits it to
 * some accounts (staff viewing as a client, who reach every managed account themselves); `preview` leaves out the link
 * to the client's Activity, which is the client's place, not staff's.
 */
export function HomeView({ only, preview = false }: { only?: string[]; preview?: boolean }) {
  const portfolio = usePortfolio()
  const mineToo = useMyAccounts()
  // Staff viewing as a client: the client's accounts, never all of staff's.
  const logins = only ?? mineToo.logins
  const several = (logins?.length ?? 0) > 1
  // Staff reach every account: read more, then keep the client's.
  const activity = useActivity(only ? 50 : 5)
  const mine = <T extends { login?: string; account?: string }>(items: T[]) => (only ? items.filter((item) => only.includes(item.login ?? item.account ?? '')) : items)
  // The newest recorded value of the accounts shown: late when the fund's hourly recording stopped.
  const valuedAt = portfolio.data?.parsed.ok ? (portfolio.data.parsed.value.filter((a) => !only || only.includes(a.login)).map((a) => a.valuedAt).filter((at): at is string => at != null).sort().at(-1) ?? null) : null
  const currencyOf = (login: string) => (portfolio.data?.parsed.ok ? (portfolio.data.parsed.value.find((a) => a.login === login)?.currency ?? null) : null)

  return (
    <>
      <ClientRead query={portfolio} what="portfolio">
        {(all) => {
          const accounts = mine(all)
          return accounts.length === 0 ? (
            <Card>
              <EmptyState title="No account is linked to you yet">The fund links your account at the broker for you. It shows here once it is linked.</EmptyState>
            </Card>
          ) : (
            accounts.map((account) => <AccountValue key={account.login} account={account} name={accounts.length > 1 ? mineToo.nameOf(account.login) : null} />)
          )
        }}
      </ClientRead>
      {logins === null ? <Skeleton lines={2} /> : <Running valuedAt={valuedAt} logins={logins} nameOf={mineToo.nameOf} preview={preview} />}
      <Card title="Latest" actions={preview ? null : <ButtonLink to="/activity" variant="quiet">All activity</ButtonLink>}>
        <ClientRead query={activity} what="activity">
          {(all) => {
            const items = mine(all).slice(0, 3)
            return items.length ? (
              <ActivityList items={items} currencyOf={currencyOf} stamp="day" nameOf={several ? mineToo.nameOf : null} />
            ) : (
              <p className="k-hint">Nothing has happened on your account yet. Trades, deposits and strategies show here.</p>
            )
          }}
        </ClientRead>
      </Card>
    </>
  )
}

/**
 * A client's Home (docs/fund-app-redesign-plan.md, section 7): one answer first, what the money is worth and how it did,
 * with deposits left out of the returns and marked on the chart; then the latest of what happened.
 */
export default function Home() {
  useTitle('Home')
  const { connection } = useBot()
  const demo = connection?.demo ? connection : null
  return (
    <Section>
      <div className="k-stack k-narrow">
        <h1 className="vh">Home</h1>
        <Suspense fallback={null}>{demo ? <ThingsToTry connection={demo} /> : null}</Suspense>
        <HomeView />
        <Suspense fallback={null}>{demo ? <AskToJoin connection={demo} /> : null}</Suspense>
      </div>
    </Section>
  )
}
