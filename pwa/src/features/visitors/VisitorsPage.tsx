import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useAction } from '../../api/bot.ts'
import { CommandFailure } from '../../api/client.ts'
import { Section } from '../../components/ui.tsx'
import { fmtTime } from '../../format.ts'
import { Badge, Banner, Button, ButtonLink, Card, CopyButton, EmptyState, PageHeader } from '../../shared/ui/index.ts'
import { desktopBridge } from '../../storage/local-store.ts'
import { temporaryPassword, usePeople } from '../admin/admin.ts'
import { dayName } from '../portfolio/ActivityList.tsx'
import { ClientRead } from '../portfolio/ClientRead.tsx'
import { demoLink, invitation, mailto } from './invitation.ts'
import { MOST_VISITORS, promotedAs, suggestLogin, useVisitors, waiting, type Visitor } from './visitors.ts'

/**
 * What the owner has to hand over to a visitor they made a client. `sure` is false when the bot's answer was lost on the way: it
 * may have done it all the same, and then the list says so at its next refresh.
 */
type HandOver = { id: number; login: string; password: string; client: number | null; sure: boolean }

const CHANGED = ['visitors', 'people', 'clients', 'managed', 'overview', 'audit']
const words = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))
/** A failure that does not tell whether the bot did what it was asked. */
const answerLost = (failure: unknown) => failure instanceof CommandFailure && ['unreachable', 'badResponse', 'cancelled'].includes(failure.kind)

/** "today", "yesterday" or "on Fri 7 Nov". */
const onDay = (at: string) => {
  const day = dayName(at)
  return /^(Today|Yesterday)$/.test(day) ? day.toLowerCase() : `on ${day}`
}

/** Whether the owner may write to them: they asked for it, or agreed to it in the demo. */
const mayWriteTo = (visitor: Visitor) => visitor.mayWrite || visitor.askedAt !== null

function aboutWriting(visitor: Visitor): string {
  if (visitor.askedAt) return `They asked to become a client ${onDay(visitor.askedAt)}, so they expect to hear from you.`
  return visitor.mayWrite ? 'They agreed that the fund may write to them.' : 'They did not agree to be written to: wait until they ask.'
}

/** Takes somebody off the list, after asking in place. */
function Remove({ visitor, onRemoved }: { visitor: Visitor; onRemoved: () => void }) {
  const run = useAction()
  const [step, setStep] = useState<'closed' | 'asking' | 'busy'>('closed')
  const [error, setError] = useState<string | null>(null)

  async function remove() {
    setStep('busy')
    setError(null)
    try {
      await run(['visitors', 'remove', String(visitor.id)], { invalidate: CHANGED })
      onRemoved()
    } catch (failure) {
      setError(words(failure))
      setStep('asking')
    }
  }

  if (step === 'closed')
    return (
      <div className="k-row">
        <Button variant="quiet" onClick={() => setStep('asking')}>
          Remove from the list
        </Button>
      </div>
    )
  return (
    <div className="k-row" role="group" aria-label={`Remove ${visitor.name}?`}>
      <span className="k-hint">The fund forgets their name and e-mail. The demo on their device keeps working.</span>
      <Button variant="danger" busy={step === 'busy'} onClick={() => void remove()}>
        Remove
      </Button>
      <Button variant="quiet" disabled={step === 'busy'} onClick={() => setStep('closed')}>
        Keep
      </Button>
      {error ? (
        <p className="k-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** Everything a new client needs, already filled in; one press makes the sign-in, the client and the link between them. */
function MakeClient({ visitor, logins, before, onMade, onFailed, onRemoved }: { visitor: Visitor; logins: string[]; before: HandOver | undefined; onMade: (given: HandOver) => void; onFailed: () => void; onRemoved: () => void }) {
  const id = useId()
  const run = useAction()
  // Until the owner types a login of their own, it follows who has which: another device may have added someone.
  const [typed, setTyped] = useState<string | null>(null)
  const [client, setClient] = useState(visitor.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const login = typed ?? suggestLogin(visitor, logins)

  async function make(event: FormEvent) {
    event.preventDefault()
    if (!login.trim()) return setError('Give them a login: 3 to 64 letters, digits, dots, _ or -.')
    setBusy(true)
    setError(null)
    // The same password again after a lost answer: if the bot did take the first try, this is still the one it knows.
    const asked = { id: visitor.id, login: login.trim(), password: before?.password ?? temporaryPassword(), client: null }
    try {
      const result = await run(['visitors', 'promote', String(visitor.id), `--login=${asked.login}`, `--password=${asked.password}`, ...(client.trim() ? [`--client=${client.trim()}`] : []), '--json'], { invalidate: CHANGED })
      onMade({ ...asked, ...promotedAs(result), sure: true })
    } catch (failure) {
      if (answerLost(failure)) onMade({ ...asked, sure: false })
      setError(words(failure))
      onFailed()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p>
        First tried the demo {onDay(visitor.createdAt)}. {aboutWriting(visitor)} <span className="k-hint">Nobody checked the name or the e-mail: anyone can type them.</span>
      </p>
      {visitor.person ? (
        <p>
          <strong>{visitor.person}</strong> already signs in with this e-mail. <Link to="/people">Open People</Link>
        </p>
      ) : null}
      <form className="k-row" onSubmit={make} noValidate>
        <div className="k-field k-grow">
          <label htmlFor={`${id}-login`}>Login</label>
          <input id={`${id}-login`} className="k-input" value={login} maxLength={64} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} onChange={(event) => setTyped(event.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
        </div>
        <div className="k-field k-grow">
          <label htmlFor={`${id}-client`}>Client’s name</label>
          <input id={`${id}-client`} className="k-input" value={client} maxLength={100} autoComplete="off" onChange={(event) => setClient(event.target.value)} />
        </div>
        <Button type="submit" variant="primary" busy={busy}>
          Make client
        </Button>
      </form>
      {error ? (
        <p className="k-field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : null}
      <Remove visitor={visitor} onRemoved={onRemoved} />
    </>
  )
}

/** The two things to send a new client, by two different ways, and where to go on. */
function Handed({ visitor, given, onDone }: { visitor: Visitor; given: HandOver; onDone: () => void }) {
  // The button pressed is gone: go on from what it did.
  const place = useRef<HTMLDivElement>(null)
  useEffect(() => {
    place.current?.focus({ preventScroll: true })
    place.current?.scrollIntoView?.({ block: 'start' })
  }, [])
  const message = invitation({ name: visitor.name, login: given.login })
  return (
    <div className="k-stack k-handed" ref={place} tabIndex={-1} role="group" aria-label={`${visitor.name} is a client now`}>
      <Banner tone="ok" title={`${visitor.name} is a client now`}>
        Send them these two, each by a different way, so that nobody who sees one of them can sign in.
      </Banner>
      <ol className="k-handover">
        <li>
          <h2>The invitation</h2>
          <p className="k-letter">{message.text}</p>
          <div className="k-row">
            <CopyButton text={message.text} shown>
              Copy the invitation
            </CopyButton>
            {/* The desktop app opens web links only (desktop/src/main.js). */}
            {visitor.email && mayWriteTo(visitor) && !desktopBridge() ? (
              <a className="k-btn k-btn-secondary" href={mailto(visitor.email, message)}>
                Write an e-mail
              </a>
            ) : null}
          </div>
        </li>
        <li>
          <h2>The temporary password</h2>
          <p className="k-hint">In person, by phone, or in a message to a number you know. It is shown only now; if it gets lost, “Reset password” on People gives a new one.</p>
          <p className="k-secret">{given.password}</p>
          <div className="k-row">
            <CopyButton text={given.password} shown>
              Copy the password
            </CopyButton>
          </div>
        </li>
      </ol>
      <p>Next, on their client page: link their trading account and set what they may start.</p>
      <div className="k-row">
        <ButtonLink variant="primary" to={given.client != null ? `/clients/${given.client}` : '/clients'}>
          {given.client != null ? 'Open their client page' : 'Open Clients'}
        </ButtonLink>
        <Button variant="quiet" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  )
}

/** Who became a client through the demo, folded away: their place is Clients now. */
function BecameClients({ visitors }: { visitors: Visitor[] }) {
  if (!visitors.length) return null
  return (
    <details className="foot">
      <summary>Became clients ({visitors.length})</summary>
      <ul className="k-became">
        {visitors.map((visitor) => (
          <li key={visitor.id}>
            {visitor.name}
            {visitor.person ? `, who signs in as ${visitor.person}` : ''}: {fmtTime(Date.parse(visitor.promotedAt!)).slice(0, 10)}
          </li>
        ))}
      </ul>
    </details>
  )
}

/**
 * Who tried the demo and is not in the system (docs/sign-in-and-demo-plan.md, 8.5, in Beyond-Bot-Bybit): one line a person, whoever
 * asked to become a client first, and "Make client" in the line. The owner's page only.
 */
export default function VisitorsPage() {
  const visitors = useVisitors()
  const people = usePeople()
  const logins = people.data?.parsed.ok ? people.data.parsed.value.map((person) => person.login) : []
  // By the visitor's id: the list changes under the owner's hands when somebody new asks.
  const [open, setOpen] = useState<number | null>(null)
  const [handOvers, setHandOvers] = useState<HandOver[]>([])
  const [said, setSaid] = useState<string | null>(null)

  const forget = (id: number) => setHandOvers((all) => all.filter((given) => given.id !== id))
  const keep = (given: HandOver) => setHandOvers((all) => [...all.filter((other) => other.id !== given.id), given])
  const refresh = () => void Promise.all([visitors.refetch(), people.refetch()])

  /** What to hand over for a visitor, once it is certain that they are a client. */
  const handOverOf = (visitor: Visitor): HandOver | undefined => {
    const given = handOvers.find((other) => other.id === visitor.id)
    if (given?.sure) return given
    return given && visitor.promotedAt ? { ...given, login: visitor.person ?? given.login } : undefined
  }

  const line = (visitor: Visitor) => {
    const given = handOverOf(visitor)
    const opened = open === visitor.id
    return (
      <li key={visitor.id} className={opened ? 'open' : undefined}>
        {given ? null : (
          <>
            <div className="k-person-who">
              <strong>{visitor.name}</strong>
              {visitor.askedAt ? <Badge tone="ok">Asked to join</Badge> : null}
            </div>
            <div className="k-person-more">
              <span className="k-person-mail">{visitor.email}</span>
              <span>Seen {onDay(visitor.lastSeenAt)}</span>
              <span>
                {visitor.visits} {visitor.visits === 1 ? 'visit' : 'visits'}
              </span>
            </div>
            <Button aria-expanded={opened} aria-label={`${opened ? 'Close' : 'Make client'}: ${visitor.name}`} onClick={() => setOpen(opened ? null : visitor.id)}>
              {opened ? 'Close' : 'Make client'}
            </Button>
          </>
        )}
        {given ? (
          <div className="k-person-open">
            <Handed visitor={visitor} given={given} onDone={() => forget(visitor.id)} />
          </div>
        ) : opened ? (
          <div className="k-person-open">
            <MakeClient
              visitor={visitor}
              logins={logins}
              before={handOvers.find((other) => other.id === visitor.id)}
              onMade={keep}
              onFailed={refresh}
              onRemoved={() => {
                setOpen(null)
                setSaid(`${visitor.name} is off the list.`)
              }}
            />
          </div>
        ) : null}
      </li>
    )
  }

  return (
    <Section>
      <div className="k-stack">
        <div>
          <PageHeader
            title="Demo visitors"
            meta="People who try the demo and are not in the system yet. Only the owner sees this page."
            actions={<CopyButton text={demoLink()}>Copy the demo link</CopyButton>}
          />
          <p className="k-hint" role="status">
            {said}
          </p>
        </div>
        <ClientRead query={visitors} what="visitors">
          {(all) => {
            const shown = waiting(all, handOvers.map((given) => given.id))
            return (
              <>
                {all.length >= MOST_VISITORS ? (
                  <Banner tone="warn" title="The list is full">
                    {`It holds ${MOST_VISITORS.toLocaleString('en-US')} people. Whoever tries the demo now is not on it, even if they ask to become a client. Remove some to make room.`}
                  </Banner>
                ) : null}
                {shown.length ? (
                  <ul className="k-people" aria-label="People trying the demo">
                    {shown.map(line)}
                  </ul>
                ) : (
                  <Card>
                    <EmptyState title={all.length ? 'Nobody is waiting' : 'Nobody has tried the demo yet'}>Send somebody the demo link. They give a name and an e-mail, and appear here.</EmptyState>
                  </Card>
                )}
                <BecameClients visitors={all.filter((visitor) => visitor.promotedAt && !shown.includes(visitor))} />
              </>
            )
          }}
        </ClientRead>
        <p className="k-hint">Whoever is away for 90 days leaves the list by themselves, unless they became a client.</p>
      </div>
    </Section>
  )
}
