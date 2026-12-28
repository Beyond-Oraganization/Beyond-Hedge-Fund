import { useState } from 'react'
import { queryClient } from '../api/bot.ts'
import { explain, type Outcome } from '../api/client.ts'
import { Banner, Button, ConfirmWithCode } from '../shared/ui/index.ts'
import { useConnections, type Connection, type FastWay } from '../state/connections.ts'
import { ChooseSecret } from './ChooseSecret.tsx'
import { makePasskey } from './passkey.ts'
import type { SecretKind } from './secrets.ts'
import { addPasskey, addSecret, needsCode, toAdd, useQuestion } from './signin.ts'
import type { Ways } from './ways.ts'
import { opener } from './words.ts'
import { say, t } from '../language/index.ts'

/**
 * Adds this device as a way to sign in: one press and the device's own prompt, or a PIN or a pattern where it has none or the
 * person prefers one. The bot wants a code of the code app first when the sign-in is not a new one, so whoever finds an open app cannot add a
 * key of their own. `onDone` gets what opens the app from now on.
 */
export function SetUpFastWay({ connection, ways, onDone }: { connection: Connection; ways: Ways; onDone: (opens: string) => void }) {
  const update = useConnections((state) => state.update)
  const question = useQuestion(toAdd(connection.id), connection.id)
  const [choosing, setChoosing] = useState<SecretKind | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [refusedCode, setRefusedCode] = useState<string | null>(null)

  async function withCode(code: string) {
    setBusy(true)
    setRefusedCode(null)
    try {
      await queryClient.fetchQuery({ ...toAdd(connection.id, code), staleTime: 0 })
    } catch (failure) {
      setRefusedCode((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  /** One try at adding this device. `add` answers with what the bot said, or null when there is nothing to tell it. */
  async function setUp(add: () => Promise<Outcome | null>, ready: (key: number | null) => FastWay, opens: string) {
    setBusy(true)
    setProblem(null)
    try {
      const outcome = await add()
      if (outcome && outcome.kind !== 'ok') {
        setProblem(explain(outcome).message)
        // That question is used up; the next press needs another.
        return void question.refetch()
      }
      await update(connection.id, { quick: ready(outcome ? (outcome.result.json as { id: number }).id : null) })
      void queryClient.invalidateQueries({ queryKey: ['bot', connection.id, 'keys'] })
      onDone(opens)
    } catch (failure) {
      setProblem((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function withPasskey() {
    const challenge = question.data
    if (!challenge) return
    setBusy(true)
    setProblem(null)
    const asked = await makePasskey(challenge.passkey)
    setBusy(false)
    if (asked.kind === 'stopped') return
    if (asked.kind === 'failed') return setProblem(t`That didn’t work. Try again.`)
    // `already`: the device has a passkey for them, made before this app knew of it. It works just as well.
    await setUp(async () => (asked.kind === 'answer' ? addPasskey(connection.id, challenge, asked.answer) : null), (key) => ({ kind: 'passkey', key }), opener())
  }

  const withSecret = (kind: SecretKind, secret: string) =>
    setUp(
      async () => {
        const challenge = question.data ?? (await question.refetch({ throwOnError: true })).data!
        return addSecret(connection.id, challenge, kind, secret)
      },
      (key) => ({ kind, key: key! }),
      kind === 'pin' ? t`your PIN` : t`your pattern`,
    )

  if (needsCode(question.error) || refusedCode)
    return (
      <ConfirmWithCode confirmLabel={t`Continue`} busy={busy} error={refusedCode} onConfirm={(code) => void withCode(code)}>
        <p>{t`You signed in a while ago, so first show that it is you.`}</p>
      </ConfirmWithCode>
    )
  if (choosing)
    return (
      <ChooseSecret
        kind={choosing}
        busy={busy}
        refused={problem}
        onChosen={(secret) => void withSecret(choosing, secret)}
        onBack={() => {
          setChoosing(null)
          setProblem(null)
        }}
      />
    )
  const refused = problem ?? (question.data ? null : (question.error?.message ?? null))
  const main = { variant: 'primary', size: 'large', icon: 'lock' } as const
  return (
    <div className="k-stack" style={{ gap: 12 }}>
      {refused ? <Banner tone="error" title={say(refused)} /> : null}
      {ways.passkey ? (
        <Button {...main} busy={busy} disabled={!question.data} onClick={() => void withPasskey()}>
          {t`Use ${opener()}`}
        </Button>
      ) : null}
      {ways.secret ? (
        <>
          <Button {...(ways.passkey ? {} : main)} disabled={busy || !question.data} onClick={() => setChoosing('pin')}>
            {t`Use a PIN`}
          </Button>
          <Button disabled={busy || !question.data} onClick={() => setChoosing('pattern')}>
            {t`Use a pattern`}
          </Button>
        </>
      ) : null}
    </div>
  )
}
