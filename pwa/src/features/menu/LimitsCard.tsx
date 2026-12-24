import { useId, useState, type ComponentProps, type FormEvent } from 'react'
import { useAction } from '../../api/bot.ts'
import { ReadInput, showMistakes } from '../../components/ReadInput.tsx'
import { Banner, Button, Card } from '../../shared/ui/index.ts'
import { limitWords, numberWords } from '../../words.ts'
import { ClientRead } from '../portfolio/ClientRead.tsx'
import { limitErrors, limitsArgs, riskWord, typedLimits, useLimits, useMenu, type ClientLimits, type MenuSetup, type TypedLimits } from './menu.ts'

type Outcome = { tone: 'ok' | 'error'; text: string }

/** One limit: its name, the number, and what is wrong with it. */
function LimitField({ label, typed, onType, error, ...input }: { label: string; typed: string; onType: (typed: string) => void; error?: string } & Pick<ComponentProps<typeof ReadInput>, 'understood' | 'steady' | 'inputMode'>) {
  const id = useId()
  return (
    <div className="k-field k-grow">
      <label htmlFor={id}>{label}</label>
      <ReadInput {...input} kit id={id} value={typed} onChange={onType} error={error} describedBy={error ? `${id}-error` : undefined} />
      {error ? (
        <p className="k-field-error" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  )
}

// The form starts afresh from the saved limits after each save (its key), so the outcome lives in the card.
function LimitsForm({ client, currencies, limits, setups, onOutcome }: { client: number; currencies: string[]; limits: ClientLimits; setups: MenuSetup[]; onOutcome: (outcome: Outcome | null) => void }) {
  const run = useAction()
  const [chosen, setChosen] = useState<number[]>(limits.setups)
  const [typed, setTyped] = useState(() => typedLimits(limits))
  const [touched, setTouched] = useState(false)
  const [live, setLive] = useState(limits.liveAllowed)
  const [busy, setBusy] = useState(false)
  const offered = setups.filter((s) => !s.withdrawn || limits.setups.includes(s.id))
  const errors = limitErrors(typed)
  const field = (name: keyof TypedLimits) => ({ typed: typed[name], onType: (text: string) => setTyped((current) => ({ ...current, [name]: text })), error: touched ? errors[name] : undefined })

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    showMistakes(event.currentTarget, () => setTouched(true))
    onOutcome(null)
    if (Object.keys(errors).length) return
    setBusy(true)
    try {
      await run(limitsArgs(client, chosen, typed, live), { invalidate: ['limits'] })
      onOutcome({ tone: 'ok', text: 'Limits saved. The client’s Strategies offer exactly these setups now.' })
    } catch (failure) {
      onOutcome({ tone: 'error', text: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="k-form" onSubmit={save}>
      {limits.updatedAt == null ? <Banner tone="warn" title="No limits yet: this client may start nothing" /> : null}
      <fieldset className="k-fieldset">
        <legend>Setups they may start</legend>
        {offered.length ? (
          offered.map((setup) => (
            <label key={setup.id} className="k-check">
              <input type="checkbox" checked={chosen.includes(setup.id)} onChange={(event) => setChosen((list) => (event.target.checked ? [...list, setup.id] : list.filter((x) => x !== setup.id)))} />
              {setup.name} <span className="k-feed-account">· {riskWord(setup.risk)}{setup.withdrawn ? ', withdrawn' : ''}</span>
            </label>
          ))
        ) : (
          <p className="k-hint">The menu is empty: the owner adds setups in Admin, Strategy menu.</p>
        )}
      </fieldset>
      {/* From the top: only one of the three may have a line under it. */}
      <div className="k-row" style={{ alignItems: 'start' }}>
        <LimitField label="Largest budget (amount)" {...field('budget')} understood={limitWords(typed.budget, currencies)} steady />
        <LimitField label="Largest budget (% of the balance)" {...field('percent')} understood={numberWords(typed.percent.replace('%', ''))} />
        <LimitField label="Sessions at once" {...field('sessions')} understood={null} inputMode="numeric" />
      </div>
      <p className="k-hint">Empty is no limit. With both budget limits, the smaller counts. The bot checks them before anything reaches the broker.</p>
      <label className="k-check">
        <input type="checkbox" checked={live} onChange={(event) => setLive(event.target.checked)} />
        May start on a Live account (real money)
      </label>
      <div className="k-row">
        <Button type="submit" variant="primary" busy={busy}>
          Save limits
        </Button>
      </div>
    </form>
  )
}

/**
 * What a client may start from the menu (plan, section 7: a client's page, their limits), set by staff. `currencies`: those of
 * the client's accounts, since the largest budget counts in each account's own.
 */
export function LimitsCard({ client, currencies = [] }: { client: number; currencies?: string[] }) {
  const limits = useLimits(client)
  const menu = useMenu(true)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  return (
    <Card title="Limits">
      {outcome ? <Banner tone={outcome.tone === 'ok' ? 'ok' : 'error'} title={outcome.text} /> : null}
      <ClientRead query={limits} what="limits">
        {(own) => (
          <ClientRead query={menu} what="menu">
            {(setups) => <LimitsForm key={own.updatedAt ?? 'none'} client={client} currencies={currencies} limits={own} setups={setups} onOutcome={setOutcome} />}
          </ClientRead>
        )}
      </ClientRead>
    </Card>
  )
}
