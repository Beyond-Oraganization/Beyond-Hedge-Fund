import { queueFor } from '../api/bot.ts'
import { runCommand } from '../api/client.ts'
import { useConnections, type PersonRole } from '../state/connections.ts'
import { useSettings, type PersonLock } from '../state/settings.ts'

/**
 * Locking for a person who has a fast way back (`Connection.quick`): their sign-in on this device ends, and coming back is the
 * same screen as after it ended by itself (WelcomeBack). Whoever has no fast way keeps the passphrase lock (components/LockBot).
 */
export async function lockPerson(id: string): Promise<void> {
  const { connections, keys, forgetToken } = useConnections.getState()
  const connection = connections.find((c) => c.id === id)
  const token = keys[id]
  if (!connection?.person || !token) return
  // What waits to be asked goes first: without a token it would be told that the bot cannot be reached.
  queueFor(id).clear()
  const forgotten = forgetToken(id, token)
  // Nobody waits for the bot: the app is locked here either way, and a sign-in it could not be told about ends by itself.
  void runCommand({ url: connection.url, key: token, person: true }, ['signout'])
  await forgotten
}

/** After how many minutes away a person's app locks: their choice; before they chose, a client's 15, and never for the others. */
export const lockAfter = (role: PersonRole, chosen: PersonLock | null): PersonLock => chosen ?? (role === 'client' ? 15 : 'never')

const LEFT = 'beyond-bot:left-at'

/**
 * Remembers when the app was left. On the device and at once, not in memory: phones close an app in the background without
 * telling it, and it has to know how long it was away when it starts again.
 */
export function leave(now = Date.now()) {
  try {
    localStorage.setItem(LEFT, String(now))
  } catch {
    // Storage is blocked: nothing is remembered on this device then, a sign-in neither.
  }
}

/** Back in the app, or starting it: locks what was left alone for too long. */
export function comeBack(now = Date.now()) {
  let left = 0
  try {
    left = Number(localStorage.getItem(LEFT))
    localStorage.removeItem(LEFT)
  } catch {
    return
  }
  if (!left) return
  const minutes = (now - left) / 60_000
  const { autoLockMinutes, personLock } = useSettings.getState()
  const { connections, lock } = useConnections.getState()
  if (minutes > autoLockMinutes) lock()
  for (const { id, person, quick } of connections) {
    const after = person && quick ? lockAfter(person.role, personLock) : 'never'
    if (after !== 'never' && minutes > after) void lockPerson(id)
  }
}
