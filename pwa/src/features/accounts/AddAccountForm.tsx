import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useAction } from '../../api/bot.ts'
import { CommandFailure } from '../../api/client.ts'
import { cmd, type Mode } from '../../api/commands.ts'
import { FailurePanel } from '../../components/Answer.tsx'
import { ConfirmSheet } from '../../components/Sheet.tsx'
import { toast } from '../../components/Toasts.tsx'
import { Banner, Button, Card } from '../../shared/ui/index.ts'
import { BrokerFields } from './BrokerFields.tsx'
import { credentialsOf, type Broker } from './brokers.ts'
import { useBrokerChoice } from './useBrokers.ts'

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
  const choice = useBrokerChoice()
  const { broker, mode } = choice
  const [failure, setFailure] = useState<Failure | null>(null)
  const [added, setAdded] = useState<string | null>(null)
  // With its broker: what is confirmed is what was asked, whatever becomes of the list meanwhile.
  const [confirmLive, setConfirmLive] = useState<{ broker: Broker; values: Record<string, string> } | null>(null)
  const { register, handleSubmit, reset, formState } = useForm<Record<string, string>>({ mode: 'onTouched' })

  if (!broker)
    return (
      <Card title={title}>
        <p className="k-hint">{client === null ? 'You can’t add an account here just now. Ask the fund to add it for you.' : 'The bot offers no broker for a new account just now. Try again later.'}</p>
      </Card>
    )

  const add = async (broker: Broker, mode: Mode, values: Record<string, string>) => {
    setFailure(null)
    setAdded(null)
    try {
      const result = await run(cmd.fundAddAccount(broker.name, mode, credentialsOf(broker, values), client), {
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
      <form className="form" noValidate onSubmit={handleSubmit((values) => (mode === 'live' ? setConfirmLive({ broker, values }) : add(broker, mode, values)))}>
        <p className="k-hint">
          Your account at the broker, with its keys. The fund keeps the keys encrypted on its server, checks them with the broker, and keeps the
          account open so the fund can trade it; this app keeps nothing.
        </p>
        <BrokerFields id={`add-${client ?? 'own'}`} choice={choice} broker={broker} register={register} errors={formState.errors} />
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
        review={confirmLive ? [['Broker', `${confirmLive.broker.label} LIVE`]] : []}
        confirmLabel="Add the LIVE account"
        danger
        onConfirm={async () => {
          if (confirmLive) await add(confirmLive.broker, 'live', confirmLive.values)
        }}
      />
    </Card>
  )
}
