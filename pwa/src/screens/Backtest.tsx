import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useBot, useRead } from '../api/bot.ts'
import { CommandFailure } from '../api/client.ts'
import {
  conditionsOf,
  curveByTime,
  endedAbove,
  isDeviceRun,
  keep,
  keepScenarios,
  METHOD_NAMES,
  weekendWords,
  type DeviceRun,
  type KeptScenarios,
  type SavedRun,
} from '../backtest/runs.ts'
import { clearRuns, loadDetails, loadRuns, saveRun } from '../backtest/saved.ts'
import {
  againstRequest,
  conditionErrors,
  conditionsRequest,
  costsKey,
  costsPart,
  isPlain,
  NO_CONDITIONS,
  ofOneMarket,
  quoteOf,
  routeWords,
  storedMarkets,
  type ConditionsForm,
  type PlannedHop,
} from '../backtest/conditions.ts'
import {
  planRoute,
  prepareConversion,
  prepareKelly,
  prepareMarkets,
  prepareWords,
  type PreparePhase,
} from '../backtest/prepare.ts'
import { rememberSecond, useMarketCosts, useSecondCosts } from '../backtest/useMarketCosts.ts'
import { BacktestTabs } from '../components/backtest/BacktestTabs.tsx'
import { ConditionsFields } from '../components/backtest/ConditionsFields.tsx'
import { FailurePanel } from '../components/Answer.tsx'
import { MonteCarloSection, ReportFigures } from '../components/backtest/Report.tsx'
import { MarketBetaChart } from '../components/backtest/MarketBetaChart.tsx'
import { RollingCharts, UnderwaterChart } from '../components/backtest/MeasureCharts.tsx'
import { TradeReturnsChart } from '../components/backtest/TradeReturnsChart.tsx'
import { Chart, type ChartLine } from '../components/Chart.tsx'
import { DataTable } from '../components/DataTable.tsx'
import { describedBy, Field, Segmented } from '../components/Field.tsx'
import { AmountInput, showMistakes } from '../components/ReadInput.tsx'
import { ScreenHead } from '../components/ScreenHead.tsx'
import { StrategyForm } from '../components/StrategyForm.tsx'
import { Button, ButtonLink, Callout, EmptyState, Section, Skeleton } from '../components/ui.tsx'
import { useEngine, useEngineVersion } from '../engine/context.ts'
import { EngineCancelled } from '../engine/engine.ts'
import type { PathMethod } from '../engine/types.ts'
import { fmtCount, fmtMoney, fmtPercent, fmtSignedMoney, fmtSignedPercent, fmtTime, tone } from '../format.ts'
import { fmtRatio, readAmount } from '../language/numbers.ts'
import { useMarkets, useStatus, useStrategies } from '../hooks/data.ts'
import { keepsEverything } from '../storage/local-store.ts'
import { db } from '../state/db.ts'
import { offerLink } from '../features/menu/menu.ts'
import { PublishCard } from '../features/published/PublishCard.tsx'
import {
  applySetup,
  configFromInput,
  initialConfig,
  toInput,
  validateConfig,
  type StrategyConfig,
} from '../strategy/config.ts'
import { marketWords } from '../strategy/pairs.ts'
import { amountError, TYPE_AN_AMOUNT } from '../words.ts'

const dateOrNull = (text: string) => (text ? Date.parse(`${text}T00:00:00Z`) : null)
/** A UTC time as the engine reads it, without "Z". */
const utc = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString().slice(0, 19))

type Phase =
  | PreparePhase
  | { step: 'engine' }
  | { step: 'scenarios'; done: number; total: number; method: PathMethod }
  | { step: 'summary' }

const SCENARIOS = ['0', '100', '200', '500', '1000'] as const
const METHODS: { value: PathMethod; label: string }[] = [
  { value: 'Bootstrap', label: 'Bootstrap (real moves)' },
  { value: 'BrownianMotion', label: 'Brownian motion (random walk)' },
]

function phaseWords(phase: Phase): string {
  if (phase.step === 'candles' || phase.step === 'kelly') return prepareWords(phase)
  if (phase.step === 'engine') return 'Backtesting on this device…'
  if (phase.step === 'scenarios')
    return `Backtesting alternative price histories by ${METHOD_NAMES[phase.method]}: ${fmtCount(phase.done)} of ${fmtCount(phase.total)} done…`
  return 'Summing up the alternative histories…'
}

/** The setup a link carries (`set=length=20`, `rule=open long on …`), over the strategy's defaults. */
function withLinkedSetup(config: StrategyConfig, params: URLSearchParams): StrategyConfig {
  const set = params.getAll('set').flatMap((pair): [string, string][] => {
    const [name = '', value] = pair.split('=')
    return name in config.params && value != null ? [[name, value]] : []
  })
  const rules = params.getAll('rule')
  const weekends = params.get('weekends')
  const against = params.get('against')
  return {
    ...config,
    ...(against && config.against != null ? { against } : {}),
    params: { ...config.params, ...Object.fromEntries(set) },
    rules: rules.length ? rules : config.rules,
    ...(weekends ? { weekends: weekends !== 'off' } : {}),
  }
}

/** A seed for one Monte Carlo: every worker makes its scenarios from it. */
const newSeed = () => Math.floor(Math.random() * 2 ** 31)

/** "sample on XAUUSD 1h". */
const titleOf = (run: SavedRun) =>
  isDeviceRun(run)
    ? `${run.result.strategy} on ${marketOf(run)}`
    : `${run.report.strategy} on ${run.report.market}`
const marketOf = (run: SavedRun) =>
  isDeviceRun(run)
    ? marketWords(`${run.result.market.symbol} ${run.result.market.interval}`, run.result.against?.symbol)
    : run.report.market

export default function Backtest() {
  const { connection } = useBot()
  const strategies = useStrategies()
  const markets = useMarkets()
  const status = useStatus({ enabled: connection?.person?.role !== 'client' })
  const read = useRead()
  const engine = useEngine()
  const engineVersion = useEngineVersion()
  // The owner offers a backtested setup to clients (the API key acts as the owner).
  const owner = (connection?.person?.role ?? 'owner') === 'owner'
  const [params] = useSearchParams()
  const [edited, setDraft] = useState<StrategyConfig | null>(null)
  const [balance, setBalance] = useState('1000')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [scenarios, setScenarios] = useState<(typeof SCENARIOS)[number]>('200')
  const [method, setMethod] = useState<PathMethod>('Bootstrap')
  const [conditions, setConditions] = useState<ConditionsForm>(NO_CONDITIONS)
  // How the chosen currency is reached, for the symbol and currency it was worked out for.
  const [route, setRoute] = useState<{ key: string; hops: PlannedHop[] | null; text: string } | null>(null)
  const [touched, setTouched] = useState(false)
  const [phase, setPhase] = useState<Phase | null>(null)
  const [failure, setFailure] = useState<CommandFailure | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [current, setCurrent] = useState<SavedRun | null>(null)
  const [saved, setSaved] = useState<SavedRun[]>([])
  const [compare, setCompare] = useState<string[]>([])
  // Staff and the owner publish a run's figures for everyone (features/published).
  const [publishing, setPublishing] = useState<DeviceRun | null>(null)
  const [published, setPublished] = useState<string | null>(null)
  const stop = useRef<AbortController | null>(null)
  const ids = { balance: useId(), from: useId(), to: useId() }

  // Staff and the owner (and the API key) size by Kelly, which may run a backtest on the server, and publish runs; a
  // client the fund trusts backtests here without either (Fund/CommandPolicy.cs).
  const staff = connection?.person?.role !== 'client'
  const definitions = useMemo(() => {
    const all = strategies.data?.parsed.ok ? strategies.data.parsed.value : null
    if (!all || staff) return all
    return all.map((d) =>
      d.sizing
        ? { ...d, sizing: { ...d.sizing, methods: d.sizing.methods.filter((method) => method.name !== 'kelly') } }
        : d,
    )
  }, [strategies.data, staff])
  const rows = markets.data?.parsed.ok ? markets.data.parsed.value : null
  const [symbol, interval] = (params.get('market') ?? '').split(' ')
  // A link may carry a setup, as a sweep's "Open as backtest" does: `set=name=value` and `rule=…`, each as often as needed.
  const linked = definitions && rows ? initialConfig(definitions, rows, { symbol, interval, strategy: params.get('strategy') }) : null
  const draft = edited ?? (linked ? withLinkedSetup(linked, params) : null)
  const botVersion = status.data?.parsed.ok ? status.data.parsed.value.version : null
  const marketSymbol = draft?.market.split(' ')[0] ?? ''
  const stored = useMemo(() => (rows ? storedMarkets(rows) : []), [rows])
  // A market's costs come back when it is chosen again; a run remembers the ones it used.
  const remember = useMarketCosts(connection?.id, marketSymbol || undefined, (costs) =>
    setConditions((form) => ({ ...form, ...costs })),
  )
  const definition = definitions?.find((d) => d.name === draft?.strategy)
  // A pair is measured in the balance's own money, whatever its two markets are priced in, and has no alternative histories.
  const pair = Boolean(definition?.against)
  const second = pair ? draft?.against || undefined : undefined
  const rememberAgainst = useSecondCosts(connection?.id, second, (costs) =>
    setConditions((form) => ({ ...form, ...costs })),
  )
  const routeKey = !pair && conditions.currency && marketSymbol ? `${marketSymbol}:${conditions.currency}` : ''
  useEffect(() => {
    if (!routeKey || !stored.length) return
    let current = true
    const [symbol, currency] = routeKey.split(':') as [string, string]
    void planRoute(engine(), symbol, currency, stored)
      .then((planned) => {
        if (!current) return
        setRoute(
          'hops' in planned
            ? {
                key: routeKey,
                hops: planned.hops,
                text: planned.hops.length
                  ? `Converted at each moment: ${routeWords(planned.hops)}.`
                  : `${symbol} is already priced in ${currency}.`,
              }
            : { key: routeKey, hops: null, text: planned.error },
        )
      })
      .catch((error: unknown) => current && setRoute({ key: routeKey, hops: null, text: (error as Error).message }))
    return () => {
      current = false
    }
  }, [routeKey, stored, engine])
  const routeShown = route && route.key === routeKey ? { text: route.text, ok: route.hops != null } : null
  useEffect(() => {
    if (connection) void loadRuns(connection.id).then(setSaved)
  }, [connection])

  const errors = useMemo(() => {
    const found = draft ? validateConfig(draft, definition) : {}
    const unusable = amountError(balance, 'The starting balance must be above 0.', TYPE_AN_AMOUNT)
    if (unusable) found.balance = unusable
    if (from && to && from >= to) found.to = 'The end must be after the start.'
    return found
  }, [draft, definition, balance, from, to])
  // Apart from the strategy's errors: a strategy may have a parameter named like a cost (the sample's "spread").
  const costErrors = useMemo(() => conditionErrors(conditions), [conditions])

  /** Shows a saved run, with its Monte Carlo's paths when this device kept them. */
  const show = async (run: SavedRun) => {
    setCurrent(run)
    if (!connection || !isDeviceRun(run) || !run.monteCarlo || run.monteCarlo.details) return
    const details = await loadDetails(connection.id, run.id)
    if (details) setCurrent({ ...run, monteCarlo: { ...run.monteCarlo, details } })
  }

  /** Asks the bot for its Kelly when the sizing needs it, brings this device's candles up to date, then backtests here. */
  const start = async () => {
    if (!draft || !connection || Object.keys(errors).length || Object.keys(costErrors).length) return
    if (!pair && conditions.currency && routeShown && !routeShown.ok) return
    const input = toInput(draft, definition, rows ?? [])
    const asked = pair ? 0 : Number(scenarios)
    const used = pair ? { ...conditions, currency: '' } : ofOneMarket(conditions)
    const money = readAmount(balance).value!
    const controller = new AbortController()
    stop.current = controller
    setFailure(null)
    setProblem(null)
    try {
      const preparing = { signal: controller.signal, onPhase: setPhase }
      // Kelly first: working it out, the bot may fetch weekends its history lacked, which the copy below then takes.
      const { kelly, weekendsNote: kellyNote } = await prepareKelly(input, read, preparing)
      const { candles, against } = await prepareMarkets(connection.id, input, read, preparing)
      void remember(conditions)
      void rememberAgainst(conditions)
      const { conversion, columns } = await prepareConversion(
        engine(),
        connection.id,
        read,
        input.symbol,
        used.currency,
        stored,
        preparing,
      )
      setPhase({ step: 'engine' })
      const request = {
        strategy: input.strategy,
        symbol: input.symbol,
        interval: input.interval,
        parameters: input.params,
        rules: input.rules,
        ...(input.weekends == null ? {} : { weekends: input.weekends }),
        sizing: input.sizing,
        kelly,
        balance: money,
        from: utc(dateOrNull(from)),
        to: utc(dateOrNull(to)),
        ...conditionsRequest(used, money),
        ...againstRequest(used, against),
        ...(conversion ? { conversion } : {}),
      }
      const answer = await engine().backtest(request, candles, controller.signal, columns)
      if (!answer.ok) return setProblem(answer.error.message)
      let monteCarlo: KeptScenarios | null = null
      if (asked) {
        setPhase({ step: 'scenarios', done: 0, total: asked, method })
        const simulated = await engine().simulate(
          { ...request, scenarios: { method, seed: newSeed() } },
          candles,
          asked,
          {
            signal: controller.signal,
            onProgress: (done, total) => setPhase({ step: 'scenarios', done, total, method }),
            conversion: columns,
          },
        )
        if (!simulated.ok) return setProblem(simulated.error.message)
        setPhase({ step: 'summary' })
        const summed = await engine().summarize(
          { initialBalance: money, real: answer.realScenario, results: simulated.results },
          controller.signal,
        )
        if (!summed.ok) return setProblem(summed.error.message)
        monteCarlo = keepScenarios(answer, simulated, summed.summary)
      }
      const run: DeviceRun = {
        kind: 'device',
        id: `${Date.now()}`,
        at: Date.now(),
        input,
        balance: money,
        from: dateOrNull(from),
        to: dateOrNull(to),
        scenarios: asked,
        method,
        result: keep(answer),
        monteCarlo,
        ...(isPlain(used) ? {} : { conditions: used }),
        ...(kellyNote ? { kellyNote } : {}),
      }
      setCurrent(run)
      setSaved(await saveRun(connection.id, run, { keepEverything: keepsEverything() }))
    } catch (error) {
      if (error instanceof EngineCancelled || (error instanceof CommandFailure && error.kind === 'cancelled')) return
      if (error instanceof CommandFailure && error.kind === 'usage')
        setProblem(
          `This bot cannot hand out its candles or its Kelly sizing yet (${error.message}) Backtests on this device need bot 2.1.0 or later: update the bot.`,
        )
      else if (error instanceof CommandFailure) setFailure(error)
      else setProblem((error as Error).message)
    } finally {
      setPhase(null)
      stop.current = null
    }
  }

  const compared = saved.filter((run) => compare.includes(run.id))
  const device = current && isDeviceRun(current) ? current : null
  const curve = device
    ? curveByTime(device.result.curve)
    : current && !isDeviceRun(current)
      ? (current.curve?.map((p) => ({ time: p.time, value: p.balance })) ?? null)
      : null
  const equityDays = device?.result.equityDays
  // The marked equity, solid, and the balance after each close, dashed: both in money, on one axis.
  const balanceLines = useMemo<ChartLine[]>(
    () =>
      equityDays?.length
        ? [
            { name: 'Equity', points: equityDays.map(([time, value]) => ({ time, value })), width: 3 },
            { name: 'Balance', points: curve ?? [], dashed: true },
          ]
        : [{ name: 'Balance', points: curve ?? [], width: 3 }],
    [equityDays, curve],
  )

  return (
    <>
      <ScreenHead
        kicker="Backtest"
        title="Replay a strategy."
        lead="This device replays the strategy over its own copy of the bot’s candles, with the bot’s own code, then backtests it again on alternative price histories of the same dates. The bot only hands out the candles, and its Kelly sizing when you size by Kelly."
      />
      <Section variant="alt" label="Backtest settings">
        <div className="stack">
          <BacktestTabs />
          {!definitions || !rows || !draft ? (
            strategies.error || markets.error ? (
              <FailurePanel failure={(strategies.error ?? markets.error)!} />
            ) : (
              <Skeleton lines={5} />
            )
          ) : (
            <form
              className="stack"
              noValidate
              onSubmit={(event) => {
                event.preventDefault()
                showMistakes(event.currentTarget, () => setTouched(true))
                void start()
              }}
            >
              <StrategyForm
                definitions={definitions}
                markets={rows}
                config={draft}
                onChange={setDraft}
                errors={touched ? errors : {}}
              />
              <div className="form-grid">
                <Field
                  id={ids.balance}
                  label={conditions.budgeted ? 'Budget' : 'Starting balance'}
                  error={touched ? errors.balance : undefined}
                  hint={
                    pair
                      ? 'Simulated; both symbols together are measured in it, whatever they are priced in.'
                      : `Simulated; in ${conditions.currency || (quoteOf(marketSymbol) ?? 'the symbol’s quote currency')}.`
                  }
                >
                  <AmountInput
                    id={ids.balance}
                    value={balance}
                    onChange={setBalance}
                    currency={pair ? undefined : conditions.currency || (quoteOf(marketSymbol) ?? undefined)}
                    error={touched ? errors.balance : undefined}
                    describedBy={describedBy(ids.balance, 'hint', touched ? errors.balance : null)}
                  />
                </Field>
                <Field id={ids.from} label="From (UTC, optional)" hint="The first stored candle when empty.">
                  <input
                    id={ids.from}
                    type="date"
                    value={from}
                    onChange={(event) => setFrom(event.target.value)}
                    aria-describedby={describedBy(ids.from, 'hint')}
                  />
                </Field>
                <Field
                  id={ids.to}
                  label="To (UTC, optional)"
                  error={touched ? errors.to : undefined}
                  hint="The newest candle when empty."
                >
                  <input
                    id={ids.to}
                    type="date"
                    value={to}
                    onChange={(event) => setTo(event.target.value)}
                    aria-describedby={describedBy(ids.to, 'hint', touched ? errors.to : null)}
                  />
                </Field>
              </div>
              <ConditionsFields
                form={conditions}
                onChange={setConditions}
                errors={touched ? costErrors : {}}
                symbol={marketSymbol}
                against={second}
                route={routeShown}
                withCurrency={!pair}
              />
              {pair ? (
                <p className="hint">
                  No Monte Carlo here: alternative price histories would take two markets apart that belong together, and a
                  pair would lose on them whatever it is worth. Judge it by its real history, in parts it was not tuned on.
                </p>
              ) : null}
              {pair ? null : <Segmented
                name="monte-carlo"
                legend="Monte Carlo"
                value={scenarios}
                onChange={setScenarios}
                options={SCENARIOS.map((value) => ({
                  value,
                  label: value === '0' ? 'Off' : `${fmtCount(Number(value))} scenarios`,
                }))}
                hint="How many alternative price histories of the same dates to backtest the strategy on, each made up at random. 200 take seconds on a computer, longer on a phone."
              />}
              {!pair && scenarios !== '0' ? (
                <Segmented
                  name="price-paths"
                  legend="Alternative histories by"
                  value={method}
                  onChange={setMethod}
                  options={METHODS}
                  hint="The bootstrap glues real candle moves in random blocks, so real tails and calm or wild spells stay. Brownian motion is a calm random walk with the real drift and volatility: a baseline."
                />
              ) : null}
              {engineVersion && botVersion && engineVersion !== botVersion ? (
                <Callout label="Versions" tone="warn">
                  <p>
                    This app backtests with engine {engineVersion}; the bot trades with {botVersion}. Results may differ
                    from what the bot would trade until both are the same version.
                  </p>
                </Callout>
              ) : null}
              <div className="btn-row">
                <Button type="submit" busy={phase != null} icon="backtest">
                  Run the backtest
                </Button>
                {phase ? (
                  <Button variant="ghost" onClick={() => stop.current?.abort()}>
                    Cancel
                  </Button>
                ) : null}
              </div>
              {phase ? (
                <p className="hint" role="status">
                  {phaseWords(phase)}
                </p>
              ) : null}
              {failure ? <FailurePanel failure={failure} /> : null}
              {problem ? (
                <Callout label="Not backtested" tone="error">
                  <p>{problem}</p>
                </Callout>
              ) : null}
            </form>
          )}
        </div>
      </Section>
      {current ? (
        <Section label="Report">
          <div className="section-title">
            <h2 className="h2">{titleOf(current)}</h2>
          </div>
          <div className="stack">
            <ReportFigures run={current} />
            <div className="stack-sm">
              <h3 className="h3">Balance over time</h3>
              {equityDays?.length ? (
                <>
                  <Chart
                    lines={balanceLines}
                    label={`Equity marked at each day’s close from ${fmtMoney(device?.result.initialBalance)} to ${fmtMoney(device?.result.finalEquity)}, and the balance after each closed trade, ending at ${fmtMoney(device?.result.finalBalance)}`}
                    height={300}
                  />
                  <p className="hint">
                    Solid: the equity at each day’s close, open positions valued there. Dashed: the balance after each
                    closed trade.
                  </p>
                </>
              ) : curve?.length ? (
                <Chart
                  lines={balanceLines}
                  label={`Balance from ${fmtMoney(device?.result.initialBalance ?? curve[0]?.value)} to ${fmtMoney(curve.at(-1)?.value)}, after each closed trade`}
                  height={300}
                />
              ) : (
                <p className="p">
                  {device
                    ? 'No trade closed, so the balance never changed.'
                    : 'This run was saved before backtests ran on this device: run it again to see its balance after every trade.'}
                </p>
              )}
            </div>
            <div className="stack-sm">
              <h3 className="h3">Trade returns</h3>
              {device?.result.tradeReturns.length ? (
                <>
                  <p className="hint">
                    How far the price moved in each position’s favour, whatever the position’s size.
                  </p>
                  <TradeReturnsChart
                    returns={device.result.tradeReturns}
                    averageWin={device.result.kelly.wins ? device.result.kelly.averageWin : null}
                    averageLoss={device.result.kelly.losses ? device.result.kelly.averageLoss : null}
                  />
                </>
              ) : (
                <p className="p">{device ? 'No trade closed.' : 'Run it again to see each trade’s return.'}</p>
              )}
            </div>
            <div className="stack-sm">
              <h3 className="h3">Against the market</h3>
              {device?.result.marketBeta && device.result.dayDots?.length ? (
                <>
                  <p className="hint">
                    Each dot is a day: the market’s move across, the strategy’s up, its open positions valued at the
                    day’s close. The slope of the line is beta, how much of the market’s move the strategy carried.
                    Where it crosses the middle line is alpha, what it made on a day the market stood still.
                    {device.result.against ? ` The market is ${device.result.market.symbol}, the first of the two.` : ''}
                  </p>
                  <MarketBetaChart dots={device.result.dayDots} beta={device.result.marketBeta} />
                </>
              ) : (
                <p className="p">
                  {device?.result.marketBetaMissing
                    ? `No beta or alpha: ${device.result.marketBetaMissing}.`
                    : device?.result.dayDots
                      ? 'No beta or alpha for this run.'
                      : 'Run it again to see how it moved with the market.'}
                </p>
              )}
            </div>
            {device?.result.underwater?.length ? (
              <div className="stack-sm">
                <h3 className="h3">Under water</h3>
                <p className="hint">
                  How far below its highest point the equity stood at each day’s close, open losses included. The longer
                  and deeper the dips, the harder the strategy is to hold.
                </p>
                <UnderwaterChart days={device.result.underwater} />
              </div>
            ) : null}
            {device?.result.analysis?.checks.rolling.length ? (
              <div className="stack-sm">
                <h3 className="h3">Beta and Sharpe over time</h3>
                <p className="hint">
                  Each point measures the 90 days up to it. Lines that wander say one beta, or one Sharpe ratio, does
                  not describe the whole period.
                </p>
                <RollingCharts points={device.result.analysis.checks.rolling} market={device.result.market.symbol} />
              </div>
            ) : null}
            <Callout label="What a backtest leaves out">
              <p>
                {device?.result.analysis?.costs
                  ? 'The costs entered, and no margin calls or stop-outs.'
                  : device?.result.analysis?.conditions != null
                    ? 'No costs unless entered under Costs and conditions; no margin calls or stop-outs.'
                    : 'No fees, spread or margin.'}{' '}
                {device?.result.analysis
                  ? 'Positions still open at the end are in the final equity and the marked drawdown, not in the balance.'
                  : 'Positions still open at the end are not in the balance.'}{' '}
                The bot trades with the same decision code, so a backtest and the live strategy cannot drift apart.
              </p>
              <p>
                A strategy that is long in rises and short in falls shows a V of dots, a beta near 0 and a large alpha:
                that is timing the market, which one straight line cannot tell apart.
              </p>
            </Callout>
          </div>
        </Section>
      ) : null}
      {device?.monteCarlo || device?.result.monteCarlo ? (
        <Section variant="alt" label="Monte Carlo">
          <div className="section-title">
            <h2 className="h2">Monte Carlo</h2>
          </div>
          {device.monteCarlo ? (
            <MonteCarloSection mc={device.monteCarlo} />
          ) : (
            <p className="p">
              This run was saved with the Monte Carlo used before, which resampled its trades:{' '}
              {fmtPercent(device.result.monteCarlo!.endedAboveStartPercent, 1)} of{' '}
              {fmtCount(device.result.monteCarlo!.paths)} paths ended above the start. Run it again to backtest it on
              alternative price histories.
            </p>
          )}
        </Section>
      ) : null}
      <Section variant={device?.monteCarlo || device?.result.monteCarlo ? 'default' : 'alt'} label="Saved runs">
        <div className="section-title">
          <h2 className="h2">Saved runs</h2>
          {saved.length ? (
            <button
              type="button"
              className="link small"
              onClick={() => {
                if (connection) void clearRuns(connection.id).then(() => setSaved([]))
              }}
            >
              Clear
            </button>
          ) : null}
        </div>
        {published ? <Callout label="Published">{published}</Callout> : null}
        {publishing ? (
          <PublishCard
            key={publishing.id}
            run={publishing}
            definitions={definitions}
            onClose={() => setPublishing(null)}
            onDone={setPublished}
          />
        ) : null}
        {saved.length ? (
          <div className="stack">
            <DataTable
              caption="Saved backtests"
              rows={[...saved].reverse()}
              rowKey={(run) => run.id}
              columns={[
                { key: 'market', header: 'Market', card: 'title', render: marketOf },
                {
                  key: 'pl',
                  header: 'Profit / loss',
                  card: 'sub',
                  align: 'right',
                  render: (run) => {
                    const [profit, percent] = isDeviceRun(run)
                      ? [run.result.profitLoss, run.result.returnPercent]
                      : [run.report.profitLoss, run.report.returnPercent]
                    return <span className={tone(profit) ?? undefined}>{fmtSignedPercent(percent)}</span>
                  },
                },
                {
                  key: 'setup',
                  header: 'Setup',
                  wrap: true,
                  render: (run) =>
                    isDeviceRun(run)
                      ? [run.result.setup, weekendWords(run.input)].filter(Boolean).join(', ')
                      : `${run.report.parameters ?? ''}${run.report.rules.length ? `, rules: ${run.report.rules.join('; ')}` : ''}`,
                },
                {
                  key: 'trades',
                  header: 'Trades',
                  align: 'right',
                  render: (run) => fmtCount(isDeviceRun(run) ? run.result.closedTrades : run.report.trades),
                },
                {
                  key: 'dd',
                  header: 'Max drawdown',
                  align: 'right',
                  render: (run) =>
                    fmtPercent(isDeviceRun(run) ? run.result.maxDrawdownPercent : run.report.maxDrawdownPercent),
                },
                {
                  key: 'mc',
                  header: 'Ended above start',
                  align: 'right',
                  render: (run) => {
                    const above = endedAbove(run)
                    return above ? `${fmtPercent(above.percent, 1)} · ${above.method}` : '–'
                  },
                },
                { key: 'when', header: 'Run', render: (run) => fmtTime(run.at) },
              ]}
              actions={(run) => (
                <span className="row">
                  <Button compact variant="ghost" onClick={() => void show(run)}>
                    Show
                  </Button>
                  <Button
                    compact
                    variant="ghost"
                    onClick={() => {
                      // Fitted to the catalog as it is now: a run from before rules had parameters that may be gone.
                      const used = configFromInput(run.input)
                      const known = definitions?.find((d) => d.name === used.strategy)
                      const restored = (isDeviceRun(run) && run.conditions) || NO_CONDITIONS
                      // Its costs become the market's, so choosing the market (which reads them back) keeps them.
                      void (
                        connection
                          ? db
                              .set(costsKey(connection.id, run.input.symbol), costsPart(restored))
                              .then(() => (run.input.against ? rememberSecond(connection.id, run.input.against, restored) : undefined))
                          : Promise.resolve()
                      ).then(() => {
                        setDraft(known ? applySetup(used, used, known).config : used)
                        setConditions(restored)
                        setTouched(true)
                        window.scrollTo({ top: 0 })
                      })
                    }}
                  >
                    Use
                  </Button>
                  {owner ? (
                    <ButtonLink compact variant="ghost" to={offerLink(run.input)}>
                      Offer to clients
                    </ButtonLink>
                  ) : null}
                  {staff && isDeviceRun(run) ? (
                    <Button
                      compact
                      variant="ghost"
                      onClick={() => {
                        setPublished(null)
                        setPublishing(run)
                      }}
                    >
                      Publish
                    </Button>
                  ) : null}
                  <label className="check small">
                    <input
                      type="checkbox"
                      checked={compare.includes(run.id)}
                      onChange={(event) =>
                        setCompare((list) =>
                          event.target.checked ? [...list, run.id].slice(-4) : list.filter((id) => id !== run.id),
                        )
                      }
                    />
                    Compare
                  </label>
                </span>
              )}
            />
            {compared.length > 1 ? (
              <DataTable
                mode="scroll"
                caption="Comparison"
                rows={COMPARED_ROWS}
                rowKey={(row) => row[0]}
                columns={[
                  { key: 'what', header: '', render: (row) => <strong className="label">{row[0]}</strong> },
                  ...compared.map((run, index) => ({
                    key: run.id,
                    header: `Run ${index + 1}`,
                    render: (row: CompareRow) => row[1](run),
                  })),
                ]}
              />
            ) : compare.length === 1 ? (
              <p className="hint">Tick one more run to compare.</p>
            ) : null}
          </div>
        ) : (
          <EmptyState title="No runs yet.">
            {keepsEverything()
              ? 'Each backtest you run is kept in this app’s database, with every scenario of its Monte Carlo.'
              : 'Each backtest you run is kept on this device (the last 50), with its Monte Carlo’s results.'}
          </EmptyState>
        )}
      </Section>
    </>
  )
}

type CompareRow = [string, (run: SavedRun) => string]

const COMPARED_ROWS: CompareRow[] = [
  ['Market', marketOf],
  ['Setup', (run) => (isDeviceRun(run) ? run.result.setup : (run.report.parameters ?? ''))],
  [
    'Period',
    (run) =>
      isDeviceRun(run)
        ? `${fmtTime(Date.parse(run.result.start))} → ${fmtTime(Date.parse(run.result.end))}`
        : `${fmtTime(run.report.start)} → ${fmtTime(run.report.end)}`,
  ],
  [
    'Profit / loss',
    (run) =>
      isDeviceRun(run)
        ? `${fmtSignedMoney(run.result.profitLoss)} ${fmtSignedPercent(run.result.returnPercent)}`
        : `${fmtSignedMoney(run.report.profitLoss)} ${fmtSignedPercent(run.report.returnPercent)}`,
  ],
  [
    'Sharpe a year',
    (run) =>
      isDeviceRun(run) && run.result.analysis?.returns
        ? `${fmtRatio(run.result.analysis.returns.sharpe, 2)} (${fmtPercent(run.result.analysis.returns.psr * 100, 0)} likely above 0)`
        : '–',
  ],
  [
    'Beta',
    (run) => {
      const beta = isDeviceRun(run) ? run.result.marketBeta : null
      return beta
        ? `${fmtRatio(beta.beta, 2)}${beta.betaLow == null || beta.betaHigh == null ? '' : ` [${fmtRatio(beta.betaLow, 2)}, ${fmtRatio(beta.betaHigh, 2)}]`}`
        : '–'
    },
  ],
  [
    'Alpha a year',
    (run) => {
      const beta = isDeviceRun(run) ? run.result.marketBeta : null
      return beta
        ? `${fmtSignedPercent(beta.annualAlpha * 100)}${beta.alphaT == null ? '' : ` (t ${fmtRatio(beta.alphaT, 2)})`}`
        : '–'
    },
  ],
  [
    'Drawdown, marked',
    (run) =>
      isDeviceRun(run) && run.result.analysis ? fmtPercent(run.result.analysis.drawdowns.maxDrawdownPercent) : '–',
  ],
  [
    'Final equity',
    (run) =>
      isDeviceRun(run) && run.result.finalEquity != null
        ? fmtMoney(run.result.finalEquity, run.result.analysis?.currency ?? '')
        : '–',
  ],
  [
    'Conditions',
    (run) => (isDeviceRun(run) && conditionsOf(run)) || 'none',
  ],
  [
    'Costs paid',
    (run) =>
      isDeviceRun(run) && run.result.analysis?.costs
        ? fmtMoney(run.result.analysis.costs.paid, run.result.analysis.currency ?? '')
        : '–',
  ],
  [
    'Trades',
    (run) =>
      isDeviceRun(run)
        ? `${run.result.closedTrades} (${fmtPercent(run.result.winRate, 1)} won)`
        : `${run.report.trades} (${fmtPercent(run.report.winRate, 1)} won)`,
  ],
  [
    'Drawdown, closed',
    (run) =>
      isDeviceRun(run)
        ? `${fmtSignedMoney(run.result.maxDrawdown)} (${fmtPercent(run.result.maxDrawdownPercent)})`
        : `${fmtSignedMoney(run.report.maxDrawdown)} (${fmtPercent(run.report.maxDrawdownPercent)})`,
  ],
  [
    'Monte Carlo',
    (run) => {
      const above = endedAbove(run)
      return above
        ? `${fmtPercent(above.percent, 1)} of ${fmtCount(above.of)} ended above the start (${above.method})`
        : '–'
    },
  ],
  [
    'Real history beat',
    (run) =>
      isDeviceRun(run) && run.monteCarlo
        ? `${fmtPercent(run.monteCarlo.summary.realBeatPercent, 0)} of the alternative pasts`
        : '–',
  ],
]
