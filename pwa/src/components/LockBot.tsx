import { lazy, Suspense } from 'react'
import { useBot } from '../api/bot.ts'
import { Sheet } from './Sheet.tsx'
import { Skeleton } from './ui.tsx'

const LockForm = lazy(() => import('./LockForm.tsx'))

/**
 * Locks the bot in use on this device. A remembered bot (remember me) needs a passphrase to lock with: its key is
 * sealed under it until it is unlocked, and then remembered again. A bot kept with a passphrase just forgets the key.
 */
export function LockBot({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { connection } = useBot()
  if (!connection) return null
  // A person's sign-in locks the app and their account; the API key locks the bot.
  const what = connection.person ? 'the app' : 'the bot'
  return (
    <Sheet open={open} onClose={onClose} title={`Lock ${what}`}>
      <Suspense fallback={<Skeleton />}>
        <LockForm connection={connection} what={what} onClose={onClose} />
      </Suspense>
    </Sheet>
  )
}
