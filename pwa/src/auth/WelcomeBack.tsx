import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { queryClient } from '../api/bot.ts'
import { Section } from '../components/ui.tsx'
import { useOnline } from '../hooks/env.ts'
import { Banner, Button, Card } from '../shared/ui/index.ts'
import { useConnections, type Connection } from '../state/connections.ts'
import { askForPasskey } from './passkey.ts'
import { homeOf, signInWithPasskey, tooOld, toSignIn } from './signin.ts'
import { opener } from './words.ts'

/**
 * Where a person with a fast way back lands when their sign-in on this device ended, or was locked: one press, then their
 * fingerprint, face or the device's code. The screen they were on stays as it was behind this one (app/Shell.tsx).
 */
export default function WelcomeBack({ connection }: { connection: Connection }) {
  const navigate = useNavigate()
  const online = useOnline()
  const update = useConnections((state) => state.update)
  const question = useQuery({ ...toSignIn(connection.url), enabled: online })
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [gone, setGone] = useState(false)
  const person = connection.person!
  const name = person.name.split(' ')[0]!
  // A bot from before passkeys, or one that forgot this device's: only the password is left.
  const passwordOnly = gone || tooOld(question.error)

  async function comeBackIn() {
    const challenge = question.data
    if (!challenge) return
    setBusy(true)
    setProblem(null)
    try {
      const asked = await askForPasskey(challenge.passkey)
      if (asked.kind !== 'answer') return setProblem(asked.kind === 'stopped' ? null : 'That didn’t work. Try again, or use your password.')
      const result = await signInWithPasskey(connection.url, challenge, asked.answer)
      if ('connection' in result) {
        queryClient.removeQueries({ queryKey: toSignIn(connection.url).queryKey })
        // A device two people share: the passkey they chose says who came in.
        if (result.connection.id !== connection.id) navigate(homeOf(result.connection.person!.role), { replace: true })
        return
      }
      setProblem(result.problem)
      setGone(result.gone)
      // That question is used up; the next press needs another.
      await question.refetch()
    } finally {
      setBusy(false)
    }
  }

  async function withPassword() {
    if (gone) await update(connection.id, { quick: undefined })
    navigate(`/signin?login=${encodeURIComponent(person.login)}`)
  }

  return (
    <Section>
      <div className="k-stack" style={{ maxWidth: 560 }}>
        {/* No PageHeader: it names the window, which keeps the name of the screen behind this one. */}
        <header className="k-page-head">
          <h1 className="k-title">Welcome back, {name}</h1>
          <p className="k-meta">The app is locked on this device.</p>
        </header>
        {problem ? <Banner tone="error" title={problem} /> : null}
        {!online ? (
          <Banner tone="warn" title="You are offline">
            The app opens again when it can reach the fund’s server.
          </Banner>
        ) : question.isError && !question.data && !passwordOnly ? (
          <Banner
            tone="error"
            title="The fund’s server could not be reached"
            action={
              <Button busy={question.isFetching} onClick={() => void question.refetch()}>
                Try again
              </Button>
            }
          />
        ) : null}
        <Card>
          <div className="k-stack" style={{ gap: 12 }}>
            {passwordOnly ? null : (
              <Button variant="primary" size="large" icon="lock" busy={busy} disabled={!online || !question.data} onClick={() => void comeBackIn()}>
                Use {opener()}
              </Button>
            )}
            <Button variant={passwordOnly ? 'primary' : 'secondary'} size={passwordOnly ? 'large' : 'default'} disabled={busy} onClick={() => void withPassword()}>
              Use your password
            </Button>
            <Button variant="quiet" disabled={busy} onClick={() => navigate('/signin')}>
              Not {name}?
            </Button>
          </div>
        </Card>
      </div>
    </Section>
  )
}
