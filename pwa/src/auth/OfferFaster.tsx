import { toast } from '../components/Toasts.tsx'
import { Button, Card, PageHeader } from '../shared/ui/index.ts'
import type { Connection } from '../state/connections.ts'
import { useSettings } from '../state/settings.ts'
import { SetUpFastWay } from './SetUpFastWay.tsx'
import { useWaysHere } from './ways.ts'
import { opener } from './words.ts'
import { t } from '../language/index.ts'

/** Right after a full sign-in on a device they asked to be remembered on: a faster way for the next one. */
export default function OfferFaster({ connection, onDone }: { connection: Connection; onDone: () => void }) {
  const { noFastWay, change } = useSettings()
  const login = connection.person!.login
  const ways = useWaysHere()
  if (!ways) return null
  return (
    <>
      <PageHeader title={t`Sign in faster next time`} meta={t`You are signed in as ${login}.`} />
      <Card>
        <div className="k-stack" style={{ gap: 16 }}>
          {ways.passkey ? (
            <p>{t`Next time, open the app with ${opener()} instead of your password and code. What unlocks it stays on this device: the fund never sees your fingerprint or face.`}</p>
          ) : (
            <p>{t`Next time, open the app with a PIN or a pattern instead of your password and code. It works on this device only.`}</p>
          )}
          <SetUpFastWay
            connection={connection}
            ways={ways}
            onDone={(opens) => {
              toast.success(t`Set up`, t`Next time, ${opens} opens the app.`)
              onDone()
            }}
          />
          <div className="k-row">
            <Button variant="quiet" onClick={onDone}>
              {t`Not now`}
            </Button>
            <Button variant="quiet" onClick={() => void change({ noFastWay: [...noFastWay, login] }).then(onDone)}>
              {t`Don’t ask on this device`}
            </Button>
          </div>
        </div>
      </Card>
    </>
  )
}
