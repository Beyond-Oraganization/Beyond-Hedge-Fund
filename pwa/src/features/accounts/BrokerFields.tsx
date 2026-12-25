import type { FieldErrors, UseFormRegister } from 'react-hook-form'
import { Segmented, TextField } from '../../components/Field.tsx'
import { Button } from '../../components/ui.tsx'
import { fieldName, type Broker } from './brokers.ts'
import type { BrokerChoice } from './useBrokers.ts'

type Values = Record<string, string>
type FormParts = { id: string; register: UseFormRegister<Values>; errors: FieldErrors<Values> }

const MODE_LABEL = { demo: 'Demo', live: 'Live' }
const ONLY_MODE = {
  demo: (broker: string) => `Demo: you can add only practice accounts at ${broker} here.`,
  live: (broker: string) => `Live: you can add only real-money accounts at ${broker} here.`,
}

/** That the bot's list of brokers could not be read (`children`: with what that means here), and a way to ask again. */
export function ListUnread({ children, list }: { children: string; list: Pick<BrokerChoice, 'asking' | 'retry'> }) {
  return (
    <div className="btn-row">
      <p className="hint" role="status">
        {children}
      </p>
      <Button compact variant="ghost" busy={list.asking} onClick={list.retry}>
        Try again
      </Button>
    </div>
  )
}

/** The keys a broker asks for, one field each. They go to the bot with `credentialsOf`. */
export function CredentialFields({ id, broker, register, errors }: FormParts & { broker: Broker }) {
  return (
    <div className="form-grid">
      {broker.fields.map(({ key, label, required, secret }) => {
        const name = fieldName(broker, key)
        // The bot refuses cTrader's account ID when it is no number, which its list does not say: a broker with other IDs needs that said.
        const numeric = key === 'ACCOUNT_ID'
        return (
          <TextField
            key={name}
            id={`${id}-${key}`}
            label={`${label}${required ? '' : ' (optional)'}`}
            type={secret ? 'password' : 'text'}
            mono
            inputMode={numeric ? 'numeric' : undefined}
            error={errors[name]?.message}
            registration={register(name, {
              required: required ? `${label} is required.` : false,
              ...(numeric ? { pattern: { value: /^\d+$/, message: 'The account ID is a number.' } } : {}),
            })}
          />
        )
      })}
    </div>
  )
}

/**
 * Where a new account trades: the broker, the keys it asks for, and practice or real money, as the bot lists them. `id` tells this
 * form's inputs from another's on the page. The form around it warns of real money, in its own style.
 */
export function BrokerFields({ choice, broker, ...form }: FormParts & { choice: BrokerChoice; broker: Broker }) {
  return (
    <>
      <Segmented
        name={`${form.id}-broker`}
        legend="Broker"
        value={broker.name}
        onChange={choice.setBroker}
        hint={broker.note}
        options={choice.brokers.map(({ name, label }) => ({ value: name, label }))}
      />
      {choice.state === 'failed' ? <ListUnread list={choice}>The full list of brokers could not be loaded, so yours may be missing here.</ListUnread> : null}
      <CredentialFields broker={broker} {...form} />
      {broker.modes.length > 1 ? (
        <Segmented name={`${form.id}-mode`} legend="Mode" value={choice.mode} onChange={choice.setMode} options={broker.modes.map((mode) => ({ value: mode, label: MODE_LABEL[mode] }))} />
      ) : (
        <div className="field">
          <span className="field-label">Mode</span>
          <p className="p">{ONLY_MODE[choice.mode](broker.label)}</p>
        </div>
      )}
    </>
  )
}
