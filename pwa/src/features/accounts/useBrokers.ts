import { useState } from 'react'
import { useCommand } from '../../api/bot.ts'
import { cmd, type Mode } from '../../api/commands.ts'
import { KNOWN_BROKERS, parseBrokers, type Broker } from './brokers.ts'
import { beforeCommand } from './sources.ts'

type ListState = 'pending' | 'known' | 'failed'

/**
 * The brokers the bot offers whoever is signed in; the two the app knows until it answers, and for a bot from before the list.
 * `state`: a broker missing from them may be the bot's all the same while the list is `pending`, and when it `failed` to be read.
 * `asking`: the bot is being asked, `retry` included.
 */
export function useBrokers() {
  const { data, error, refetch, isFetching } = useCommand('brokers', cmd.brokers(), parseBrokers, { staleTime: 10 * 60_000, persist: true })
  const listed = data?.parsed.ok ? data.parsed.value : null
  const now: ListState = listed || beforeCommand(error) ? 'known' : data || error ? 'failed' : 'pending'
  // A read that failed counts as failed until the next answer: asking again clears its error first.
  const [last, setLast] = useState(now)
  if (now !== 'pending' && now !== last) setLast(now)
  const state: ListState = now === 'pending' && last === 'failed' ? 'failed' : now
  return { brokers: listed ?? KNOWN_BROKERS, state, asking: isFetching, retry: () => void refetch() }
}

/**
 * The broker and the mode picked in a form for a new account; a broker with one mode has picked it. `broker` is null when the bot
 * offers none. The list may be forgotten and read again under a form that is being filled in (app/reach.ts): the broker picked stays,
 * unless the new list is there without it.
 */
export function useBrokerChoice() {
  const { brokers, state, asking, retry } = useBrokers()
  const [picked, setPicked] = useState<Broker | undefined>(KNOWN_BROKERS[0])
  const [mode, setMode] = useState<Mode>('demo')
  const listed = brokers.find((one) => one.name === picked?.name)
  const kept = !listed && state !== 'known' ? picked : undefined
  const offered = kept ? [...brokers, kept] : brokers
  const broker = listed ?? kept ?? offered[0] ?? null
  return {
    brokers: offered,
    broker,
    mode: broker && !broker.modes.includes(mode) ? broker.modes[0]! : mode,
    setBroker: (name: string) => setPicked(offered.find((one) => one.name === name)),
    setMode,
    state,
    asking,
    retry,
  }
}
export type BrokerChoice = ReturnType<typeof useBrokerChoice>
