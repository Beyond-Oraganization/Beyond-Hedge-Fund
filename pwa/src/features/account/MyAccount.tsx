import { useSearchParams } from 'react-router'
import { useCommand } from '../../api/bot.ts'
import { cmd } from '../../api/commands.ts'
import { parseSession } from '../../api/session.ts'
import { FailurePanel, RawAnswer } from '../../components/Answer.tsx'
import { Segmented } from '../../components/Field.tsx'
import { Section, Skeleton } from '../../components/ui.tsx'
import { useTitle } from '../../hooks/env.ts'
import { useAccounts } from '../../hooks/accounts.ts'
import { clockOffset } from '../../hooks/session.ts'
import { Card, EmptyState } from '../../shared/ui/index.ts'
import { AddAccountForm } from '../accounts/AddAccountForm.tsx'
import { AccountBand } from './AccountBand.tsx'
import { PositionsTable } from './PositionsTable.tsx'
import { SessionStats } from './SessionStats.tsx'
import { StrategyTiles } from './StrategyTiles.tsx'

/**
 * One trading account as its client sees it (docs/fund-features-plan.md, F2, in Beyond-Bot-Bybit): what the owner's Account page
 * shows (the account, its positions, its strategies, what happened since the server opened it), read with `session --json` for
 * that account (X-BeyondBot-Account). The only action is closing their own positions; `preview` (staff looking at a client's
 * screen) leaves that out too. The server's own details are not the client's: the bot leaves them out, and this shows only
 * whether the broker answers.
 */
export function TradingAccount({ login, preview = false }: { login: string; preview?: boolean }) {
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
      <AccountBand snapshot={snapshot} updatedAt={data.at} kicker={`Your trading account · ${login}`} title={`Trading account ${login}`} details={false} since="Since the server opened it" />
      <Section label="The broker">
        <p className="p">{broker.isConnected ? `${snapshot.account.broker} answers.` : `${snapshot.account.broker} cannot be reached just now${broker.lastError ? `: ${broker.lastError}` : '.'}`}</p>
      </Section>
      <PositionsTable snapshot={snapshot} account={login} ordersLink={null} closable={!preview} />
      <StrategyTiles
        snapshot={snapshot}
        offset={clockOffset(data)}
        linkTo="/my-strategies"
        startLabel="Choose a strategy"
        emptyText="Choose a strategy from the fund's menu; it trades for you until you stop it."
      />
      <SessionStats snapshot={snapshot} title="Since the server opened this account" />
    </>
  )
}

/**
 * A client's Trading account place: their account, or a choice of them when the fund linked several, and adding one. The form
 * keeps its place whatever the accounts above it do, so its answer stays on screen while the new account is read in.
 */
export default function MyAccount() {
  useTitle('Trading account')
  const { query, accounts } = useAccounts()
  const [params, setParams] = useSearchParams()
  const chosen = accounts.find((account) => account.login === params.get('account'))?.login ?? accounts[0]?.login ?? null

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
      ) : accounts.length > 1 ? (
        <Section label="Your accounts">
          <Segmented
            name="my-account"
            legend="Your accounts"
            value={chosen}
            onChange={(login) => setParams({ account: login }, { replace: true })}
            options={accounts.map((account) => ({ value: account.login, label: account.login }))}
          />
        </Section>
      ) : null}
      {chosen !== null ? <TradingAccount key={chosen} login={chosen} /> : null}
      <Section>
        <div className="k-stack k-narrow">
          <AddAccountForm />
        </div>
      </Section>
    </>
  )
}
