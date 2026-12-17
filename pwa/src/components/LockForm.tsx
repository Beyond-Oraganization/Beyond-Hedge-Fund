import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useConnections, type Connection } from '../state/connections.ts'
import { passphraseProblem } from '../state/vault.ts'
import { TextField } from './Field.tsx'
import { toast } from './Toasts.tsx'
import { Button } from './ui.tsx'

/** The form in LockBot's sheet, in a chunk of its own: the form library is not part of the app's first load. */
export default function LockForm({ connection, what, onClose }: { connection: Connection; what: string; onClose: () => void }) {
  const lockWith = useConnections((state) => state.lockWith)
  const [failure, setFailure] = useState<string | null>(null)
  const { register, handleSubmit, formState } = useForm({ mode: 'onTouched', defaultValues: { passphrase: '', confirm: '' } })
  const remembered = connection.storage === 'device'

  const lock = handleSubmit(async ({ passphrase }) => {
    setFailure(null)
    try {
      await lockWith(connection.id, remembered ? passphrase : null)
      onClose()
      toast.info('Locked', `${connection.name} is locked on this device.`)
    } catch (error) {
      setFailure(String((error as Error)?.message ?? error))
    }
  })

  return (
    <form className="form" noValidate onSubmit={lock}>
      <p className="p">
        {remembered
          ? `${connection.name} opens without a passphrase on this device. Choose one to lock it with: until it is typed, nobody can use ${what} from this device. Once unlocked, it is remembered again.`
          : `${connection.name} forgets its key until the passphrase is typed again.`}
      </p>
      {remembered ? (
        <div className="form-grid">
          <TextField
            id="lock-pass"
            label="Passphrase"
            type="password"
            autoComplete="new-password"
            error={formState.errors.passphrase?.message}
            registration={register('passphrase', { validate: (value) => passphraseProblem(value) ?? true })}
          />
          <TextField
            id="lock-confirm"
            label="Passphrase again"
            type="password"
            autoComplete="new-password"
            error={formState.errors.confirm?.message}
            registration={register('confirm', { validate: (value, all) => value === all.passphrase || 'The two passphrases differ.' })}
          />
        </div>
      ) : null}
      {failure ? <p className="field-error">{failure}</p> : null}
      <div className="btn-row">
        <Button type="submit" icon="lock" busy={formState.isSubmitting}>
          Lock {what}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
