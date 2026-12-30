import { useId, useMemo, useState } from 'react'
import { useBot } from '../api/bot.ts'
import type { MarketRow } from '../api/parse/markets.ts'
import type { SizingCatalog, StrategyDefinition, StrategyParameter } from '../api/parse/strategies.ts'
import {
  applySetup,
  defaultParams,
  grammarOf,
  isAmount,
  paramKey,
  ruleKey,
  SIZING_KEY,
  sizingFor,
  storedMarkets,
  usesDefaultRules,
  weekendsFor,
  withMarket,
  withStrategy,
  type ConfigErrors,
  type SizingConfig,
  type StrategyConfig,
} from '../strategy/config.ts'
import { secondSymbols } from '../strategy/pairs.ts'
import { MAX_SETUP_NAME, findSetup, useSetups } from '../strategy/setups.ts'
import { brokerLabel } from '../features/accounts/brokers.ts'
import { t } from '../language/index.ts'
import { amountWords, numberWords } from '../words.ts'
import { describedBy, Field } from './Field.tsx'
import { ReadInput } from './ReadInput.tsx'
import { RuleEditor } from './RuleEditor.tsx'
import { toast } from './Toasts.tsx'
import { Button, Pill } from './ui.tsx'

function ParameterField({ parameter, value, error, onChange }: { parameter: StrategyParameter; value: string; error?: string; onChange: (value: string) => void }) {
  const id = useId()
  const hint = `${parameter.meaning ? `${parameter.meaning}. ` : ''}${parameter.min}–${parameter.max}, default ${parameter.default}.`
  return (
    <Field id={id} label={parameter.name} hint={hint} error={error}>
      {parameter.whole ? (
        <input
          id={id}
          className="mono"
          type="number"
          inputMode="numeric"
          min={parameter.min}
          max={parameter.max}
          step={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
        />
      ) : (
        <ReadInput id={id} value={value} onChange={onChange} understood={numberWords(value)} error={error} describedBy={describedBy(id, hint, error)} />
      )}
    </Field>
  )
}

/**
 * How big each position is: a method from the bot's catalog and its one value, with the range in the hint. The same
 * for every strategy, so changing the strategy keeps it.
 */
function SizingField({ catalog, sizing, error, onChange }: { catalog: SizingCatalog; sizing: SizingConfig | null; error?: string; onChange: (sizing: SizingConfig) => void }) {
  const methodId = useId()
  const valueId = useId()
  const method = catalog.methods.find((m) => m.name === sizing?.method)
  const value = sizing?.value ?? ''
  const hint = method ? `${method.description} ${method.value.min}–${method.value.max}, default ${method.value.default}.` : undefined
  return (
    <div className="form-grid">
      <Field id={methodId} label="Position sizing" hint={method ? undefined : `Write it as ${catalog.syntax}.`} error={method ? undefined : error}>
        <select id={methodId} value={sizing?.method ?? ''} onChange={(event) => onChange(sizingFor(catalog, event.target.value))}>
          {method ? null : <option value="">Choose a sizing</option>}
          {catalog.methods.map((m) => (
            <option key={m.name} value={m.name}>
              {m.title}
            </option>
          ))}
        </select>
      </Field>
      {method ? (
        <Field id={valueId} label={method.value.meaning || method.value.name} hint={hint} error={error}>
          <ReadInput
            id={valueId}
            value={value}
            onChange={(typed) => onChange({ method: method.name, value: typed })}
            steady={sizing != null && isAmount(sizing)}
            understood={sizing && isAmount(sizing) ? amountWords(value) : numberWords(value)}
            error={error}
            describedBy={describedBy(valueId, hint, error)}
          />
        </Field>
      ) : null}
    </div>
  )
}

/** Whether it trades on Saturdays and Sundays: shown only where the market does, on unless turned off. */
function WeekendSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const hintId = useId()
  return (
    <div>
      <label className="check">
        <input type="checkbox" role="switch" checked={on} onChange={(event) => onChange(event.target.checked)} aria-describedby={on ? undefined : hintId} />
        <span>{t`Also at weekends`}</span>
      </label>
      {on ? null : (
        <p className="hint" id={hintId} style={{ marginTop: 8 }}>
          {t`Open positions stay open from Friday to Monday.`}
        </p>
      )}
    </div>
  )
}

/** Named setups (strategy, parameters, rules, sizing, weekends) kept on this device for this bot, to apply to any market. */
function Setups({ definitions, config, weekends, onApply }: { definitions: StrategyDefinition[]; config: StrategyConfig; weekends: boolean | undefined; onApply: (config: StrategyConfig) => void }) {
  const { connection } = useBot()
  const { setups, save, remove } = useSetups(connection?.id)
  const chooseId = useId()
  const nameId = useId()
  const [chosen, setChosen] = useState('')
  const [name, setName] = useState('')
  const selected = findSetup(setups, chosen)

  const apply = () => {
    if (!selected) return
    const definition = definitions.find((d) => d.name === selected.strategy)
    if (!definition) return toast.error('Not on this bot', `${selected.name} uses ${selected.strategy}, which this bot does not have.`)
    const { config: next, dropped } = applySetup(config, selected, definition)
    onApply(next)
    toast.info(`Applied ${selected.name}`, dropped.length ? `${dropped.join(', ')} no longer exist${dropped.length === 1 ? 's' : ''} and ${dropped.length === 1 ? 'was' : 'were'} left out.` : undefined)
  }
  const store = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    const replacing = Boolean(findSetup(setups, trimmed))
    // The choice as the switch shows it, touched or not; none where there is no switch.
    const choice = weekends == null ? {} : { weekends }
    save({ name: trimmed, strategy: config.strategy, params: { ...config.params }, rules: [...config.rules], sizing: config.sizing, ...choice, savedAt: Date.now() })
    setChosen(trimmed)
    setName('')
    toast.success(replacing ? 'Setup replaced' : 'Setup saved', `${trimmed}: ${config.strategy}, ${config.rules.length} rule${config.rules.length === 1 ? '' : 's'}.`)
  }

  return (
    <details className="more-box">
      <summary>Saved setups{setups.length ? ` (${setups.length})` : ''}</summary>
      <div className="form-grid" style={{ marginTop: 16 }}>
        <Field id={chooseId} label="Setup" hint={setups.length ? 'Kept on this device for this bot. Applying keeps the market.' : 'None saved yet: save the one below.'}>
          <select id={chooseId} value={chosen} onChange={(event) => setChosen(event.target.value)} disabled={!setups.length}>
            <option value="">Choose a setup</option>
            {setups.map((setup) => (
              <option key={setup.name} value={setup.name}>
                {setup.name} ({setup.strategy})
              </option>
            ))}
          </select>
        </Field>
        <Field id={nameId} label="Save this setup as" hint="A setup of the same name is replaced.">
          <input id={nameId} value={name} maxLength={MAX_SETUP_NAME} autoComplete="off" placeholder="e.g. Short the upper band" onChange={(event) => setName(event.target.value)} />
        </Field>
      </div>
      <div className="btn-row" style={{ marginTop: 16 }}>
        <Button compact variant="ghost" disabled={!selected} onClick={apply}>
          Apply
        </Button>
        <Button compact variant="ghost" disabled={!name.trim()} onClick={store}>
          Save
        </Button>
        <Button
          compact
          variant="ghost"
          disabled={!selected}
          onClick={() => {
            if (!selected) return
            remove(selected.name)
            setChosen('')
            toast.info('Setup removed', selected.name)
          }}
        >
          Remove
        </Button>
      </div>
    </details>
  )
}

/**
 * The strategy, the market, its parameters, its rules and the position sizing, all built from the bot's catalog: nothing
 * here knows a strategy, so a new one on the bot needs no change in the app. Defaults are filled in and ranges and rule syntax
 * checked as you type; the bot checks again, and its message is shown if it disagrees.
 */
export function StrategyForm({
  definitions,
  markets,
  config,
  onChange,
  errors,
  also = [],
}: {
  definitions: StrategyDefinition[]
  markets: MarketRow[]
  /** Other markets the same setup also runs on (a sweep), which may trade at weekends when this one does not. */
  also?: string[]
  config: StrategyConfig
  onChange: (config: StrategyConfig) => void
  errors: ConfigErrors
}) {
  const strategyId = useId()
  const marketId = useId()
  const againstId = useId()
  const definition = definitions.find((d) => d.name === config.strategy)
  const stored = useMemo(() => storedMarkets(markets), [markets])
  const seconds = useMemo(() => (definition?.against ? secondSymbols(markets, config.market) : []), [definition, markets, config.market])
  // Whose candles each market is, once there is more than one broker's: an account reads its own broker's, or its data source's.
  const feeds = useMemo(() => {
    const known = new Map(markets.flatMap((m) => (m.interval && m.feed ? [[`${m.symbol} ${m.interval}`, brokerLabel(m.feed)] as const] : [])))
    return new Set(known.values()).size > 1 ? known : new Map<string, string>()
  }, [markets])
  const grammar = grammarOf(definition)
  // Undefined where no market of the form trades at weekends: the switch is not there, and there is nothing to choose.
  const weekends = [config.market, ...also].map((market) => weekendsFor(config, markets, market)).find((on) => on != null)
  const ruleErrors = useMemo(() => Object.fromEntries(config.rules.map((_, index) => [index, errors[ruleKey(index)]])), [config.rules, errors])

  return (
    <div className="stack">
      <div className="form-grid">
        <Field id={strategyId} label="Strategy" error={errors.strategy} hint={definition?.title}>
          <select
            id={strategyId}
            value={config.strategy}
            onChange={(event) => {
              const next = definitions.find((d) => d.name === event.target.value)
              if (next) onChange(withStrategy(config, next, markets))
            }}
          >
            {definitions.map((d) => (
              <option key={d.name} value={d.name}>
                {d.name} – {d.title}
              </option>
            ))}
          </select>
        </Field>
        <Field id={marketId} label="Market" error={errors.market} hint={stored.length ? 'Markets stored on the bot.' : 'No market is stored yet: add one on Markets.'}>
          <select id={marketId} value={config.market} onChange={(event) => onChange(withMarket(config, definition, markets, event.target.value))} aria-invalid={errors.market ? true : undefined}>
            {stored.length ? null : <option value="">No stored market</option>}
            {stored.map((market) => (
              <option key={market} value={market}>
                {feeds.has(market) ? `${market} (${feeds.get(market)})` : market}
              </option>
            ))}
          </select>
        </Field>
        {definition?.against ? (
          <Field
            id={againstId}
            label="Against"
            error={errors.against}
            hint={seconds.length ? 'The second symbol: one of the two is bought while the other is sold.' : 'No other symbol is stored at this interval: add one on Markets.'}
          >
            <select
              id={againstId}
              value={config.against ?? ''}
              onChange={(event) => onChange({ ...config, against: event.target.value })}
              aria-invalid={errors.against ? true : undefined}
              aria-describedby={describedBy(againstId, 'hint', errors.against)}
            >
              {config.against ? null : <option value="">Choose the second symbol</option>}
              {seconds.map((symbol) => (
                <option key={symbol} value={symbol}>
                  {feeds.has(`${symbol} ${config.market.split(' ')[1]}`) ? `${symbol} (${feeds.get(`${symbol} ${config.market.split(' ')[1]}`)})` : symbol}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>
      {weekends == null ? null : <WeekendSwitch on={weekends} onChange={(next) => onChange({ ...config, weekends: next })} />}
      {definition?.parameters.length ? (
        <>
          <div className="form-grid">
            {definition.parameters.map((parameter) => (
              <ParameterField
                key={parameter.name}
                parameter={parameter}
                value={config.params[parameter.name] ?? ''}
                error={errors[paramKey(parameter.name)]}
                onChange={(value) => onChange({ ...config, params: { ...config.params, [parameter.name]: value } })}
              />
            ))}
          </div>
          <div>
            <button type="button" className="link small" onClick={() => onChange({ ...config, params: defaultParams(definition) })}>
              Reset the parameters to their defaults
            </button>
          </div>
        </>
      ) : null}
      {definition?.rules ? (
        <>
          <div className="pills">{usesDefaultRules(config, definition) ? <Pill>Default rules</Pill> : <Pill tone="accent">Your rules</Pill>}</div>
          <RuleEditor
            rules={config.rules}
            grammar={grammar}
            syntax={definition.rules.syntax}
            defaults={definition.rules.defaults}
            errors={ruleErrors}
            listError={errors.rules}
            onChange={(rules) => onChange({ ...config, rules })}
          />
        </>
      ) : null}
      {definition?.sizing ? (
        <SizingField catalog={definition.sizing} sizing={config.sizing} error={errors[SIZING_KEY]} onChange={(sizing) => onChange({ ...config, sizing })} />
      ) : null}
      <Setups definitions={definitions} config={config} weekends={weekends} onApply={onChange} />
    </div>
  )
}
