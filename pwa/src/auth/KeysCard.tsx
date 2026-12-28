import { useState } from 'react'
import { queryClient, queueFor, useCommand } from '../api/bot.ts'
import { explain } from '../api/client.ts'
import { parsed, unreadable, type Parsed } from '../api/parse/blocks.ts'
import type { CommandResult } from '../api/types.ts'
import { Segmented } from '../components/Field.tsx'
import { fmtRelative } from '../format.ts'
import { Badge, Banner, Button, Card, DataTable, type Column } from '../shared/ui/index.ts'
import { useConnections, type Connection } from '../state/connections.ts'
import { useSettings } from '../state/settings.ts'
import { lockAfter } from './lock.ts'
import { SetUpFastWay } from './SetUpFastWay.tsx'
import { isOffered } from './signin.ts'
import { useWaysHere } from './ways.ts'
import { opener, shownKind } from './words.ts'
import { say, t } from '../language/index.ts'

/** One of a person's keys (`keys list --json`, Fund/SignInKeys.cs SignInKeyView in Beyond-Bot-Bybit). */
export type SignInKey = { id: number; kind: string; name: string; createdAt: string; lastUsedAt: string | null; synced: boolean; thisDevice: boolean }

export function parseKeys(result: CommandResult): Parsed<SignInKey[]> {
  if (!Array.isArray(result.json)) return unreadable(t`No list of keys in the answer.`)
  return parsed(
    (result.json as Partial<SignInKey>[]).flatMap((k) =>
      typeof k?.id === 'number' && typeof k.name === 'string'
        ? [{ id: k.id, kind: String(k.kind ?? ''), name: k.name, createdAt: String(k.createdAt ?? ''), lastUsedAt: k.lastUsedAt ?? null, synced: k.synced === true, thisDevice: k.thisDevice === true }]
        : [],
    ),
  )
}

const kinds = (): Record<string, string> => ({ passkey: t`Passkey`, pin: t`PIN`, pattern: t`Pattern` })

/** When a key was last used. The server's clock can be ahead of this device's, so the last minute is "just now". */
export function usedWords(at: string | null, now = Date.now()): string {
  if (!at) return t`Not yet`
  return now - Date.parse(at) < 60_000 ? t`Just now` : fmtRelative(Date.parse(at), now)
}

/** After how long away a person's app locks on this device. Only with a fast way back: without one, locking takes a passphrase. */
export function LockTimer({ connection }: { connection: Connection }) {
  const { personLock, change } = useSettings()
  return (
    <Segmented
      name="person-lock"
      legend={t`Lock the app when you have been away for`}
      value={String(lockAfter(connection.person!.role, personLock))}
      onChange={(value) => void change({ personLock: value === 'never' ? 'never' : Number(value) })}
      options={[
        { value: '1', label: t`1 min` },
        { value: '15', label: t`15 min` },
        { value: '60', label: t`1 h` },
        { value: 'never', label: t`Never` },
      ]}
      hint={t`On this device. Never: a sign-in still ends by itself after 12 hours unused.`}
    />
  )
}

/**
 * A person's own ways to sign in without their password: each with its device, removing one (a lost phone), adding this device,
 * and when the app locks. Shows nothing with a bot from before keys, or to people who are not offered one and have none.
 */
export function KeysCard({ connection }: { connection: Connection }) {
  const keys = useCommand('keys', ['keys', 'list', '--json'], parseKeys, { staleTime: 10_000 })
  const { forgetFastWay, forgetToken } = useConnections()
  const ways = useWaysHere()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const all = keys.data?.parsed.ok ? keys.data.parsed.value : null
  const offered = isOffered(connection.person!.role)
  if (!all || !ways || (!offered && !all.length)) return null
  const here = connection.quick != null

  async function remove(key: SignInKey) {
    setBusy(true)
    setProblem(null)
    try {
      const token = useConnections.getState().keys[connection.id]
      const outcome = await queueFor(connection.id).run(['keys', 'remove', String(key.id)], { share: false })
      if (outcome.kind !== 'ok') return setProblem(explain(outcome).message)
      if (key.thisDevice || connection.quick?.key === key.id) await forgetFastWay(connection.id)
      // This device's sign-in ended with its key: the app goes to the sign-in page (app/Shell.tsx).
      if (key.thisDevice && token) return void forgetToken(connection.id, token)
      setRemoving(null)
      void queryClient.invalidateQueries({ queryKey: ['bot', connection.id, 'keys'] })
    } finally {
      setBusy(false)
    }
  }

  const columns: Column<SignInKey>[] = [
    {
      key: 'name',
      header: t`Device`,
      card: 'title',
      render: (key) => (
        <span className="k-row" style={{ gap: 8 }}>
          <strong>{shownKind(key.name)}</strong>
          {key.thisDevice ? <Badge tone="ok">{t`This device`}</Badge> : null}
        </span>
      ),
    },
    { key: 'kind', header: t`Way`, render: (key) => kinds()[key.kind] ?? key.kind },
    { key: 'used', header: t`Last used`, render: (key) => usedWords(key.lastUsedAt) },
  ]

  return (
    <Card title={t`Ways to sign in`}>
      <div className="k-stack" style={{ gap: 16 }}>
        {problem ? <Banner tone="error" title={say(problem)} /> : null}
        <p className="k-hint">{all.length ? t`Your password and code app always work. These open the app without them:` : t`Your password and code app always work. Add this device to open the app without them.`}</p>
        {all.length ? (
          <DataTable
            surface="paper"
            caption={t`Ways to sign in without your password`}
            columns={columns}
            rows={all}
            rowKey={(key) => String(key.id)}
            actions={(key) =>
              removing === key.id ? (
                <div className="k-row" role="group" aria-label={t`Remove ${shownKind(key.name)}?`}>
                  <span className="k-hint">{key.thisDevice ? t`You are signed out here, and need your password to come back.` : t`It is signed out, and can no longer sign you in.`}</span>
                  <Button variant="danger" busy={busy} onClick={() => void remove(key)}>
                    {t`Remove it`}
                  </Button>
                  <Button variant="quiet" disabled={busy} onClick={() => setRemoving(null)}>
                    {t`Keep`}
                  </Button>
                </div>
              ) : (
                <Button variant="quiet" disabled={busy} onClick={() => setRemoving(key.id)} aria-label={t`Remove ${shownKind(key.name)}`}>
                  {t`Remove`}
                </Button>
              )
            }
          />
        ) : null}
        {here ? (
          <>
            <LockTimer connection={connection} />
            <p className="k-hint">{t`To open the app another way on this device, or with a new PIN or pattern, remove it above and sign in with your password.`}</p>
          </>
        ) : !offered ? null : !ways.passkey && !ways.secret ? (
          <p className="k-hint">{t`This browser can’t open the app without your password. Your phone may.`}</p>
        ) : adding ? (
          <SetUpFastWay connection={connection} ways={ways} onDone={() => setAdding(false)} />
        ) : (
          <div className="k-row">
            <Button onClick={() => setAdding(true)}>{ways.passkey ? t`Add this device (${opener()})` : t`Add this device (a PIN)`}</Button>
          </div>
        )}
      </div>
    </Card>
  )
}
