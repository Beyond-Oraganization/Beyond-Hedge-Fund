import { toast } from '../components/Toasts.tsx'
import { Button, Card, PageHeader } from '../shared/ui/index.ts'
import type { Connection } from '../state/connections.ts'
import { useSettings } from '../state/settings.ts'
import { SetUpPasskey } from './SetUpPasskey.tsx'
import { opener } from './words.ts'

/** Right after a full sign-in on a device they asked to be remembered on: a faster way for the next one. */
export default function OfferFaster({ connection, onDone }: { connection: Connection; onDone: () => void }) {
  const { noFastWay, change } = useSettings()
  const login = connection.person!.login
  return (
    <>
      <PageHeader title="Sign in faster next time" meta={`You are signed in as ${login}.`} />
      <Card>
        <div className="k-stack" style={{ gap: 16 }}>
          <p>Next time, open the app with {opener()} instead of your password and code. What unlocks it stays on this device: the fund never sees your fingerprint or face.</p>
          <SetUpPasskey
            connection={connection}
            onDone={() => {
              toast.success('Set up', `Next time, ${opener()} opens the app.`)
              onDone()
            }}
          />
          <div className="k-row">
            <Button variant="quiet" onClick={onDone}>
              Not now
            </Button>
            <Button variant="quiet" onClick={() => void change({ noFastWay: [...noFastWay, login] }).then(onDone)}>
              Don’t ask on this device
            </Button>
          </div>
        </div>
      </Card>
    </>
  )
}
