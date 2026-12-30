import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useAction, useRead } from '../../api/bot.ts'
import { plainNumber } from '../../api/commands.ts'
import { sessionName } from '../../api/session.ts'
import type { TradingSessionState } from '../../api/types.ts'
import { AmountInput, showMistakes } from '../../components/ReadInput.tsx'
import { Section, Skeleton } from '../../components/ui.tsx'
import { fmtMoney } from '../../format.ts'
import { ACCOUNT_SESSIONS, useAccountSessions } from '../../hooks/accountSessions.ts'
import { useMyAccounts } from '../../hooks/accounts.ts'
import { Badge, Banner, Button, Card, Change, EmptyState, PageHeader } from '../../shared/ui/index.ts'
import { AccountSwitch } from '../accounts/AccountSwitch.tsx'
import { ClientRead } from '../portfolio/ClientRead.tsx'
import { inSentence, marketName, strategyName } from '../portfolio/words.ts'
import { marketWords, onceEach, strategyOf } from '../../strategy/pairs.ts'
import { readBudget, readCheck, type StartCheck } from '../trading/check.ts'
import { newestBySetup, testedWords, usePublished, type PublishedBacktest } from '../published/published.ts'
import { riskWord, sizingWords, useMenu, type MenuSetup } from './menu.ts'

/** "7 Nov" (UTC). */
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** What a start or a stop changes, besides the account's own strategies. */
const CHANGED = [ACCOUNT_SESSIONS, 'session-of', 'activity', 'accounts']

/**
 * One strategy trading for the client, under the menu's name: what it trades, since when, what it trades with and what its
 * closed trades made, and Stop, which asks in place. Stop names the session and its account, as the bot does: two accounts can
 * each run a strategy of the same name. `where` is the account's name when the client has several.
 */
function Running({ session, account, where, menu }: { session: TradingSessionState; account: string; where: string | null; menu: MenuSetup[] }) {
  const run = useAction()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = strategyOf(session)
  const shown = strategyName(session, menu)
  const spoken = `${inSentence(shown)}${where ? ` on ${where}` : ''}`
  const budget = session.budget
  const open = budget?.open ?? 0

  async function stop() {
    setBusy(true)
    setError(null)
    try {
      await run(['trading', 'stop', '--name', name], { invalidate: CHANGED, account })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      setBusy(false)
    }
  }

  return (
    <li className="k-strategy">
      <div className="k-row k-strategy-head">
        <strong className="k-grow-text">{shown}</strong>
        {open ? <Badge tone="neutral">{open === 1 ? '1 trade open' : `${open} trades open`}</Badge> : null}
      </div>
      <p className="k-hint">
        {marketWords(marketName(session.market.symbol), session.pair && marketName(session.pair.symbol))} · since {day(session.startedAt)}
        {budget ? ` · budget ${fmtMoney(budget.amount, budget.currency)}` : ''} · {session.trades === 1 ? '1 trade' : `${session.trades} trades`}
      </p>
      {budget?.results != null ? (
        <p>
          Closed trades so far <Change kind="money" value={budget.results} currency={budget.currency} />
        </p>
      ) : null}
      {error ? <Banner tone="error" title={error} /> : null}
      {asking ? (
        <div className="k-confirm" role="group" aria-label={`Stop ${spoken}?`}>
          <p>
            <strong>Stop {spoken}?</strong> It won’t open new trades.{' '}
            {open ? `${open === 1 ? 'Its open trade stays' : `Its ${open} open trades stay`} open until the fund closes ${open === 1 ? 'it' : 'them'}.` : 'It has no trade open now.'}
          </p>
          <div className="k-row">
            <Button variant="danger" busy={busy} onClick={() => void stop()}>
              Stop it
            </Button>
            <Button variant="quiet" disabled={busy} onClick={() => setAsking(false)}>
              Keep it running
            </Button>
          </div>
        </div>
      ) : (
        <div className="k-row">
          <Button variant="secondary" icon="stop" onClick={() => setAsking(true)} aria-label={`Stop ${spoken}`}>
            Stop
          </Button>
        </div>
      )}
    </li>
  )
}

/** The check of one budget on one account: a check made for another account, or another amount, says nothing about this one. */
type Checked = { account: string; budget: number | null; result: StartCheck }

/**
 * Choosing where and with how much a setup trades: the account first when the client has several (none is chosen for them unless
 * the page shows one), then a budget within the largest their limits allow there, the bot's check of it, and Start. Every question
 * names the account, and the start trades real money only on a Live one, and only when the bot is told so.
 */
function AddForm({ setup, logins, nameOf, narrowed, onDone }: { setup: MenuSetup; logins: string[]; nameOf: (login: string) => string; narrowed: string | null; onDone: (text: string) => void }) {
  const id = useId()
  const read = useRead()
  const run = useAction()
  const { accounts } = useMyAccounts()
  const several = logins.length > 1
  const [picked, setPicked] = useState<string | null>(several ? narrowed : (logins[0] ?? null))
  const chosen = picked ? (accounts.find((account) => account.login === picked) ?? null) : null
  const live = chosen?.live ?? false
  const currency = chosen?.currency ?? ''
  const [text, setText] = useState('')
  const [largest, setLargest] = useState<{ account: string; amount: number | null } | null>(null)
  const [check, setCheck] = useState<Checked | null>(null)
  const [busy, setBusy] = useState<'check' | 'start' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const budget = readBudget(text)
  // Half of "1 000,50" is no mistake yet: only once the field is left, or Check is pressed.
  const [finished, setFinished] = useState(false)
  const mistake = finished ? budget.error : null
  const form = useRef<HTMLDivElement>(null)
  // A budget that cannot be read is null too, like none at all: a check without a budget says nothing about it.
  const checked = check && !budget.error && check.account === picked && check.budget === budget.amount ? check.result : null
  const most = largest?.account === picked ? largest.amount : null

  // The largest budget their limits allow on this account, from a check without one.
  useEffect(() => {
    if (!picked) return
    let current = true
    void read(['trading', 'check', '--setup', String(setup.id), '--json'], undefined, picked)
      .then((result) => {
        if (current) setLargest({ account: picked, amount: readCheck(result) ? ((result.json as { largestBudget?: number | null }).largestBudget ?? null) : null })
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [read, setup.id, picked])

  function pick(login: string | null) {
    setPicked(login)
    setCheck(null)
    setError(null)
  }

  async function runCheck() {
    if (!picked) return
    if (budget.error) return showMistakes(form.current, () => setFinished(true))
    setBusy('check')
    setError(null)
    try {
      const result = readCheck(await read(['trading', 'check', '--setup', String(setup.id), ...(budget.amount != null ? ['--budget', plainNumber(budget.amount)] : []), '--json'], undefined, picked))
      if (result) setCheck({ account: picked, budget: budget.amount, result })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }

  async function start() {
    if (!picked || budget.error) return
    setBusy('start')
    setError(null)
    try {
      await run(['trading', 'start', '--setup', String(setup.id), ...(budget.amount != null ? ['--budget', plainNumber(budget.amount)] : []), ...(live ? ['--live'] : [])], {
        invalidate: CHANGED,
        account: picked,
      })
      onDone(`${setup.name} is trading for you${several ? ` on ${nameOf(picked)}` : ''}${budget.amount != null ? ` with ${fmtMoney(budget.amount, currency)}` : ''}. Its first trade can come at the next candle’s close.`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="k-stack k-add" ref={form}>
      {several ? <AccountSwitch legend="Trade on" logins={logins} nameOf={nameOf} value={picked} onChange={pick} disabled={busy !== null} /> : null}
      {picked ? (
        <>
          <div className="k-field">
            <label htmlFor={id}>Budget{currency ? `, in ${currency}` : ''}</label>
            <AmountInput
              kit
              id={id}
              value={text}
              onChange={(typed) => {
                setText(typed)
                setFinished(false)
                setError(null)
              }}
              onBlur={() => setFinished(true)}
              currency={currency}
              error={mistake}
              describedBy={mistake ? `${id}-error ${id}-hint` : `${id}-hint`}
            />
            {mistake ? (
              <p className="k-field-error" id={`${id}-error`}>
                {mistake}
              </p>
            ) : null}
            <p className="k-hint" id={`${id}-hint`}>
              {most != null ? `At most ${fmtMoney(most, currency)} on this account. The strategy trades with this money plus what it makes or loses.` : 'The strategy trades with this money plus what it makes or loses.'}
            </p>
          </div>
          {live ? <Banner tone="warn" title="This account trades real money" /> : null}
          {checked ? (
            checked.wouldStart ? (
              <Banner tone="ok" title="It would start">
                {checked.text}
              </Banner>
            ) : (
              <Banner tone="error" title="It would not start">
                {checked.refusal ?? checked.text}
              </Banner>
            )
          ) : null}
          {error ? <Banner tone="error" title={error} /> : null}
          <div className="k-row">
            {checked?.wouldStart ? (
              <Button variant="primary" icon="play" busy={busy === 'start'} disabled={busy !== null} onClick={() => void start()}>
                {several ? `Start on ${nameOf(picked)}` : `Start ${setup.name}`}
              </Button>
            ) : (
              <Button variant="primary" busy={busy === 'check'} disabled={busy !== null} onClick={() => void runCheck()}>
                Check
              </Button>
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}

/**
 * A setup of the menu, as a client reads it: its name, risk and description, how it sizes, and how the fund tested it (its
 * newest published backtest); Choose opens where and with how much it trades. There is nothing to choose without an account.
 */
function Offer({ setup, tested, chosen, onChoose, children }: { setup: MenuSetup; tested: PublishedBacktest | undefined; chosen: boolean; onChoose: (() => void) | null; children: ReactNode }) {
  return (
    <li className="k-strategy">
      <div className="k-row k-strategy-head">
        <strong className="k-grow-text">{setup.name}</strong>
        <Badge tone={setup.risk === 'bold' ? 'warn' : 'neutral'}>{riskWord(setup.risk)}</Badge>
      </div>
      <p>{setup.description}</p>
      <p className="k-hint">{sizingWords(setup.sizing)}.</p>
      {tested ? (
        <p className="k-hint">
          <strong>{tested.title}.</strong> {testedWords(tested)}
          {tested.note ? ` ${tested.note}` : ''}
        </p>
      ) : null}
      {chosen ? (
        children
      ) : onChoose ? (
        <div className="k-row">
          <Button variant="secondary" onClick={onChoose} aria-label={`Choose ${setup.name}`}>
            Choose
          </Button>
        </div>
      ) : null}
    </li>
  )
}

/** One account's part of a card, under its name. */
export function AccountGroup({ name, children }: { name: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="k-account-group" aria-labelledby={id}>
      <h3 className="k-account-name" id={id}>
        {name}
      </h3>
      {children}
    </section>
  )
}

/** What trades on each account: one group per account, under its name, when the client has several. */
function RunningOn({ logins, several, nameOf, menu }: { logins: string[]; several: boolean; nameOf: (login: string) => string; menu: MenuSetup[] }) {
  const reads = useAccountSessions(logins)
  const list = (login: string, running: TradingSessionState[]) => (
    <ul className="k-strategies">
      {onceEach(running).map((session) => (
        <Running key={sessionName(session)} session={session} account={login} where={several ? nameOf(login) : null} menu={menu} />
      ))}
    </ul>
  )
  return (
    <>
      {reads.map(({ login, query }) =>
        several ? (
          <AccountGroup key={login} name={nameOf(login)}>
            <ClientRead query={query} what={`strategies on ${nameOf(login)}`}>
              {(running) => (running.length ? list(login, running) : <p className="k-hint">Nothing trades on this account right now.</p>)}
            </ClientRead>
          </AccountGroup>
        ) : (
          <ClientRead key={login} query={query} what="strategies">
            {(running) => (running.length ? list(login, running) : <EmptyState title="Nothing trades for you right now">Add a strategy below, from the fund’s menu.</EmptyState>)}
          </ClientRead>
        ),
      )}
    </>
  )
}

/**
 * A client's Strategies (docs/fund-app-redesign-plan.md, section 7): what trades for them now, with Stop, on each of their
 * accounts; and Add a strategy from the menu the fund allows them, on the account they choose, with a budget the bot checks
 * against their limits before Start. With several accounts the page shows all of them, or the one in its address
 * (`?account=`, where a trading account's "Choose a strategy" leads).
 */
export default function ClientStrategies() {
  const { query, logins, several, nameOf } = useMyAccounts()
  const menu = useMenu()
  const published = usePublished()
  const tested = useMemo(() => newestBySetup(published.data?.parsed.ok ? published.data.parsed.value : []), [published.data])
  const [params, setParams] = useSearchParams()
  const narrowed = logins?.find((login) => login === params.get('account')) ?? null
  const shown = narrowed ? [narrowed] : (logins ?? [])
  const [chosen, setChosen] = useState<number | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const setups = menu.data?.parsed.ok ? menu.data.parsed.value : []

  return (
    <Section>
      <div className="k-stack k-narrow">
        <PageHeader title="Strategies" meta="What trades for you, and the strategies the fund offers you. Each was approved by the fund." />
        {several && logins ? (
          <AccountSwitch legend="Show" all logins={logins} nameOf={nameOf} value={narrowed} onChange={(login) => setParams(login ? { account: login } : {}, { replace: true })} />
        ) : null}
        {done ? <Banner tone="ok" title={done} /> : null}
        <Card title="Trading for you">
          {logins === null ? (
            query.error ? (
              <ClientRead query={query} what="accounts">
                {() => null}
              </ClientRead>
            ) : (
              <Skeleton lines={3} />
            )
          ) : logins.length ? (
            <RunningOn logins={shown} several={several} nameOf={nameOf} menu={setups} />
          ) : (
            <EmptyState title="No trading account is linked to you yet">The fund links your account at the broker for you, or you add it under Account. Then you can start a strategy here.</EmptyState>
          )}
        </Card>
        <Card title="Add a strategy">
          <ClientRead query={menu} what="menu">
            {(offered) =>
              offered.length ? (
                <ul className="k-strategies">
                  {offered.map((setup) => (
                    <Offer
                      key={setup.id}
                      setup={setup}
                      tested={tested.get(setup.id)}
                      chosen={chosen === setup.id}
                      onChoose={
                        logins?.length
                          ? () => {
                              setChosen(setup.id)
                              setDone(null)
                            }
                          : null
                      }
                    >
                      {/* Showing another account starts the form afresh, with that account in it. */}
                      <AddForm
                        key={narrowed ?? 'all'}
                        setup={setup}
                        logins={logins ?? []}
                        nameOf={nameOf}
                        narrowed={narrowed}
                        onDone={(text) => {
                          setChosen(null)
                          setDone(text)
                        }}
                      />
                    </Offer>
                  ))}
                </ul>
              ) : (
                <EmptyState title="The fund has not offered you a strategy yet">Ask the fund which strategies you may start.</EmptyState>
              )
            }
          </ClientRead>
        </Card>
      </div>
    </Section>
  )
}
