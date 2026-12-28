import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { CommandData } from '../api/bot.ts'
import type { CommandFailure } from '../api/client.ts'
import type { CommandResult, ErrorAbout } from '../api/types.ts'
import { fmtClock, fmtElapsed } from '../format.ts'
import { BlockView } from './BlockView.tsx'
import { Icon } from './Icon.tsx'
import { Button, Callout, Footnote, Skeleton } from './ui.tsx'
import { say, t } from '../language/index.ts'

/** What a failure may carry: the sentences to show, and what the app may act on. */
type Failure = { message: string; hint?: string | null; code?: string | null; about?: ErrorAbout | null }

const addMarket = (symbol: string, interval: string) => ({ to: `/markets?add=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}`, label: t`Add ${symbol} ${interval}` })

/**
 * A link that does what the failure says, when the app has a screen for it. The bot's code says which; a bot from before
 * error codes, and two failures that have none yet (a connection that is not signed in, a trading process that does not
 * answer), are read from the hint.
 */
export function hintAction({ code, about, hint }: Omit<Failure, 'message'>): { to: string; label: string } | null {
  if (code === 'market-missing' && about) return addMarket(about.symbol, about.interval)
  if (code === 'not-signed-in') return { to: '/account', label: t`Sign the bot in` }
  if (code === 'broker') return { to: '/system', label: t`Check the system` }
  if (!hint) return null
  const add = /market add (\S+) (\S+)/.exec(hint)
  if (add) return addMarket(add[1]!, add[2]!)
  if (/\blogin\b|\bregister\b/.test(hint)) return { to: '/account', label: t`Sign the bot in` }
  if (/'status'/.test(hint)) return { to: '/system', label: t`Check the system` }
  if (/BEYONDBOT_API_ORIGINS|certificate|Connections/.test(hint)) return { to: '/connections', label: t`Open Connections` }
  return null
}

export function FailurePanel({ failure, onRetry, label = t`The bot said no` }: { failure: Failure; onRetry?: () => void; label?: string }) {
  const action = hintAction(failure)
  return (
    <Callout label={label} tone="error">
      <p className="p">{say(failure.message)}</p>
      {failure.hint ? <p className="hint">{say(failure.hint)}</p> : null}
      {action || onRetry ? (
        <div className="btn-row">
          {action ? (
            <Link to={action.to} className="btn btn-solid btn-compact">
              {action.label}
            </Link>
          ) : null}
          {onRetry ? (
            <Button variant="ghost" compact icon="refresh" onClick={onRetry}>
              {t`Try again`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </Callout>
  )
}

/** The answer as the bot printed it, for when the app cannot read it (a newer or older bot). */
export function RawAnswer({ result, reason }: { result: CommandResult; reason?: string }) {
  return (
    <div className="stack-sm">
      <p className="raw-note">
        {reason ? t`Shown as the bot printed it: ${say(reason)}` : t`Shown as the bot printed it`}
      </p>
      <BlockView blocks={result.blocks} />
    </div>
  )
}

export const answerFootnote = (data: CommandData<unknown> | undefined, extra?: string | null) =>
  data ? <Footnote parts={[data.result.command, fmtElapsed(data.result.elapsedMs), t`updated ${fmtClock(data.at)} UTC`, extra]} /> : null

/**
 * Shows a read from the bot: a skeleton while it loads, the bot's error with a way out, the raw answer when it
 * cannot be read, or the screen's own view of it. An older answer stays on screen when a refresh fails.
 */
export function Answer<T>({
  query,
  children,
  lines = 4,
  footnote = true,
}: {
  query: UseQueryResult<CommandData<T>, CommandFailure>
  children: (value: T, data: CommandData<T>) => ReactNode
  lines?: number
  footnote?: boolean
}) {
  if (query.isPending && !query.data)
    return query.fetchStatus === 'idle' ? (
      <Callout label={t`Not connected`}>
        <p>{t`Connect a bot to see this.`}</p>
        <div className="btn-row">
          <Link to="/connect" className="btn btn-solid btn-compact">
            <Icon name="plug" /> {t`Connect`}
          </Link>
        </div>
      </Callout>
    ) : (
      <Skeleton lines={lines} />
    )
  if (!query.data) return query.error ? <FailurePanel failure={query.error} onRetry={() => void query.refetch()} /> : <Skeleton lines={lines} />
  const data = query.data
  return (
    <div className="stack">
      {query.error ? <FailurePanel label={t`Could not refresh`} failure={query.error} onRetry={() => void query.refetch()} /> : null}
      {/* eslint-disable-next-line no-restricted-syntax -- RawAnswer says it where it draws it */}
      {data.parsed.ok ? children(data.parsed.value, data) : <RawAnswer result={data.result} reason={data.parsed.reason} />}
      {footnote ? answerFootnote(data) : null}
    </div>
  )
}
