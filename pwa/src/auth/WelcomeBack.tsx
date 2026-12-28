import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Section } from '../components/ui.tsx'
import { useOnline } from '../hooks/env.ts'
import { Banner, Button, Card } from '../shared/ui/index.ts'
import { useConnections, type Connection } from '../state/connections.ts'
import { askForPasskey } from './passkey.ts'
import { SecretPad } from './SecretPad.tsx'
import { homeOf, signInWithPasskey, signInWithSecret, tooOld, toSignIn, useQuestion, type CameBack, type Challenge } from './signin.ts'
import { opener } from './words.ts'
import { say, t } from '../language/index.ts'

/**
 * Where a person with a fast way back lands when their sign-in on this device ended, or was locked: one press and their
 * fingerprint, face or the device's code, or their PIN or pattern. The screen they were on stays as it was behind this one
 * (app/Shell.tsx).
 */
export default function WelcomeBack({ connection }: { connection: Connection }) {
  const navigate = useNavigate()
  const online = useOnline()
  const forgetFastWay = useConnections((state) => state.forgetFastWay)
  const question = useQuestion(toSignIn(connection.url), connection.url, online)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [gone, setGone] = useState(false)
  const person = connection.person!
  const name = person.name.split(' ')[0]!
  const way = connection.quick!.kind
  // A bot from before passkeys, or one that forgot this device's: only the password is left.
  const passwordOnly = gone || tooOld(question.error)

  /** One try at coming back. `answer` is null when there is nothing to send: the prompt was cancelled. */
  async function comeBackIn(challenge: Challenge | undefined, answer: (challenge: Challenge) => Promise<CameBack | null>) {
    setBusy(true)
    setProblem(null)
    try {
      // A PIN can be faster than the question: then it waits for it.
      const asked = challenge ?? (await question.refetch()).data
      if (!asked) return
      const result = await answer(asked)
      if (!result) return
      if ('connection' in result) {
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

  async function withPasskey(challenge: Challenge): Promise<CameBack | null> {
    const asked = await askForPasskey(challenge.passkey)
    if (asked.kind === 'answer') return signInWithPasskey(connection.url, challenge, asked.answer)
    if (asked.kind !== 'stopped') setProblem(t`That didn’t work. Try again, or use your password.`)
    return null
  }

  async function withPassword() {
    if (gone) await forgetFastWay(connection.id)
    navigate(`/signin?login=${encodeURIComponent(person.login)}`)
  }

  return (
    <Section>
      <div className="k-stack" style={{ maxWidth: 560 }}>
        {/* No PageHeader: it names the window, which keeps the name of the screen behind this one. */}
        <header className="k-page-head">
          <h1 className="k-title">{t`Welcome back, ${name}`}</h1>
          <p className="k-meta">{t`The app is locked on this device.`}</p>
        </header>
        {problem ? <Banner tone="error" title={say(problem)} /> : null}
        {!online ? (
          <Banner tone="warn" title={t`You are offline`}>
            {t`The app opens again when it can reach the fund’s server.`}
          </Banner>
        ) : question.isError && !question.data && !passwordOnly ? (
          <Banner
            tone="error"
            title={t`The fund’s server could not be reached`}
            action={
              <Button busy={question.isFetching} onClick={() => void question.refetch()}>
                {t`Try again`}
              </Button>
            }
          />
        ) : null}
        <Card>
          <div className="k-stack" style={{ gap: 12 }}>
            {passwordOnly ? null : way === 'passkey' ? (
              <Button variant="primary" size="large" icon="lock" busy={busy} disabled={!online || !question.data} onClick={() => void comeBackIn(question.data, withPasskey)}>
                {t`Use ${opener()}`}
              </Button>
            ) : online ? (
              <>
                <p className="k-label" style={{ textAlign: 'center' }}>
                  {way === 'pin' ? t`Type your PIN` : t`Draw your pattern, or tap its dots`}
                </p>
                <SecretPad kind={way} label={way === 'pin' ? t`Your PIN` : t`Your pattern`} busy={busy} onDone={(secret) => void comeBackIn(question.data, (challenge) => signInWithSecret(connection, challenge, secret))} />
              </>
            ) : null}
            <Button variant={passwordOnly ? 'primary' : 'secondary'} size={passwordOnly ? 'large' : 'default'} disabled={busy} onClick={() => void withPassword()}>
              {t`Use your password`}
            </Button>
            <Button variant="quiet" disabled={busy} onClick={() => navigate('/signin')}>
              {t`Not ${name}?`}
            </Button>
          </div>
        </Card>
      </div>
    </Section>
  )
}
