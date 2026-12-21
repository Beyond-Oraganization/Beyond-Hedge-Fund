import { useState } from 'react'
import { Link } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Banner, Button, Card } from '../shared/ui/index.ts'
import { useConnections, type Connection, type DemoStep } from '../state/connections.ts'
import { tellTheFund } from './visit.ts'

const STEPS: { step: DemoStep; title: string; text: string; to?: string }[] = [
  { step: 'start', title: 'Start a strategy', text: 'Choose one of the three, an account and a budget. It trades by itself from then on.', to: '/my-strategies' },
  { step: 'skip', title: 'Skip a week', text: 'With the button at the top. Then see here what your strategies made or lost.' },
  { step: 'statement', title: 'Open a statement', text: 'Every month on one page, to print or to keep.', to: '/me' },
]

/** On Home, in the demo: three things that show what the app is for, ticked off as they are done. */
export function ThingsToTry({ connection }: { connection: Connection }) {
  const { tried } = connection.demo!
  return (
    <Card title={tried.length === STEPS.length ? 'You have seen the main things' : 'Three things to try'}>
      <ol className="k-tries">
        {STEPS.map(({ step, title, text, to }) => {
          const done = tried.includes(step)
          return (
            <li key={step} className={done ? 'done' : undefined}>
              <span className="k-try-mark" aria-hidden="true">
                {done ? <Icon name="check" /> : null}
              </span>
              <span>
                <strong>{to ? <Link to={to}>{title}</Link> : title}</strong>
                {done ? <span className="vh"> (done)</span> : null}
                <br />
                <span className="k-hint">{text}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

/** At the end of Home, in the demo: becoming a client. It is the fund's to answer; nothing here signs anybody up. */
export function AskToJoin({ connection }: { connection: Connection }) {
  const updateDemo = useConnections((state) => state.updateDemo)
  const { email, askedAt } = connection.demo!
  const [busy, setBusy] = useState(false)

  async function ask() {
    setBusy(true)
    await updateDemo(connection.id, { askedAt: Date.now() })
    await tellTheFund(connection.id)
    setBusy(false)
  }

  if (askedAt)
    return (
      <Banner tone="ok" title="You asked to become a client">
        The fund answers to {email}. Until then the demo is yours to play with.
      </Banner>
    )
  return (
    <Card title="Become a client?">
      <div className="k-stack" style={{ gap: 12 }}>
        <p>Ask, and the fund writes to {email}. Real trading can lose money: nothing in the demo shows what it would bring you.</p>
        <div className="k-row">
          <Button variant="primary" busy={busy} onClick={() => void ask()}>
            Ask to become a client
          </Button>
        </div>
      </div>
    </Card>
  )
}
