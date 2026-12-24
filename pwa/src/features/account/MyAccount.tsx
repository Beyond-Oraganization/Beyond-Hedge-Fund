import { useSearchParams } from 'react-router'
import { useBot, useCommand } from '../../api/bot.ts'
import { cmd } from '../../api/commands.ts'
import { parseSession } from '../../api/session.ts'
import { FailurePanel, RawAnswer } from '../../components/Answer.tsx'
import { Section, Skeleton } from '../../components/ui.tsx'
import { useTitle } from '../../hooks/env.ts'
import { useMyAccounts } from '../../hooks/accounts.ts'
import { clockOffset } from '../../hooks/session.ts'
import { Card, EmptyState } from '../../shared/ui/index.ts'
import { AccountSwitch } from '../accounts/AccountSwitch.tsx'
import { AddAccountForm } from '../accounts/AddAccountForm.tsx'
import { useBrokers } from '../accounts/useBrokers.ts'
import { AccountBand } from './AccountBand.tsx'
import { PositionsTable } from './PositionsTable.tsx'
import { SessionStats } from './SessionStats.tsx'
import { StrategyTiles } from './StrategyTiles.tsx'

/**
 * One trading account as its client sees it (docs/fund-features-plan.md, F2, in Beyond-Bot-Bybit): what the owner's Account page
 * shows (the account, its positions, its strategies, what happened since the server opened it), read with `session --json` for
 * that account (X-BeyondBot-Account). The only action is closing their own positions; `preview` (staff looking at a client's
 * screen) leaves that out too. The server's own details are not the client's: the bot leaves them out, and this shows only
 * whether the broker answers. `name` is what the client calls it when they have several ("Bybit · Live"); its strategies lead to
 * Strategies shown for this account. Staff's `preview` leads nowhere a client's screen would act from.
 */
export function TradingAccount({ login, name = null, preview = false }: { login: string; name?: string | null; preview?: boolean }) {
  const query = useCommand('session-of', cmd.session(), parseSession, { account: login, refetchInterval: 15_000, staleTime: 5_000 })
  const data = query.data
  if (!data)
    return (
      <Section>
        {query.error ? <FailurePanel failure={query.error} onRetry={() => void query.refetch()} /> : <Skeleton lines={3} />}
      </Section>
    )
  if (!data.parsed.ok) return <RawAnswer result={data.result} reason={data.parsed.reason} />

  const snapshot = data.parsed.value
  const broker = snapshot.system.broker
  return (
    <>
      <AccountBand snapshot={snapshot} updatedAt={data.at} kicker={`Your trading account · ${name ?? login}`} title={`Trading account ${name ?? login}`} details={false} since="Since the server opened it" />
      <Section label={name ? `The broker, ${name}` : 'The broker'}>
        <p className="p">{broker.isConnected ? `${snapshot.account.broker} answers.` : `${snapshot.account.broker} cannot be reached just now${broker.lastError ? `: ${broker.lastError}` : '.'}`}</p>
      </Section>
      <PositionsTable snapshot={snapshot} account={login} ordersLink={null} closable={!preview} where={name} />
      <StrategyTiles
        snapshot={snapshot}
        offset={clockOffset(data)}
        linkTo={preview ? '/trading' : name ? `/my-strategies?account=${encodeURIComponent(login)}` : '/my-strategies'}
        startLabel={preview ? null : 'Choose a strategy'}
        emptyText={preview ? 'Nothing trades on this account.' : "Choose a strategy from the fund's menu; it trades for you until you stop it."}
        where={name}
      />
      <SessionStats snapshot={snapshot} title="Since the server opened this account" where={name} />
    </>
  )
}

const either = new Intl.ListFormat('en', { type: 'disjunction' })

/** In place of the form in the demo, where somebody could paste their real keys. */
function AddNothingHere() {
  const { brokers } = useBrokers()
  return (
    <Card title="Add a trading account">
      <p className="k-hint">As a client you add your own account at {either.format(brokers.map((broker) => broker.label))} here. The demo has two practice accounts of its own: never type the keys of a real one here.</p>
    </Card>
  )
}

/**
 * A client's Trading account place: their account, or a choice of them when the fund linked several, and adding one. The form
 * keeps its place whatever the accounts above it do, so its answer stays on screen while the new account is read in.
 */
export default function MyAccount() {
  useTitle('Trading account')
  const { query, logins, several, nameOf } = useMyAccounts()
  const demo = useBot().connection?.demo
  const [params, setParams] = useSearchParams()
  const chosen = logins?.find((login) => login === params.get('account')) ?? logins?.[0] ?? null

  return (
    <>
      {chosen === null ? (
        <Section>
          <div className="k-stack k-narrow">
            <h1 className="vh">Trading account</h1>
            {query.error ? (
              <FailurePanel failure={query.error} onRetry={() => void query.refetch()} />
            ) : query.isPending ? (
              <Skeleton lines={2} />
            ) : (
              <Card>
                <EmptyState title="No trading account is linked to you yet">Add your account at the broker below, or the fund links it for you.</EmptyState>
              </Card>
            )}
          </div>
        </Section>
      ) : several && logins ? (
        <Section label="Your accounts">
          <AccountSwitch legend="Your accounts" logins={logins} nameOf={nameOf} value={chosen} onChange={(login) => login && setParams({ account: login }, { replace: true })} />
        </Section>
      ) : null}
      {chosen !== null ? <TradingAccount key={chosen} login={chosen} name={several ? nameOf(chosen) : null} /> : null}
      <Section>
        <div className="k-stack k-narrow">
          {demo ? (
            <AddNothingHere />
          ) : (
            <AddAccountForm />
          )}
        </div>
      </Section>
    </>
  )
}
