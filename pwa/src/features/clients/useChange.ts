import { useState } from 'react'
import { useAction } from '../../api/bot.ts'

/** Runs one change to a client at a time: `busy` is its key, and the bot's answer or refusal is kept to show in place. */
export function useChange() {
  const run = useAction()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  async function change(key: string, args: string[]) {
    setBusy(key)
    setError(null)
    setDone(null)
    try {
      const result = await run(args, { invalidate: ['clients', 'portfolio', 'managed', 'overview'] })
      setDone(result.output.trim().split('\n')[0] ?? null)
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      return false
    } finally {
      setBusy(null)
    }
  }
  return { change, busy, error, done }
}
