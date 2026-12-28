import { Fragment, useState } from 'react'
import { useNavigate } from 'react-router'
import { explain, runCommand } from '../api/client.ts'
import { useBot } from '../api/bot.ts'
import { KeysCard } from '../auth/KeysCard.tsx'
import { Section } from '../components/ui.tsx'
import { Banner, Button, Card, PageHeader } from '../shared/ui/index.ts'
import { useConnections, type PersonRole } from '../state/connections.ts'
import { usePortfolio } from '../features/portfolio/portfolio.ts'
import { StatementsCard } from '../features/statements/StatementsCard.tsx'
import { say, t } from '../language/index.ts'
import { LanguageSwitch } from '../shared/ui/LanguageSwitch.tsx'

/** A client's accounts at the broker, and where their money goes in and out. */
function AtTheBroker() {
  const portfolio = usePortfolio()
  const accounts = portfolio.data?.parsed.ok ? portfolio.data.parsed.value : null
  return (
    <Card title={accounts && accounts.length > 1 ? t`Your accounts at the broker` : t`Your account at the broker`}>
      {accounts === null ? (
        <p className="k-hint">{portfolio.error ? t`Your accounts could not be loaded just now.` : t`Loading…`}</p>
      ) : accounts.length ? (
        <dl className="k-facts">
          {accounts.map((account) => (
            <Fragment key={account.login}>
              <dt>{t`Account`}</dt>
              <dd>{account.currency ? t`${account.login}, in ${account.currency}` : account.login}</dd>
            </Fragment>
          ))}
        </dl>
      ) : (
        <p>{t`No account is linked to you yet. The fund links it for you.`}</p>
      )}
      <p className="k-hint">{t`Deposits and withdrawals happen at the broker. They show in your activity within the hour. To change your password or your code app, ask the fund.`}</p>
    </Card>
  )
}

const roleName = (role: PersonRole) => ({ owner: t`The fund’s owner`, staff: t`Staff of the fund`, client: t`Client of the fund` })[role]

/**
 * A person's own sign-in: who they are signed in as, where, and signing out of this device or of every one. Signing out
 * forgets everything this device kept for that sign-in. For a client, this is their Account place: their account at the
 * broker, and their sign-in.
 */
export default function Me() {
  const navigate = useNavigate()
  const { connection, key } = useBot()
  const remove = useConnections((state) => state.remove)
  const [busy, setBusy] = useState<'one' | 'all' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const person = connection?.person

  if (!connection || !person)
    return (
      <Section>
        <PageHeader title={t`Your sign-in`} />
        <Card>
          <p>{t`This device is connected with the API key, which acts as the fund’s owner. People sign in with their own login instead.`}</p>
        </Card>
      </Section>
    )

  if (connection.demo)
    return (
      <Section>
        <div className="k-stack" style={{ maxWidth: 720 }}>
          <PageHeader title={t`Your account`} meta={t`As a client of the fund would see it`} />
          <StatementsCard base="/me/statements" />
          <Card title={t`Your sign-in`}>
            <p className="k-hint">{t`A client signs in with a password and a code, and comes back with a fingerprint, a face or a PIN. The demo needs none: whoever opens the app on this device goes on with it.`}</p>
          </Card>
          <LanguageSwitch />
        </div>
      </Section>
    )

  const device = person.device ?? t`This browser`

  async function signOut(everywhere: boolean) {
    setBusy(everywhere ? 'all' : 'one')
    setError(null)
    try {
      const { quick } = connection!
      // A PIN's key goes with this device's data, so nothing could use it any more: it is taken off the person's list too.
      if (key && !everywhere && quick && quick.kind !== 'passkey') await runCommand({ url: connection!.url, key, person: true }, ['keys', 'remove', String(quick.key)])
      const outcome = key ? await runCommand({ url: connection!.url, key, person: true }, everywhere ? ['signout', '--all'] : ['signout']) : null
      // A sign-in the bot no longer knows (401) is signed out already; anything else that failed is said, and nothing is forgotten.
      if (outcome && outcome.kind !== 'ok' && outcome.kind !== 'unauthorized') return setError(explain(outcome).message)
      await remove(connection!.id)
      navigate(`/signin?login=${encodeURIComponent(person!.login)}`, { replace: true })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Section>
      <div className="k-stack" style={{ maxWidth: 720 }}>
        <PageHeader title={person.role === 'client' ? t`Your account` : t`Your sign-in`} meta={roleName(person.role)} />
        {error ? <Banner tone="error" title={say(error)} /> : null}
        {person.role === 'client' ? <StatementsCard base="/me/statements" /> : null}
        {person.role === 'client' ? <AtTheBroker /> : null}
        <Card title={t`Signed in as`}>
          <dl className="k-facts">
            <dt>{t`Name`}</dt>
            <dd>{person.name}</dd>
            <dt>{t`Login`}</dt>
            <dd>{person.login}</dd>
            <dt>{t`Server`}</dt>
            <dd>{connection.url}</dd>
            <dt>{t`This device`}</dt>
            <dd>{connection.storage === 'device' ? t`${device}, remembered` : t`${device}, for this visit only`}</dd>
          </dl>
          <LanguageSwitch />
        </Card>
        <KeysCard connection={connection} />
        <Card title={t`Signing out`}>
          <p className="k-hint">
            {t`Signing out forgets what this device kept for your sign-in. Signing out everywhere also ends it on your other devices.`}{' '}
            {connection.quick ? t`PINs and patterns go with it. Passkeys stay, because each device guards its own: remove a lost phone’s under Ways to sign in.` : t`Do that if you lost a phone.`}
          </p>
          <div className="k-row">
            <Button variant="primary" busy={busy === 'one'} disabled={busy !== null} onClick={() => void signOut(false)}>
              {t`Sign out`}
            </Button>
            <Button variant="danger" busy={busy === 'all'} disabled={busy !== null} onClick={() => void signOut(true)}>
              {t`Sign out everywhere`}
            </Button>
          </div>
        </Card>
      </div>
    </Section>
  )
}
