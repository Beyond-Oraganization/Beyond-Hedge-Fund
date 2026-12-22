import { useId, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Section } from '../components/ui.tsx'
import { Banner, Button, Card, PageHeader } from '../shared/ui/index.ts'
import { useConnections } from '../state/connections.ts'

/** The bot's own rules (Fund/DemoVisitors.cs), said before anything is sent. */
function problemWith(name: string, email: string): string | null {
  if (!name || name.length > 100) return 'Give your name, in up to 100 characters.'
  return email.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email) ? null : 'That does not look like an e-mail address.'
}

/**
 * The way into the demo, for people who are not clients: a name and an e-mail, no password. It opens at once; the fund hears of it
 * when it can be reached. A device that has a demo goes on with it.
 */
export default function DemoStart() {
  const id = useId()
  const navigate = useNavigate()
  const { connections, addDemo, setActive } = useConnections()
  const known = connections.find((connection) => connection.demo)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [mayWrite, setMayWrite] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function start(event: FormEvent) {
    event.preventDefault()
    const problem = problemWith(name.trim(), email.trim())
    setError(problem)
    if (problem) return
    setBusy(true)
    // The band tells the fund of them (DemoBand.tsx).
    await addDemo({ name: name.trim(), email: email.trim(), mayWrite })
    navigate('/home', { replace: true })
  }

  if (known)
    return (
      <Section>
        <div className="k-stack" style={{ maxWidth: 560 }}>
          <PageHeader title="Your demo" meta={`${known.name}, what you started is still here.`} />
          <Card>
            <Button variant="primary" size="large" onClick={() => void setActive(known.id).then(() => navigate('/home', { replace: true }))}>
              Go on with the demo
            </Button>
          </Card>
        </div>
      </Section>
    )

  return (
    <Section>
      <div className="k-stack" style={{ maxWidth: 560 }}>
        <PageHeader title="Try the demo" meta="See the app as a client of the fund does: two practice accounts, strategies to start, trades to follow." />
        {error ? <Banner tone="error" title={error} /> : null}
        <Card>
          <form className="k-form" onSubmit={(event) => void start(event)} noValidate>
            <p>The money and the prices are made up, and everything happens on this device. It says nothing about what the fund’s strategies earn or lose.</p>
            <div className="k-field">
              <label htmlFor={`${id}-name`}>Name</label>
              <input id={`${id}-name`} className="k-input" type="text" autoComplete="name" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
            </div>
            <div className="k-field">
              <label htmlFor={`${id}-email`}>E-mail</label>
              <input id={`${id}-email`} className="k-input" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)}
                aria-describedby={`${id}-kept`} />
              <span className="k-hint" id={`${id}-kept`}>
                The fund sees your name, your e-mail and when you were here. It is deleted when you leave the demo, unless you asked to become a client, or 90 days after your last visit.
              </span>
            </div>
            <label className="k-check">
              <input type="checkbox" checked={mayWrite} onChange={(event) => setMayWrite(event.target.checked)} /> The fund may write to me about becoming a client
            </label>
            <Button type="submit" variant="primary" size="large" busy={busy}>
              Start the demo
            </Button>
          </form>
        </Card>
        <p className="k-hint">
          Already a client? <Link to="/signin">Sign in</Link>
        </p>
      </div>
    </Section>
  )
}
