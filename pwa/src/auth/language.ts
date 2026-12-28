import { queueFor } from '../api/bot.ts'
import { changeLanguage, useLanguage, type Language } from '../language/index.ts'
import { isLanguage } from '../language/offered.ts'
import { atSignIn, forget, keep, kept } from '../language/pick.ts'
import { useConnections, type Connection } from '../state/connections.ts'

/** Tells the fund the person's language, so that their next device speaks it. A bot from before, or a demo, has no place for it. */
const tell = (connection: Connection, language: Language) => void queueFor(connection.id).run(['me', `--language=${language}`, '--json'], { priority: 'view' })

/**
 * At a full sign-in: the app changes to the person's language and keeps it on this device. Call it once the person's first page
 * is on the way, because the change draws every page again. Coming back after a lock does not come here.
 */
export async function takeLanguage(connection: Connection, theirs: string | null | undefined): Promise<void> {
  const onScreen = useLanguage.getState().language
  // English on screen may only mean that the words kept for this device never came: they are still the choice.
  const chosen = onScreen === 'en' ? (kept() ?? 'en') : onScreen
  const next = atSignIn(theirs, chosen, connection.person!.role)
  // Kept on the device: what the fund holds for them, or what it is about to be told.
  if (next.tell || isLanguage(theirs)) keep(next.language)
  else forget()
  if (next.tell) tell(connection, next.language)
  if (next.language !== onScreen) await changeLanguage(next.language)
}

/** A person, or the owner with the API key, chooses a language: this device keeps it, and the fund hears of a person's. */
export async function chooseLanguage(language: Language): Promise<void> {
  if (!(await changeLanguage(language))) return
  keep(language)
  const { connections, activeId, keys } = useConnections.getState()
  const connection = connections.find((c) => c.id === activeId)
  if (connection?.person && !connection.demo && keys[connection.id]) tell(connection, language)
}
