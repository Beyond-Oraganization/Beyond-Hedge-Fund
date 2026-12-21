import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { queryClient } from '../api/bot.ts'
import { toast } from '../components/Toasts.tsx'
import { Button } from '../shared/ui/index.ts'
import { personNow } from '../state/clock.ts'
import { useConnections, type Connection } from '../state/connections.ts'
import { tellLeaving, tellTheFund } from './visit.ts'
import { skipDays } from './world.ts'

/** "Mon 28 Dec". */
const dayOf = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * Across the top of every screen of the demo, on paper too, so nobody takes it for the real thing: what it is, days to skip, and
 * the way out.
 */
export default function DemoBand({ connection }: { connection: Connection }) {
  const navigate = useNavigate()
  const remove = useConnections((state) => state.remove)
  const demo = connection.demo!
  const [busy, setBusy] = useState<number | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  // Once each time the app opens with it: the fund sees that they came back, or what it could not be told before.
  useEffect(() => void tellTheFund(connection.id), [connection.id])

  async function skip(days: number) {
    setBusy(days)
    setSaid(null)
    try {
      const passed = await skipDays(connection.id, days)
      await queryClient.invalidateQueries({ queryKey: ['bot', connection.id] })
      setSaid(`It is ${dayOf(personNow())} now.${passed > days ? ' Gold and currencies rest at the weekend, so it went on to Monday.' : ''}`)
    } finally {
      setBusy(null)
    }
  }

  async function leave() {
    const told = await tellLeaving(demo)
    await remove(connection.id)
    if (!told) toast.info('You left the demo', 'The fund could not be reached: it deletes your name and e-mail 90 days after your last visit.')
    // Back to the person's own sign-in, if this device has one.
    navigate(useConnections.getState().activeId ? '/' : '/signin', { replace: true })
  }

  return (
    <div className="k-demo-band" role="region" aria-label="Demo">
      <p>
        <strong>Demo.</strong> Made-up money and prices.
        <span role="status">{said ? ` ${said}` : demo.skipped ? ` It is ${dayOf(personNow())} here.` : ''}</span>
      </p>
      {leaving ? (
        <div className="k-row" role="group" aria-label="Leave the demo?">
          <span>What you started here is forgotten.{demo.askedAt ? ' The fund keeps your question.' : ' The fund deletes your name and e-mail.'}</span>
          <Button variant="secondary" onClick={() => void leave()}>
            Leave it
          </Button>
          <Button variant="quiet" onClick={() => setLeaving(false)}>
            Stay
          </Button>
        </div>
      ) : (
        <div className="k-row">
          <Button variant="secondary" busy={busy === 1} disabled={busy !== null} onClick={() => void skip(1)}>
            Skip a day
          </Button>
          <Button variant="secondary" busy={busy === 7} disabled={busy !== null} onClick={() => void skip(7)}>
            Skip a week
          </Button>
          <Button variant="quiet" disabled={busy !== null} onClick={() => setLeaving(true)}>
            Leave
          </Button>
        </div>
      )}
    </div>
  )
}
