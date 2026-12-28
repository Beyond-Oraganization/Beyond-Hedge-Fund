import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { queryClient } from '../api/bot.ts'
import { useStrategies } from '../hooks/data.ts'
import { useConnections } from '../state/connections.ts'
import { useStrategyPack } from './usePack.ts'

/** The strategies this device runs and the list it offers come in two answers of the bot, and have to be of the same bot. */
const BOT_URL = 'https://fund.test:8443'
let names: string[] = []

const strategy = (name: string) => ({
  name, title: name, description: '', symbol: 'XAUUSD', interval: '1h', parameters: [], rules: { defaults: ['open long on x'], syntax: 'open|close long|short on x' },
  sizing: { default: 'percent:50', syntax: 'percent:N', methods: [] },
})

async function bundle() {
  const bytes = new Uint8Array([1, 2, 3])
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return { version: '2.14.0', sha256, strategies: names, bytes: 3, pack: [btoa(String.fromCharCode(...bytes))] }
}

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    const json = args[1] === 'bundle' ? await bundle() : names.map(strategy)
    return HttpResponse.json({ command: args.join(' '), elapsedMs: 3, ok: true, exitCode: 0, account: null, connection: null, output: '', blocks: [], error: null, json })
  }),
)

function Offered({ pack }: { pack: boolean }) {
  const strategies = useStrategies()
  return (
    <>
      <p>{strategies.data?.parsed.ok ? strategies.data.parsed.value.map((s) => s.name).join(', ') : 'none yet'}</p>
      {pack ? <Pack /> : null}
    </>
  )
}

function Pack() {
  return <p>{useStrategyPack().data ? 'fetched' : 'no pack'}</p>
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  cleanup()
  queryClient.clear()
})
afterAll(() => server.close())

it('offers a strategy the bot has got since the list was last read, as soon as the strategies are fetched', async () => {
  useConnections.setState({ loaded: true, connections: [{ id: 'pack-1', name: 'Fund', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0 }], activeId: 'pack-1', keys: { 'pack-1': 'k'.repeat(40) } })
  const page = (pack: boolean) => (
    <QueryClientProvider client={queryClient}>
      <Offered pack={pack} />
    </QueryClientProvider>
  )
  names = ['sample']
  const { rerender } = render(page(false))
  await screen.findByText('sample')

  names = ['sample', 'momentum']
  rerender(page(true))

  expect(await screen.findByText('sample, momentum')).toBeInTheDocument()
  expect(await screen.findByText('fetched')).toBeInTheDocument()
})
