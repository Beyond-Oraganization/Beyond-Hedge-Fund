import { lazy, Suspense } from 'react'
import { useBot } from '../api/bot.ts'
import { Sheet } from './Sheet.tsx'
import { Skeleton } from './ui.tsx'
import { t, withWords } from '../language/index.ts'

const LockForm = lazy(withWords(() => import('./LockForm.tsx')))

/**
 * Locks the bot in use on this device. A remembered bot (remember me) needs a passphrase to lock with: its key is
 * sealed under it until it is unlocked, and then remembered again. A bot kept with a passphrase just forgets the key.
 */
export function LockBot({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { connection } = useBot()
  if (!connection) return null
  // A person's sign-in locks the app and their account; the API key locks the bot.
  const person = Boolean(connection.person)
  return (
    <Sheet open={open} onClose={onClose} title={person ? t`Lock the app` : t`Lock the bot`}>
      <Suspense fallback={<Skeleton />}>
        <LockForm connection={connection} person={person} onClose={onClose} />
      </Suspense>
    </Sheet>
  )
}
