import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useAction } from '../../api/bot.ts'
import { CommandFailure } from '../../api/client.ts'
import { cmd, type Broker, type Mode } from '../../api/commands.ts'
import { FailurePanel } from '../../components/Answer.tsx'
import { Segmented, TextField } from '../../components/Field.tsx'
import { ConfirmSheet } from '../../components/Sheet.tsx'
import { toast } from '../../components/Toasts.tsx'
import { Banner, Button, Card } from '../../shared/ui/index.ts'
import { BROKER_NOTE, brokerLabel, credentialsOf, FIELDS } from './brokers.ts'

type Failure = { message: string; hint: string | null }
const failureOf = (error: unknown): Failure =>
  error instanceof CommandFailure ? { message: error.message, hint: error.hint } : { message: String((error as Error)?.message ?? error), hint: null }

/**
 * Adds a trading account to a client in one step (`fund add-account`, ADR 0009 in Beyond-Bot-Bybit): the bot registers it with a
 * password nobody needs, keeps it open for the fund, checks the keys with the broker and links it. A client adds their own
 * (`client` left out); staff name the client. Wrong keys leave nothing behind, and the broker's own message shows here.
 */
export function AddAccountForm({ client = null, title = 'Add a trading account' }: { client?: number | null; title?: string }) {
  const run = useAction()
  const [broker, setBroker] = useState<Broker>('CTrader')
  const [mode, setMode] = useState<Mode>('demo')
  const [failure, setFailure] = useState<Failure | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  const [confirmLive, setConfirmLive] = useState<Record<string, string> | null>(null)
  const { register, handleSubmit, reset, formState } = useForm<Record<string, string>>({ mode: 'onTouched' })
  const errors = formState.errors as Record<string, { message?: string } | undefined>

  const add = async (values: Record<string, string>) => {
    setFailure(null)
    setAdded(null)
    try {
      const result = await run(cmd.fundAddAccount(broker, mode, credentialsOf(broker, values), client), {
        invalidate: ['me', 'accounts', 'portfolio', 'clients', 'managed'],
      })
      const login = (result.json as { login?: string } | null)?.login ?? ''
      setAdded(login)
      reset()
      toast.success('Account added', `${login}: its value shows within a minute.`)
    } catch (error) {
      setFailure(failureOf(error))
    }
  }

  return (
    <Card title={title}>
      <form className="form" noValidate onSubmit={handleSubmit((values) => (mode === 'live' ? setConfirmLive(values) : add(values)))}>
        <p className="k-hint">
          Your account at the broker, with its keys. The fund keeps the keys encrypted on its server, checks them with the broker, and keeps the
          account open so the fund can trade it; this app keeps nothing.
        </p>
        <Segmented
          name={`add-broker-${client ?? 'own'}`}
          legend="Broker"
          value={broker}
          onChange={setBroker}
          hint={BROKER_NOTE[broker]}
          options={[
            { value: 'CTrader', label: 'cTrader' },
            { value: 'Bybit', label: 'Bybit' },
          ]}
        />
        <div className="form-grid">
          {FIELDS[broker].map((field) => (
            <TextField
              key={`${broker}-${field.key}`}
              id={`add-${client ?? 'own'}-${field.key}`}
              label={`${field.label}${field.required ? '' : ' (optional)'}`}
              type={field.secret ? 'password' : 'text'}
              mono
              inputMode={field.key === 'ACCOUNT_ID' ? 'numeric' : undefined}
              error={errors[field.key]?.message}
              registration={register(field.key, {
                required: field.required ? `${field.label} is required.` : false,
                ...(field.key === 'ACCOUNT_ID' ? { pattern: { value: /^\d+$/, message: 'The account ID is a number.' } } : {}),
              })}
            />
          ))}
        </div>
        <Segmented
          name={`add-mode-${client ?? 'own'}`}
          legend="Mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'demo', label: 'Demo' },
            { value: 'live', label: 'Live' },
          ]}
        />
        {mode === 'live' ? <Banner tone="warn" title="Real money">A Live account trades real money. Every strategy started on it asks again.</Banner> : null}
        <div className="btn-row">
          <Button type="submit" variant={mode === 'live' ? 'danger' : 'primary'} busy={formState.isSubmitting}>
            {mode === 'live' ? 'Add a LIVE account' : 'Add the account'}
          </Button>
        </div>
        {failure ? <FailurePanel failure={failure} /> : null}
        {added ? <Banner tone="ok" title={`Added ${added}`}>Checked with the broker and linked. Its value shows within a minute.</Banner> : null}
      </form>
      <ConfirmSheet
        open={confirmLive !== null}
        onClose={() => setConfirmLive(null)}
        title="Add a LIVE account?"
        intro="Its strategies trade real money at the broker."
        review={[['Broker', `${brokerLabel(broker)} LIVE`]]}
        confirmLabel="Add the LIVE account"
        danger
        onConfirm={async () => {
          if (confirmLive) await add(confirmLive)
        }}
      />
    </Card>
  )
}
