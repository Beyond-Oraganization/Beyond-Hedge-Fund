import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createBot, type MockBot } from '../../mock-bot/bot.mjs'
import { queryClient } from '../api/bot.ts'
import type { CommandResult } from '../api/types.ts'
import { useConnections } from '../state/connections.ts'
import Orders from './Orders.tsx'

/** The size of an order, from what is typed to what the bot is sent, against the mock bot. */
const BOT_URL = 'https://bot.test:8443'

let bot: MockBot
let sent: string[][] = []

const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    sent.push(args)
    const result = await bot.run(args)
    return HttpResponse.json({ command: args.join(' '), elapsedMs: 7, ...result, json: result.json ?? null, ok: result.exitCode === 0 } satisfies CommandResult)
  }),
)

let n = 0
function show() {
  const id = `orders-${++n}`
  useConnections.setState({ loaded: true, connections: [{ id, name: 'Test bot', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0 }], activeId: id, keys: { [id]: 'k'.repeat(40) } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Orders />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function review(quantity: string) {
  const user = userEvent.setup()
  const field = await screen.findByLabelText('Quantity')
  await user.clear(field)
  await user.type(field, quantity)
  await user.click(screen.getByRole('button', { name: 'Review the order' }))
  return { user, field }
}
const placed = () => sent.find((args) => args[0] === 'orders' && args[1] === 'place')

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  bot = createBot({ ticking: false, seed: 3 })
  sent = []
})
afterEach(() => {
  cleanup()
  bot.stop()
  queryClient.clear()
})
afterAll(() => server.close())

describe('the size of an order', () => {
  it.each([
    ['0,5', '0.5'],
    ['0.5', '0.5'],
    ['1 000,5', '1000.5'],
  ])('“%s” is reviewed and placed as %s', async (typed, size) => {
    show()
    const { user } = await review(typed)

    const sheet = await screen.findByRole('dialog', { name: 'Place a market BUY?' })
    await user.click(within(sheet).getByRole('button', { name: 'Place the buy' }))

    await waitFor(() => expect(placed()).toBeDefined())
    expect(placed()).toEqual(['orders', 'place', 'XAUUSD', 'buy', size, '--yes'])
  })

  it('says under the field what one mark makes of it: always a decimal, never a thousand', async () => {
    show()
    const { field } = await review('1.000')

    expect(field).toHaveAccessibleDescription(/^= 1 /)
    expect(within(await screen.findByRole('dialog')).getByText('1')).toBeInTheDocument()
  })

  it('takes the reproach back as soon as the size is corrected', async () => {
    show()
    const { user, field } = await review('ten')
    expect(field).toHaveFocus()
    expect(field).toHaveAccessibleDescription(/^Type a number, e\.g\. 0\.5 or 1000\./)

    await user.clear(field)
    await user.type(field, '0,5')

    expect(field).toBeValid()
    expect(field).toHaveAccessibleDescription(/^= 0\.5 /)
  })

  it.each([
    ['', 'The quantity must be above 0.'],
    ['0', 'The quantity must be above 0.'],
    ['-1', 'The quantity must be above 0.'],
    ['ten', 'Type a number, e.g. 0.5 or 1000.'],
    ['1.000,5', 'Type a number, e.g. 0.5 or 1000.'],
    ['1e3', 'Type a number, e.g. 0.5 or 1000.'],
  ])('“%s” is no size: nothing is reviewed or placed', async (typed, why) => {
    show()
    const user = userEvent.setup()
    const field = await screen.findByLabelText('Quantity')
    await user.clear(field)
    if (typed) await user.type(field, typed)
    await user.click(screen.getByRole('button', { name: 'Review the order' }))

    expect(screen.getByText(why)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(placed()).toBeUndefined()
  })
})
