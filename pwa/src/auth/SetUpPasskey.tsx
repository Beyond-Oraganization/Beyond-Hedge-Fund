import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { queryClient, queueFor } from '../api/bot.ts'
import { explain } from '../api/client.ts'
import { Banner, Button, ConfirmWithCode } from '../shared/ui/index.ts'
import { useConnections, type Connection } from '../state/connections.ts'
import { makePasskey } from './passkey.ts'
import { needsCode, toAdd } from './signin.ts'
import { deviceKind, opener } from './words.ts'

/**
 * Adds this device as a way to sign in: one press, then the device's own prompt. The bot wants a code of the code app first
 * when the sign-in is not a new one, so whoever finds an open app cannot add a key of their own.
 */
export function SetUpPasskey({ connection, onDone }: { connection: Connection; onDone: () => void }) {
  const update = useConnections((state) => state.update)
  const question = useQuery(toAdd(connection.id))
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

  async function setUp() {
    const challenge = question.data
    if (!challenge) return
    setBusy(true)
    setProblem(null)
    try {
      const asked = await makePasskey(challenge.passkey)
      if (asked.kind === 'stopped') return
      if (asked.kind === 'failed') return setProblem('That didn’t work. Try again.')
      let key: number | null = null
      if (asked.kind === 'answer') {
        const outcome = await queueFor(connection.id).run(['keys', 'add', `--challenge=${challenge.id}`, `--passkey=${asked.answer}`, `--name=${deviceKind()}`, '--json'], { share: false })
        if (outcome.kind !== 'ok') {
          setProblem(explain(outcome).message)
          return void question.refetch()
        }
        key = (outcome.result.json as { id: number }).id
      }
      // `already`: the device has a passkey for them, made before this app knew of it. It works just as well.
      await update(connection.id, { quick: { kind: 'passkey', key } })
      queryClient.removeQueries({ queryKey: toAdd(connection.id).queryKey })
      void queryClient.invalidateQueries({ queryKey: ['bot', connection.id, 'keys'] })
      onDone()
    } finally {
      setBusy(false)
    }
  }

  if (needsCode(question.error) || refusedCode)
    return (
      <ConfirmWithCode confirmLabel="Continue" busy={busy} error={refusedCode} onConfirm={(code) => void withCode(code)}>
        <p>You signed in a while ago, so first show that it is you.</p>
      </ConfirmWithCode>
    )
  const refused = problem ?? (question.data ? null : (question.error?.message ?? null))
  return (
    <div className="k-stack" style={{ gap: 12 }}>
      {refused ? <Banner tone="error" title={refused} /> : null}
      <Button variant="primary" size="large" icon="lock" busy={busy} disabled={!question.data} onClick={() => void setUp()}>
        Use {opener()}
      </Button>
    </div>
  )
}
