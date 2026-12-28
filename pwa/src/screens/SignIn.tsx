import { lazy, Suspense, useEffect, useEffectEvent, useId, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Section, Skeleton } from '../components/ui.tsx'
import { signInPerson } from '../api/bot.ts'
import { explain, runCommand } from '../api/client.ts'
import { canOfferInField, offerInField, stopAsking } from '../auth/passkey.ts'
import { homeOf, mayOffer, personOf, signInWithPasskey, toSignIn, useQuestion, type SignInJson } from '../auth/signin.ts'
import { deviceName } from '../auth/words.ts'
import { Banner, Button, Card, ConfirmWithCode, PageHeader } from '../shared/ui/index.ts'
import type { QrCode } from '../shared/ui/QrCode.tsx'
import { useConnections, type Connection } from '../state/connections.ts'
import { rich, say, t, withWords } from '../language/index.ts'
import { LanguageSwitch } from '../shared/ui/LanguageSwitch.tsx'
import { takeLanguage } from '../auth/language.ts'

/** In place of the QR code when its chunk did not arrive: the link and the secret under it still add the fund. */
const NoQrCode: typeof QrCode = () => <p className="k-hint">{t`The code could not be loaded. Use one of the ways below.`}</p>

/** Only a first sign-in draws a QR code, so its library loads at that step instead of with the app. */
const SetupQrCode = lazy(() =>
  import('../shared/ui/QrCode.tsx').then(
    (module) => ({ default: module.QrCode }),
    () => ({ default: NoQrCode }),
  ),
)

const OfferFaster = lazy(withWords(() => import('../auth/OfferFaster.tsx')))

/** The step a sign-in is at: the bot's answer to the last try (Fund/PersonSignIn in Beyond-Bot-Bybit); then the offer of a faster way. */
type Step = { kind: 'password' } | { kind: 'newPassword' } | { kind: 'code'; setup: { secret: string; link: string } | null } | { kind: 'offer'; connection: Connection; language: string | null | undefined }

/** What goes on once somebody is signed in, with the language the fund has for them. */
type SignedIn = (connection: Connection, language: string | null | undefined) => void

/** Whether the bot's setup link is one a code app reads from a QR code (Fund/Totp.cs SetupLink in Beyond-Bot-Bybit). */
const scannable = (link: string) => link.startsWith('otpauth://')

/** The fund's server, as the build names it; otherwise the one this device signed in to last. */
function defaultServer(): string {
  const built = import.meta.env.VITE_FUND_API as string | undefined
  if (built) return built
  return useConnections.getState().connections.findLast((connection) => connection.person && !connection.demo)?.url ?? ''
}

/**
 * Has the login field offer the passkeys this device has for the fund, where the browser can: one that came along from the
 * person's other devices, or one from before they signed out here. Choosing it signs them in; typing a login works as ever.
 */
function usePasskeyInField(url: string, waiting: boolean, onSignedIn: SignedIn, onProblem: (problem: string) => void, remember: boolean) {
  const [able, setAble] = useState(false)
  useEffect(() => void canOfferInField().then(setAble), [])
  const { data: challenge, refetch } = useQuestion(toSignIn(url), url, able && waiting && url !== '')

  const chosen = useEffectEvent(async (answer: string) => {
    const result = await signInWithPasskey(url, challenge!, answer, remember)
    if ('connection' in result) return onSignedIn(result.connection, result.language)
    onProblem(result.problem)
    void refetch()
  })
  useEffect(() => {
    if (!challenge || !waiting) return
    let over = false
    const since = Date.now()
    void offerInField(challenge.passkey).then((asked) => {
      if (over) return
      if (asked.kind === 'answer') void chosen(asked.answer)
      // Cancelled after a while: wait again, with a new question. At once: this browser will not have it.
      else if (Date.now() - since > 1000) void refetch()
    })
    return () => {
      over = true
      stopAsking()
    }
  }, [challenge, waiting, refetch])
}

/**
 * Signing in to the fund: login and password, then the 6-digit code of the person's code app. A first sign-in replaces the
 * temporary password and adds the code app on the way. The token the bot answers with is kept like a key: with this device's
 * key (remember me), or for this visit only. The API key, for the owner's own use, is under Advanced.
 */
export default function SignIn() {
  // A new login in the address (signing out sends it) starts the form afresh, with that login in it.
  const [params] = useSearchParams()
  const login = params.get('login') ?? ''
  return <SignInForm key={login} givenLogin={login} />
}

function SignInForm({ givenLogin }: { givenLogin: string }) {
  const id = useId()
  const navigate = useNavigate()
  const [server, setServer] = useState(defaultServer)
  const [login, setLogin] = useState(givenLogin)
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [again, setAgain] = useState('')
  const [remember, setRemember] = useState(true)
  const [step, setStep] = useState<Step>({ kind: 'password' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [firstServer] = useState(defaultServer)
  // The person's first page first: the change to their language draws every page again, and would start this form afresh.
  const start: SignedIn = (connection, language) => {
    void navigate(homeOf(connection.person!.role), { replace: true })
    void takeLanguage(connection, language)
  }
  usePasskeyInField(firstServer, step.kind === 'password' && !busy && server === firstServer, start, setError, remember)

  async function send(extra: string[]) {
    setBusy(true)
    setError(null)
    try {
      const args = ['signin', login.trim(), `--password=${password}`, ...extra, '--json']
      const outcome = await runCommand({ url: server.trim(), key: '' }, args)
      if (outcome.kind !== 'ok') return setError(explain(outcome).message)
      const answer = outcome.result.json as SignInJson | null
      if (!answer) return setError(t`The server answered without saying how the sign-in went. Is it the fund’s bot, of a version with people?`)
      // A replaced password is the password from now on.
      if (extra.some((arg) => arg.startsWith('--new-password='))) setPassword(newPassword)
      switch (answer.status) {
        case 'newPasswordRequired':
          return setStep({ kind: 'newPassword' })
        case 'codeSetup':
          return setStep({ kind: 'code', setup: { secret: answer.secret ?? '', link: answer.link ?? '' } })
        case 'codeRequired':
          return setStep({ kind: 'code', setup: null })
        case 'signedIn': {
          const connection = await signInPerson({ url: server.trim(), token: answer.token!, person: personOf(answer.person!), remember })
          const { language } = answer.person!
          if (await mayOffer(connection)) setStep({ kind: 'offer', connection, language })
          else start(connection, language)
        }
      }
    } finally {
      setBusy(false)
    }
  }

  function submitPassword(event: FormEvent) {
    event.preventDefault()
    if (!server.trim() || !login.trim() || !password) return setError(t`Fill in the server, your login and your password.`)
    void send([])
  }

  function submitNewPassword(event: FormEvent) {
    event.preventDefault()
    if (newPassword.length < 8) return setError(t`A password has at least 8 characters.`)
    if (newPassword !== again) return setError(t`The two passwords differ.`)
    void send([`--new-password=${newPassword}`])
  }

  if (step.kind === 'offer')
    return (
      <Section>
        <div className="k-stack" style={{ maxWidth: 560 }}>
          <Suspense fallback={<Skeleton lines={4} />}>
            <OfferFaster connection={step.connection} onDone={() => start(step.connection, step.language)} />
          </Suspense>
        </div>
      </Section>
    )

  return (
    <Section>
      <div className="k-stack" style={{ maxWidth: 560 }}>
        <PageHeader title={t`Sign in`} meta={step.kind === 'password' ? t`To Beyond Hedge Fund, with your login, your password and your code app.` : t`As ${login.trim()}.`} />
        {error ? <Banner tone="error" title={say(error)} /> : null}

        {step.kind === 'password' ? (
          <Card>
            <form className="k-form" onSubmit={submitPassword} noValidate>
              <div className="k-field">
                <label htmlFor={`${id}-server`}>{t`Server`}</label>
                <input id={`${id}-server`} className="k-input" type="url" inputMode="url" autoComplete="url" spellCheck={false} value={server}
                  onChange={(event) => setServer(event.target.value)} placeholder="https://fund.example.com" />
                <span className="k-hint">{import.meta.env.VITE_FUND_API ? t`Filled in for you: the fund’s server.` : t`The fund gives you this address.`}</span>
              </div>
              <div className="k-field">
                <label htmlFor={`${id}-login`}>{t`Login`}</label>
                <input id={`${id}-login`} className="k-input" type="text" autoComplete="username webauthn" autoCapitalize="none" spellCheck={false} value={login}
                  onChange={(event) => setLogin(event.target.value)} />
              </div>
              <div className="k-field">
                <label htmlFor={`${id}-password`}>{t`Password`}</label>
                <input id={`${id}-password`} className="k-input" type="password" autoComplete="current-password" value={password}
                  onChange={(event) => setPassword(event.target.value)} />
              </div>
              <label className="k-check">
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> {t`Remember me on this device`}
              </label>
              <Button type="submit" variant="primary" size="large" busy={busy}>
                {t`Continue`}
              </Button>
            </form>
          </Card>
        ) : null}

        {step.kind === 'newPassword' ? (
          <Card title={t`Choose your own password`}>
            <p className="k-hint">{t`The password you were given is for the first sign-in only.`}</p>
            <form className="k-form" onSubmit={submitNewPassword} noValidate>
              <div className="k-field">
                <label htmlFor={`${id}-new`}>{t`New password`}</label>
                <input id={`${id}-new`} className="k-input" type="password" autoComplete="new-password" value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)} />
                <span className="k-hint">{t`At least 8 characters.`}</span>
              </div>
              <div className="k-field">
                <label htmlFor={`${id}-again`}>{t`New password again`}</label>
                <input id={`${id}-again`} className="k-input" type="password" autoComplete="new-password" value={again}
                  onChange={(event) => setAgain(event.target.value)} />
              </div>
              <Button type="submit" variant="primary" size="large" busy={busy}>
                {t`Continue`}
              </Button>
            </form>
          </Card>
        ) : null}

        {step.kind === 'code' ? (
          <Card title={step.setup ? t`Add the fund to your code app` : t`Your 6-digit code`}>
            <ConfirmWithCode confirmLabel={t`Sign in`} busy={busy} onConfirm={(code) => void send([`--code=${code}`, '--device', deviceName()])}>
              {step.setup ? (
                <div className="k-stack" style={{ gap: 12 }}>
                  <p>
                    {t`A code app (Google Authenticator, 1Password, Authy and others) makes the code you are asked for at every sign-in.`}
                    {scannable(step.setup.link) ? ` ${t`Scan this code with the code app on your phone:`}` : ''}
                  </p>
                  {scannable(step.setup.link) ? (
                    <Suspense fallback={<Skeleton lines={6} />}>
                      <SetupQrCode text={step.setup.link} label={t`QR code for your code app: Beyond Hedge Fund, ${login.trim()}`} />
                    </Suspense>
                  ) : null}
                  <p>{t`On this phone? Open it in your code app instead:`}</p>
                  <p>
                    <a className="k-btn k-btn-secondary" href={step.setup.link}>
                      {t`Open in your code app`}
                    </a>
                  </p>
                  <p className="k-label">{t`Or type this secret`}</p>
                  <p className="k-secret">{step.setup.secret}</p>
                  <p>{t`Then type the code it shows:`}</p>
                </div>
              ) : (
                <p>{t`Open your code app and type the code it shows for Beyond Hedge Fund.`}</p>
              )}
            </ConfirmWithCode>
          </Card>
        ) : null}

        {step.kind === 'password' ? (
          <p>
            {t`New here?`}{' '}
            <Link className="k-btn k-btn-quiet" to="/demo">
              {t`Try the demo`}
            </Link>
          </p>
        ) : null}

        <details className="foot">
          <summary>{t`Advanced`}</summary>
          <p>{rich()`The fund’s owner can also ${<Link to="/connect">{t`Connect with an API key`}</Link>}.`}</p>
        </details>
        <LanguageSwitch before />
      </div>
    </Section>
  )
}
