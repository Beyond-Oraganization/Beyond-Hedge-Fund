import { runCommand } from '../api/client.ts'
import { useConnections, type DemoVisit } from '../state/connections.ts'

/**
 * What the fund learns of a demo (Fund/DemoVisitors.cs in Beyond-Bot-Bybit): who tries it, that they came back, and that they ask to
 * become a client. The demo never waits for it: what could not be said is said at the next visit.
 */
const fund = () => import.meta.env.VITE_FUND_API as string | undefined

/** The bot forgets whoever was away for 90 days, and does not say so: after this long the app joins anew. */
const FORGOTTEN_AFTER = 60 * 86_400_000

async function say(args: string[]): Promise<Record<string, unknown> | null> {
  const outcome = await runCommand({ url: fund()!, key: '' }, ['visitors', ...args, '--json'])
  return outcome.kind === 'ok' ? (outcome.result.json as Record<string, unknown>) : null
}

const demoOf = (id: string) => useConnections.getState().connections.find((connection) => connection.id === id)
const change = (id: string, patch: Partial<DemoVisit>) => useConnections.getState().updateDemo(id, patch)

let telling: Promise<void> = Promise.resolve()

/** Tells the fund what it does not know yet of this visit; one at a time, so two screens never join twice. */
export const tellTheFund = (id: string) => (telling = telling.then(() => tell(id)).catch(() => {}))

async function tell(id: string) {
  const connection = demoOf(id)
  if (!fund() || !connection?.demo) return
  const { email, mayWrite, token, toldAt } = connection.demo
  if (!token || Date.now() - (toldAt ?? 0) > FORGOTTEN_AFTER) {
    const joined = await say(['join', `--name=${connection.name}`, `--email=${email}`, `--may-write=${mayWrite ? 'yes' : 'no'}`])
    if (typeof joined?.token !== 'string') return
    await change(id, { token: joined.token, toldAt: Date.now(), askTold: false })
  } else if (await say(['seen', `--token=${token}`])) await change(id, { toldAt: Date.now() })

  const now = demoOf(id)?.demo
  if (now?.askedAt && !now.askTold && now.token && (await say(['ask', `--token=${now.token}`]))) await change(id, { askTold: true })
}

/**
 * Leaving the demo takes the visitor off the fund's list, unless they asked to become a client: the fund still wants to answer that.
 * False when the fund should have been told and could not be.
 */
export async function tellLeaving(demo: DemoVisit): Promise<boolean> {
  return !fund() || !demo.token || demo.askedAt != null || (await say(['leave', `--token=${demo.token}`])) != null
}
