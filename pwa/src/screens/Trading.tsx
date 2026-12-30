import type { ChangeEvent } from 'react'
import { describedBy, Field, TextField } from '../components/Field.tsx'
import { AmountInput, ReadInput, showMistakes } from '../components/ReadInput.tsx'
import { SESSION_NAME, sessionName } from '../api/session.ts'
import { useAccounts } from '../hooks/accounts.ts'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAction, useBot } from '../api/bot.ts'
import { CommandFailure, isUnknownCommand } from '../api/client.ts'
import { cmd } from '../api/commands.ts'
import { marketLabel } from '../api/intervals.ts'
import { notices } from '../api/parse/blocks.ts'
import { parseIso, parseTimeSpan } from '../api/parse/format.ts'
import { parseSignal, type SignalReading } from '../api/parse/strategies.ts'
import type { TradingSessionState } from '../api/types.ts'
import { Answer, FailurePanel } from '../components/Answer.tsx'
import { Decision } from '../components/Decision.tsx'
import { ScreenHead } from '../components/ScreenHead.tsx'
import { ConfirmSheet } from '../components/Sheet.tsx'
import { StrategyForm } from '../components/StrategyForm.tsx'
import { describeParams, describeSizing, initialConfig, toInput, validateConfig, type StrategyConfig } from '../strategy/config.ts'
import { toast } from '../components/Toasts.tsx'
import { Button, Callout, EmptyState, Pill, Section, Skeleton } from '../components/ui.tsx'
import { fmtClock, fmtDuration, fmtElapsed, fmtHourMinute, fmtMoney, fmtNumber, fmtPrice, fmtRelative } from '../format.ts'
import { useNow } from '../hooks/env.ts'
import { useMarkets, useStrategies } from '../hooks/data.ts'
import { clockOffset, useSessionData } from '../hooks/session.ts'
import { type TickEntry, useLogs, useTicks } from '../state/logs.ts'
import { brokerLabel } from '../features/accounts/brokers.ts'
import { useBrokers } from '../features/accounts/useBrokers.ts'
import { AllSessions } from '../features/trading/AllSessions.tsx'
import { exposureHint, readBudget, readCheck, readLeverage, textWithoutWarnings, warningGroups, type StartCheck } from '../features/trading/check.ts'
import { leverageRead, leverageWords } from '../strategy/leverage.ts'
import { inputMarket, marketWords, onceEach, strategyOf } from '../strategy/pairs.ts'
import { signalMarket, signalWords } from '../strategy/signals.ts'
import { say, t } from '../language/index.ts'
import { kellyBasisWords, lastSignalWords, levelsOf, outcomeWords, plural, sizingWords } from '../words.ts'

function SessionCard({ session, offset, onStop }: { session: TradingSessionState; offset: number; onStop: () => void }) {
  const now = useNow(1000) + offset
  const next = parseIso(session.nextTickAt)
  const tick = session.lastTick
  const errorAt = parseIso(session.lastErrorAt)
  const tickAt = parseIso(tick?.time)
  const errorIsOld = errorAt != null && tickAt != null && errorAt < tickAt
  // The chart is of the candles it reads: the traded symbol's own may not be stored.
  const chart = signalMarket(session)
  return (
    <li className="box stack-sm">
      <div className="spread">
        <div>
          <p className="label mute">{sessionName(session) === session.strategy ? session.strategy : `${sessionName(session)} · ${session.strategy}`}</p>
          <p className="h2">{marketWords(marketLabel(session.market), session.pair?.symbol)}</p>
        </div>
        <div className="btn-row">
          <Link className="btn btn-ghost btn-compact" to={`/markets/${chart.symbol}/${encodeURIComponent(marketLabel(chart).split(' ')[1] ?? '')}`}>
            Chart
          </Link>
          <Button compact variant="danger" icon="stop" onClick={onStop}>
            Stop
          </Button>
        </div>
      </div>
      <div className="pills">
        {Object.entries(session.parameters).map(([name, value]) => (
          <Pill key={name}>
            {name}={fmtNumber(value)}
          </Pill>
        ))}
      </div>
      {session.rules?.length ? (
        <ol className="rule-list mono" aria-label={`Rules of ${marketLabel(session.market)}, tried in order`}>
          {session.rules.map((rule, index) => (
            <li key={index}>{rule}</li>
          ))}
        </ol>
      ) : null}
      <dl className="dl">
        {session.data ? (
          <>
            <dt>Signals</dt>
            <dd>{signalWords(session.data)}</dd>
          </>
        ) : null}
        <dt>Next tick</dt>
        <dd>{next ? `${fmtClock(next)} UTC (${fmtRelative(next, now)})` : '–'}</dd>
        <dt>Running</dt>
        <dd>
          {fmtDuration((now - (parseIso(session.startedAt) ?? now)) / 1000)} · {plural(session.ticks, 'tick')} · {plural(session.trades, 'trade')}
        </dd>
        <dt>Sizing</dt>
        <dd>
          {sizingWords(session.sizing)}
          {kellyBasisWords(session.sizing) ? <span className="mute"> · from {kellyBasisWords(session.sizing)}</span> : null}
        </dd>
        {leverageWords(session.leverage) ? (
          <>
            <dt>Leverage</dt>
            <dd>{leverageWords(session.leverage)}</dd>
          </>
        ) : null}
        <dt>Last signal</dt>
        <dd>{lastSignalWords(tick)}</dd>
        {tick?.insight ? (
          <>
            <dt>Why</dt>
            <dd>{tick.insight.reason}</dd>
          </>
        ) : null}
        {tick?.candle ? (
          <>
            <dt>Last candle</dt>
            <dd>
              close {fmtPrice(tick.candle.close)}
              {levelsOf(tick.insight?.values).map((level) => ` · ${level.name} ${fmtPrice(level.value)}`)}
            </dd>
          </>
        ) : null}
      </dl>
      {session.lastError ? (
        <Callout label={errorIsOld ? 'Last error (before the last tick)' : 'Last error'} tone={errorIsOld ? undefined : 'error'}>
          <p>{session.lastError}</p>
        </Callout>
      ) : null}
    </li>
  )
}

/** "the broker’s, 1:30 here", "at most 1:50, 1:30 here", "at most 1:5": what was asked, and what it comes to when that differs. */
function leverageLine(asked: string, effective: number | null) {
  const words = leverageWords(asked) ?? asked
  return effective != null && effective !== Number(asked) ? `${words}, 1:${fmtNumber(effective)} here` : words
}

function TickLine({ entry }: { entry: TickEntry }) {
  if (entry.kind === 'gap')
    return (
      <li>
        <span className="gap">
          {entry.market}: {entry.missed} tick{entry.missed === 1 ? '' : 's'} while this app was closed
        </span>
      </li>
    )
  const tick = entry.tick
  const parts = [
    tick.candle ? `close ${fmtPrice(tick.candle.close)}` : null,
    ...levelsOf(tick.insight?.values).map((level) => `${level.name} ${fmtPrice(level.value)}`),
    tick.outcome === 'Evaluated' || tick.outcome === 'Preview' ? `+${tick.candlesAdded} candle${tick.candlesAdded === 1 ? '' : 's'}` : null,
    tick.insight ? `${tick.outcome === 'Preview' ? 'preview: ' : 'signal '}${lastSignalWords(tick)}` : outcomeWords(tick.outcome),
    tick.trade ? (tick.trade.action === 'Opened' ? `opened ${tick.trade.order.side === 'Sell' ? 'short' : 'long'} ${fmtNumber(tick.trade.order.quantity)} @ ${fmtPrice(tick.trade.order.price)}` : `closed position ${tick.trade.order.orderId}`) : null,
    tick.error ? `tick failed: ${tick.error}` : null,
    fmtElapsed((parseTimeSpan(tick.elapsed) ?? 0) * 1000),
    `next ${fmtHourMinute(parseIso(tick.nextTickAt))}`,
  ].filter(Boolean)
  return (
    <li>
      <time dateTime={tick.time}>{fmtClock(parseIso(tick.time))}</time>
      <span>
        <strong>{marketLabel(tick.market)}</strong> │ {parts.join(' │ ')} {tick.trade ? <Pill tone="solid">Trade</Pill> : null}
      </span>
    </li>
  )
}

/** A start as the form has it. */
type Start = { config: StrategyConfig; name: string; budget: number | null; leverage: string | null }

function StartForm({ running }: { running: TradingSessionState[] }) {
  const strategies = useStrategies()
  const markets = useMarkets()
  const run = useAction()
  const [params] = useSearchParams()
  const [edited, setDraft] = useState<StrategyConfig | null>(null)
  const [touched, setTouched] = useState(false)
  const [preview, setPreview] = useState<SignalReading | null>(null)
  const [failure, setFailure] = useState<{ message: string; hint: string | null } | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  // What the bot was asked about: the confirmation shows it and the start sends it, whatever is typed while the bot checks.
  const [asked, setAsked] = useState<Start | null>(null)
  const definitions = strategies.data?.parsed.ok ? strategies.data.parsed.value : null
  const marketRows = markets.data?.parsed.ok ? markets.data.parsed.value : null

  const [symbol, interval] = (params.get('start') ?? '').split(' ')
  const draft = edited ?? (definitions && marketRows ? initialConfig(definitions, marketRows, { symbol, interval, strategy: params.get('strategy') }) : null)

  const definition = definitions?.find((d) => d.name === draft?.strategy)
  const errors = useMemo(() => (draft ? validateConfig(draft, definition) : {}), [draft, definition])
  const valid = Object.keys(errors).length === 0
  // Several sessions can trade one market, each under a name; the same name replaces its session. A bot from
  // before names runs one session per market, which starting again replaces; its sessions have no name to show.
  const [name, setName] = useState('')
  // A budget (bot 2.4.0): the session trades with this amount plus its results; checked with `trading check` before starting.
  const [budgetText, setBudgetText] = useState('')
  // A leverage (bot 2.12.0): empty takes the broker's; a number caps it. Checked with the budget before starting.
  const [leverageText, setLeverageText] = useState('')
  const [check, setCheck] = useState<StartCheck | null>(null)
  const [checking, setChecking] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const budget = readBudget(budgetText)
  const budgetError = touched ? budget.error : null
  const leverage = readLeverage(leverageText)
  const leverageError = touched ? leverage.error : null
  const named = running.every((s) => s.name != null)
  const typedName = name.trim()
  const nameError = typedName && !SESSION_NAME.test(typedName) ? "1 to 40 letters, digits, spaces, '.', '_' or '-'." : null
  const start = asked ?? (draft ? { config: draft, name: typedName, budget: budget.amount, leverage: leverage.arg } : null)
  const sameMarket = start ? running.filter((s) => marketLabel(signalMarket(s)) === start.config.market) : []
  // A pair's two sessions are named after it, so a start under its name replaces both.
  const replaced = named ? running.find((s) => start?.name && strategyOf(s).toLowerCase() === start.name.toLowerCase()) : sameMarket[0]
  const replacing = replaced != null
  // A LIVE account trades real money: the bot starts it only with --live, sent after this confirmation.
  const { current } = useAccounts()
  const { brokers } = useBrokers()
  const live = current?.live ?? false

  if (!definitions || !marketRows || !draft || !start)
    return strategies.error || markets.error ? <FailurePanel failure={(strategies.error ?? markets.error)!} /> : <Skeleton lines={4} />

  const doPreview = async () => {
    setTouched(true)
    if (!valid) return
    setPreviewing(true)
    setFailure(null)
    try {
      const reading = parseSignal(await run(cmd.signal(toInput(draft, definition, marketRows))))
      setPreview(reading.ok ? reading.value : null)
    } catch (error) {
      setFailure(error instanceof CommandFailure ? { message: error.message, hint: error.hint } : { message: String(error), hint: null })
    } finally {
      setPreviewing(false)
    }
  }

  // With a data source the market picked is where the signals come from; the bot says which symbol the orders would go to.
  const trades = check?.data && check.tradedSymbol ? `${check.tradedSymbol} ${marketLabel(check.data.market).split(' ')[1]}` : start.config.market
  const starting = definitions.find((d) => d.name === start.config.strategy)
  const input = toInput(start.config, starting, marketRows)
  const both = marketWords(trades, input.against)
  const sessionArg = named ? start.name || null : null

  // Asks the bot what the start would trade with; a refusal is shown here and nothing opens. A bot from before
  // `trading check` (an unknown command) starts as before, with no check.
  async function checkThenConfirm(asking: Start) {
    setAsked(asking)
    setChecking(true)
    setRefusal(null)
    setFailure(null)
    setCheck(null)
    try {
      const reading = readCheck(await run(cmd.tradingCheck(input, sessionArg, asking.budget, asking.leverage)))
      if (reading && !reading.wouldStart) {
        setAsked(null)
        return setRefusal(reading.refusal ?? reading.text)
      }
      setCheck(reading)
      setConfirming(true)
    } catch (error) {
      if (error instanceof CommandFailure && isUnknownCommand(error) && asking.budget == null && asking.leverage == null) setConfirming(true)
      else {
        setAsked(null)
        setFailure(error instanceof CommandFailure ? { message: error.message, hint: error.hint } : { message: String(error), hint: null })
      }
    } finally {
      setChecking(false)
    }
  }

  return (
    <form
      className="stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        showMistakes(event.currentTarget, () => setTouched(true))
        if (valid && !nameError && !budget.error && !leverage.error) void checkThenConfirm(start)
      }}
    >
      <StrategyForm definitions={definitions} markets={marketRows} config={draft} onChange={(next) => {
        setDraft(next)
        setPreview(null)
      }} errors={touched ? errors : {}} />
      {named ? (
        <TextField
          id="t-session-name"
          label="Session name (optional)"
          registration={{ name: 'session-name', value: name, onChange: (event: ChangeEvent<HTMLInputElement>) => setName(event.target.value) }}
          error={nameError ?? undefined}
          hint="Several sessions can trade one market, e.g. two variants of one strategy on EURPLN 1h; each closes only its own positions. The same name replaces that session; left empty, the bot names it after the strategy (sample, sample 2, …)."
        />
      ) : null}
      <Field
        id="t-budget"
        label="Budget (optional)"
        error={budgetError}
        hint="In the account’s currency, e.g. 4000. The session trades with this amount plus the results of the positions it closes, and holds no more positions at once than it carries. Left empty, it trades the whole balance."
      >
        <AmountInput
          id="t-budget"
          name="budget"
          className=""
          value={budgetText}
          onChange={(typed) => {
            setBudgetText(typed)
            setRefusal(null)
          }}
          currency={current?.currency}
          error={budgetError}
          describedBy={describedBy('t-budget', 'hint', budgetError)}
        />
      </Field>
      <Field
        id="t-leverage"
        label="Leverage (optional)"
        error={leverageError}
        hint="Left empty, each position takes the leverage the broker gives on this market. A number caps it: 10 for at most 1:10, 1 for none. A percent or fixed sizing is the margin, so each position is worth that many times more; Kelly is the position’s worth and stays as it is."
      >
        <ReadInput
          id="t-leverage"
          name="leverage"
          className=""
          placeholder="broker"
          value={leverageText}
          onChange={(typed) => {
            setLeverageText(typed)
            setRefusal(null)
          }}
          understood={leverageRead(leverageText)}
          error={leverageError}
          describedBy={describedBy('t-leverage', 'hint', leverageError)}
        />
      </Field>
      {refusal ? (
        <Callout label="It would not start" tone="error">
          <p>{refusal}</p>
        </Callout>
      ) : null}
      {replacing ? (
        <Callout label="Already trading" tone="warn">
          <p>
            {named ? `“${strategyOf(replaced)}” is running (${marketWords(marketLabel(replaced.market), replaced.pair?.symbol)}).` : `${start.config.market} is being traded.`} Starting replaces that session with these settings.
          </p>
        </Callout>
      ) : named && sameMarket.length ? (
        <Callout label="Beside the others">
          <p>
            {start.config.market} is already traded by {sameMarket.map((s) => `“${sessionName(s)}”`).join(', ')}. This starts another session beside {sameMarket.length === 1 ? 'it' : 'them'}.
          </p>
        </Callout>
      ) : null}
      <div className="btn-row">
        <Button variant="ghost" busy={previewing} onClick={() => void doPreview()}>
          Preview the decision
        </Button>
        <Button type="submit" icon="play" busy={checking}>
          Start trading
        </Button>
      </div>
      {failure ? <FailurePanel failure={failure} /> : null}
      {preview ? <Decision reading={preview} title={`Right now: ${preview.signalText}`} /> : null}
      <ConfirmSheet
        open={confirming}
        onClose={() => {
          setConfirming(false)
          setAsked(null)
        }}
        title={live ? `Trade ${both} with real money?` : replacing ? `Replace ${both}?` : `Start trading ${both}?`}
        intro={
          <>
            {live
              ? `${current?.login} is a LIVE account: this strategy places real orders with real money. The bot previews the newest candle and trades from the next close on.`
              : 'The bot previews the newest candle and trades from the next close on; it keeps trading until you stop it or it logs out.'}
            {/* Above the review, so it is read before Start: what the bot warns of, it starts all the same. */}
            {(check ? warningGroups(check) : []).map(({ title, kind, warnings }) => (
              <div key={title} style={{ marginTop: 16 }}>
                <Callout label={title} tone="warn">
                  {warnings.map((warning) => (
                    <p key={warning}>{say(warning)}</p>
                  ))}
                  {kind === 'exposure' ? <p className="hint">{exposureHint(input.sizing)}</p> : null}
                </Callout>
              </div>
            ))}
          </>
        }
        danger={live}
        review={[
          ...(named ? [['Session', start.name || 'named by the bot'] as [string, string]] : []),
          ...(current ? [['Account', `${current.login}, ${brokerLabel(current.broker, brokers)} ${current.live ? 'LIVE' : 'DEMO'}`] as [string, string]] : []),
          ['Strategy', `${starting?.name} – ${starting?.title}`],
          ['Market', both],
          ...(input.against ? [['Sessions', 'Two, one a symbol: one buys while the other sells. The sizing is for both together.'] as [string, string]] : []),
          ...(input.weekends == null ? [] : [[t`Weekends`, input.weekends ? t`Also at weekends` : t`Not at weekends`] as [string, string]]),
          ...(check?.data ? [['Signals', signalWords(check.data)] as [string, string]] : []),
          ['Parameters', describeParams(input)],
          ['Position sizing', describeSizing(input.sizing, starting?.sizing ?? null)],
          ...(start.budget != null ? [['Budget', fmtMoney(start.budget, current?.currency ?? '')] as [string, string]] : []),
          ...(check?.leverage != null || start.leverage != null ? [['Leverage', leverageLine(start.leverage ?? check?.leverage ?? 'broker', check?.effectiveLeverage ?? null)] as [string, string]] : []),
          ...(check?.text ? [['Before starting', textWithoutWarnings(check)] as [string, string]] : []),
          ...(input.rules?.length ? [['Rules, in order', <ol key="rules" className="rule-list mono">{input.rules.map((rule, index) => <li key={index}>{rule}</li>)}</ol>] as [string, ReactNode]] : []),
          ...(replacing ? [['Replaces', named ? `“${strategyOf(replaced)}”` : 'the session trading this market now'] as [string, string]] : []),
        ]}
        confirmLabel={live ? 'Start with real money' : replacing ? 'Replace and start' : 'Start trading'}
        onConfirm={async () => {
          const answer = await run(cmd.tradingStart(input, live, sessionArg, start.budget, start.leverage), { invalidate: ['markets'] })
          const { done } = notices(answer)
          toast.success('Trading', done[0] ?? `${inputMarket(input)} with ${start.config.strategy}`)
          const reading = parseSignal(answer)
          if (reading.ok) setPreview(reading.value)
        }}
      />
    </form>
  )
}

export default function Trading() {
  const session = useSessionData()
  const run = useAction()
  const { connection } = useBot()
  const feed = useTicks(connection?.id)
  const clear = useLogs((state) => state.clear)
  const [stopping, setStopping] = useState<TradingSessionState | 'all' | null>(null)
  const snapshot = session.data?.parsed.ok ? session.data.parsed.value : null
  const running = snapshot?.strategies ?? []
  // A pair's two sessions are one strategy.
  const strategies = onceEach(running).length
  const offset = clockOffset(session.data)

  return (
    <>
      <ScreenHead
        kicker="Trading"
        title={snapshot ? (strategies ? `${strategies} ${strategies === 1 ? 'strategy' : 'strategies'} trading.` : 'Nothing is trading.') : 'Trading'}
        lead="Strategies trade one market each, or two against each other, on every closed candle. Stopping always lets the tick in progress finish."
        actions={
          running.length > 1 ? (
            <Button variant="danger" icon="stop" onClick={() => setStopping('all')}>
              Stop all
            </Button>
          ) : null
        }
      />
      <AllSessions />
      <Section variant="alt" label="Running strategies">
        <Answer query={session} lines={3}>
          {(value) =>
            value.strategies.length ? (
              <ul className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,420px),1fr))' }}>
                {value.strategies.map((s) => (
                  <SessionCard key={`${sessionName(s)} ${marketLabel(s.market)}`} session={s} offset={offset} onStop={() => setStopping(s)} />
                ))}
              </ul>
            ) : (
              <EmptyState title="Nothing is trading.">Start a strategy below; the bot previews the newest candle first and never repeats a trade.</EmptyState>
            )
          }
        </Answer>
      </Section>
      <Section label="Start a strategy">
        <h2 className="h2" style={{ marginBottom: 20 }} id="start">
          Start a strategy
        </h2>
        <StartForm running={running} />
      </Section>
      <Section variant="alt" label="Ticks">
        <div className="section-title">
          <h2 className="h2">Ticks seen by this device</h2>
          {feed.length && connection ? (
            <button type="button" className="link small" onClick={() => clear(connection.id, 'ticks')}>
              Clear
            </button>
          ) : null}
        </div>
        <p className="hint" style={{ marginBottom: 16 }}>
          The bot keeps only each strategy’s last tick; this list grows while the app is open and keeps the last 500.
        </p>
        {feed.length ? (
          <ol className="feed" aria-label="Ticks, newest first">
            {[...feed].reverse().map((entry, index) => (
              <TickLine key={entry.kind === 'tick' ? `${marketLabel(entry.tick.market)}-${entry.tick.time}` : `gap-${index}`} entry={entry} />
            ))}
          </ol>
        ) : (
          <EmptyState title="No ticks yet.">They appear here as strategies tick (on each candle close).</EmptyState>
        )}
      </Section>
      <ConfirmSheet
        open={stopping !== null}
        onClose={() => setStopping(null)}
        title={stopping === 'all' ? `Stop ${strategies === 1 ? 'the strategy' : `all ${strategies} strategies`}?` : `Stop ${stopping ? (stopping.name ? `“${strategyOf(stopping)}”` : marketLabel(stopping.market)) : ''}?`}
        intro={`Each stops after its tick in progress. Open positions stay open at the broker.${stopping !== 'all' && stopping?.pair ? ' It trades two symbols against each other, so both of its sessions stop.' : ''}`}
        review={
          stopping && stopping !== 'all'
            ? [['Session', strategyOf(stopping)], ['Strategy', stopping.strategy], ['Market', marketWords(marketLabel(stopping.market), stopping.pair?.symbol)], ['Trades so far', plural(stopping.trades, 'trade')]]
            : running.map((s) => ['Session', `${sessionName(s)}: ${marketLabel(s.market)} (${s.strategy})`] as [string, string])
        }
        confirmLabel="Stop"
        danger
        onConfirm={async () => {
          if (!stopping) return
          const [symbol, interval] = stopping === 'all' ? [] : marketLabel(stopping.market).split(' ')
          // One named session by its name: the others on its market keep trading.
          const answer = await run(stopping !== 'all' && stopping.name ? cmd.tradingStopSession(strategyOf(stopping)) : cmd.tradingStop(symbol, interval), { invalidate: ['markets'] })
          toast.info('Stopped', notices(answer).done.join(' ') || 'Trading stopped.')
        }}
      />
    </>
  )
}
