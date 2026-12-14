import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { queryClient } from '../../api/bot.ts'
import type { CommandResult } from '../../api/types.ts'
import { useConnections } from '../../state/connections.ts'
import { AddAccountForm } from './AddAccountForm.tsx'

/**
 * Adding a client's trading account in one step (`fund add-account`, ADR 0009 in Beyond-Bot-Bybit): the form sends the broker's
 * keys once, and shows the bot's answer, its refusal included. The network is MSW.
 */
const BOT_URL = 'https://bot.test:8443'
let sent: string[][] = []
let refuse: string | null = null

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    sent.push(args)
    const ok = refuse === null
    const json = ok ? { login: 'c1-bybit-1', client: 1, broker: 'Bybit', mode: 'Demo', createdAt: '2026-12-14T09:00:00Z' } : null
    return HttpResponse.json({
      command: args.join(' '), exitCode: ok ? 0 : 1, ok, elapsedMs: 3, output: refuse ?? '', blocks: [], error: ok ? null : { message: refuse!, hint: null }, json,
    } satisfies CommandResult)
  }),
)

function show(client: number | null = null) {
  useConnections.setState({ loaded: true, connections: [{ id: 'add-1', name: 'Test bot', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0 }], activeId: 'add-1', keys: { 'add-1': 'k'.repeat(40) } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AddAccountForm client={client} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  sent = []
  refuse = null
})
afterEach(() => {
  cleanup()
  queryClient.clear()
})
afterAll(() => server.close())

async function fillBybit(user: ReturnType<typeof userEvent.setup>, key = 'key-1') {
  await user.click(screen.getByRole('radio', { name: 'Bybit' }))
  await user.type(screen.getByLabelText('API key'), key)
  await user.type(screen.getByLabelText('API secret'), 'secret-1')
}

describe('adding a trading account', () => {
  it('sends the broker’s keys once, for the client’s own account, and says it was added', async () => {
    const user = userEvent.setup()
    show()

    await fillBybit(user)
    await user.click(screen.getByRole('button', { name: 'Add the account' }))

    expect(await screen.findByText('Added c1-bybit-1')).toBeInTheDocument()
    expect(sent.at(-1)).toEqual(['fund', 'add-account', '--broker', 'Bybit', '--mode', 'demo', '--credential', 'API_KEY=key-1', '--credential', 'API_SECRET=secret-1', '--json'])
  })

  it('names the client when staff add one for a client', async () => {
    const user = userEvent.setup()
    show(7)

    await fillBybit(user)
    await user.click(screen.getByRole('button', { name: 'Add the account' }))

    await screen.findByText('Added c1-bybit-1')
    expect(sent.at(-1)!.slice(-3)).toEqual(['--client', '7', '--json'])
  })

  it('asks before a Live account, and sends the confirmation with it', async () => {
    const user = userEvent.setup()
    show()

    await fillBybit(user)
    await user.click(screen.getByRole('radio', { name: 'Live' }))
    await user.click(screen.getByRole('button', { name: 'Add a LIVE account' }))
    expect(sent).toEqual([])
    await user.click(await screen.findByRole('button', { name: 'Add the LIVE account' }))

    await screen.findByText('Added c1-bybit-1')
    expect(sent.at(-1)).toContain('--confirm-live')
  })

  it('shows the broker’s refusal, and adds nothing', async () => {
    refuse = 'Bybit refused the API key: invalid key.'
    const user = userEvent.setup()
    show()

    await fillBybit(user, 'bad')
    await user.click(screen.getByRole('button', { name: 'Add the account' }))

    expect(await screen.findByText('Bybit refused the API key: invalid key.')).toBeInTheDocument()
    expect(screen.queryByText(/^Added /)).toBeNull()
  })

  it('needs the broker’s required keys before it sends anything', async () => {
    const user = userEvent.setup()
    show()

    await user.click(screen.getByRole('radio', { name: 'Bybit' }))
    await user.click(screen.getByRole('button', { name: 'Add the account' }))

    expect(await screen.findByText('API key is required.')).toBeInTheDocument()
    expect(sent).toEqual([])
  })
})
