import { useSessionRuntime } from '../hooks/session.ts'
import { useSnapshotAlerts } from './alerts.ts'

/**
 * Keeps the open bot's session fresh and tells the person what changed in it. Mounted once, and only with a bot open:
 * it is a chunk of its own because checking the bot's answers needs zod, which a first visit (the sign-in) does not.
 */
export default function Runtime() {
  const query = useSessionRuntime()
  useSnapshotAlerts(query.data?.parsed.ok ? query.data.parsed.value : null)
  return null
}
