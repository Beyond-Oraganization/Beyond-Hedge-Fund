import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClients, type MockClients } from '../../../mock-bot/clients.mjs'
import { createPeople, type MockPeople } from '../../../mock-bot/people.mjs'
import { createVisitors, type MockVisitors } from '../../../mock-bot/visitors.mjs'
import { queryClient } from '../../api/bot.ts'
import type { CommandResult } from '../../api/types.ts'
import { useConnections } from '../../state/connections.ts'
import { db } from '../../state/db.ts'
import { invitation, mailto } from './invitation.ts'
import { parseVisitors, suggestLogin, waiting, type Visitor } from './visitors.ts'
import VisitorsPage from './VisitorsPage.tsx'

/**
 * The owner's Demo visitors page (docs/sign-in-and-demo-plan.md, PR9, in Beyond-Bot-Bybit), against the mock bot's visitors, people
 * and clients over MSW.
 */
const BOT_URL = 'https://fund.test:8443'
const NOW = Date.parse('2026-12-22T12:00:00Z')
const DAY = 86_400_000
let at = NOW
let people: MockPeople
let clients: MockClients
let visitors: MockVisitors
let sent: string[][] = []
/** Stands in for the bot's answer to one command, for what the mock does not do by itself. */
let instead: ((args: string[]) => Response | null) | null = null

const run = (args: string[]) => (args[0] === 'people' ? people.manage(args) : args[0] === 'clients' ? clients.run(args) : visitors.run(args))
const server = setupServer(
  http.post(`${BOT_URL}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    sent.push(args)
    const other = instead?.(args)
    if (other) return other
    const answer = run(args)
    return HttpResponse.json({ command: args.join(' '), elapsedMs: 3, ok: answer.exitCode === 0, account: null, connection: null, ...answer } satisfies CommandResult)
  }),
)

/** Somebody tries the demo, some days ago. */
function tries(name: string, email: string, { asks = false, mayWrite = false, daysAgo = 0 } = {}) {
  at = NOW - daysAgo * DAY
  const { token } = visitors.run(['visitors', 'join', `--name=${name}`, `--email=${email}`, `--may-write=${mayWrite ? 'yes' : 'no'}`, '--json']).json as { token: string }
  if (asks) visitors.run(['visitors', 'ask', `--token=${token}`])
  at = NOW
}

let n = 0
function show() {
  const id = `visitors-${++n}`
  useConnections.setState({ loaded: true, connections: [{ id, name: 'Fund', url: BOT_URL, storage: 'session', sealed: null, addedAt: 0, person: { login: 'olga', name: 'Olga Example', role: 'owner', device: null } }], activeId: id, keys: { [id]: 'k'.repeat(40) } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <VisitorsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const lines = async () => within(await screen.findByRole('list', { name: 'People trying the demo' })).getAllByRole('listitem')
const names = async () => (await lines()).map((line) => line.querySelector('strong')!.textContent)
const refresh = () => act(() => queryClient.refetchQueries({ predicate: (query) => query.queryKey[2] === 'visitors' }))
const promotions = () => sent.filter((args) => args[1] === 'promote')
const passwordIn = (args: string[]) => args.find((arg) => arg.startsWith('--password='))!.slice(11)

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  let token = 0
  people = createPeople()
  clients = createClients(people.roleOf)
  visitors = createVisitors({ people, clients, newToken: () => String(++token), now: () => at })
  sent = []
  instead = null
})
afterEach(() => {
  cleanup()
  queryClient.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (window as { beyondBotDesktop?: unknown }).beyondBotDesktop
})
afterAll(() => server.close())

describe('a login from a name', () => {
  it.each([
    ['Łukasz Żak', 'lukasz@example.com', 'lukasz.zak'],
    ['Małgorzata Ślęzak-Wójcik', 'm@example.com', 'malgorzata.slezak-wojcik'],
    ['Søren Åse Groß', 's@example.com', 'soren.ase.gross'],
    ['J. O’Brien', 'job@example.com', 'j.obrien'],
    // Another script, or too short: from the e-mail, without what follows a plus.
    ['Жанна Петрова', 'Zhanna.Petrova@example.com', 'zhanna.petrova'],
    ['Jo', 'jo.smith+demo@example.com', 'jo.smith'],
    // Nothing usable in either: the owner fills it in.
    ['李雷', '李雷@example.com', ''],
    ['Jo', 'jo@example.com', ''],
  ])('%s (%s) → "%s"', (name, email, login) => expect(suggestLogin({ name, email }, [])).toBe(login))

  it('adds a number when somebody has it, in any letter case, and stays within the bot’s 64 characters', () => {
    expect(suggestLogin({ name: 'Anna Kowalska', email: '' }, ['Anna.Kowalska'])).toBe('anna.kowalska2')
    expect(suggestLogin({ name: 'Anna Kowalska', email: '' }, ['anna.kowalska', 'anna.kowalska2'])).toBe('anna.kowalska3')
    const long = 'a'.repeat(90)
    expect(suggestLogin({ name: long, email: '' }, [])).toBe('a'.repeat(64))
    expect(suggestLogin({ name: long, email: '' }, ['a'.repeat(64)])).toBe(`${'a'.repeat(63)}2`)
  })
})

describe('what the owner sends', () => {
  it('has the sign-in link with the login in it, and says that the password comes separately', () => {
    const { text } = invitation({ name: 'Anna Kowalska', login: 'anna.kowalska' })
    expect(text).toContain(`${location.origin}${location.pathname}#/signin?login=anna.kowalska\n`)
    expect(text).toContain('Your temporary password comes separately.')
  })

  it('goes to nobody but the visitor, whatever they typed as their e-mail', () => {
    const link = mailto('eve@example.com?bcc=all@example.com&subject=x', { subject: 'Hello & welcome', text: 'One\nTwo' })
    const [address, query] = link.slice('mailto:'.length).split('?')
    expect(decodeURIComponent(address!)).toBe('eve@example.com?bcc=all@example.com&subject=x')
    expect([...new URLSearchParams(query)]).toEqual([['subject', 'Hello & welcome'], ['body', 'One\r\nTwo']])
  })
})

describe('the list', () => {
  it('has whoever asked to become a client first, with a mark, then who was here last', async () => {
    tries('Maria Silva', 'maria@example.org', { daysAgo: 9 })
    tries('Anna Kowalska', 'anna@example.com', { asks: true, daysAgo: 3 })
    tries('Piotr Nowak', 'piotr@example.com', { daysAgo: 1 })
    tries('Jan Early', 'jan@example.com', { asks: true, daysAgo: 5 })
    show()

    expect(await names()).toEqual(['Anna Kowalska', 'Jan Early', 'Piotr Nowak', 'Maria Silva'])
    const [anna, , piotr, maria] = await lines()
    expect(within(anna!).getByText('Asked to join')).toBeInTheDocument()
    expect(within(piotr!).queryByText('Asked to join')).not.toBeInTheDocument()
    expect(within(piotr!).getByText('Seen yesterday')).toBeInTheDocument()
    expect(within(maria!).getByText('Seen on Sun 13 Dec')).toBeInTheDocument()
    expect(within(maria!).getByText('1 visit')).toBeInTheDocument()
    expect(within(maria!).getByText('maria@example.org')).toBeInTheDocument()
    // Strangers' names and e-mails are not kept on the device.
    expect(await db.prefixed('cache:')).toEqual([])
  })

  it('says so when nobody came, when the list is full, and when the bot is from before the demo', async () => {
    const first = show()
    expect(await screen.findByText('Nobody has tried the demo yet')).toBeInTheDocument()
    first.unmount()

    for (let i = 0; i < 1000; i++) tries(`Visitor ${i}`, `v${i}@example.com`)
    const second = show()
    expect(await screen.findByText('The list is full')).toBeInTheDocument()
    second.unmount()

    instead = (args) => (args[0] === 'visitors' ? HttpResponse.json({ command: '', elapsedMs: 1, ok: false, account: null, connection: null, exitCode: 2, output: '', blocks: [], json: null, error: { message: "Unknown command 'visitors'.", hint: null } }) : null)
    show()
    expect(await screen.findByText('The fund’s server does not show visitors yet')).toBeInTheDocument()
  })

  it('reads a visitor without what an older or newer bot leaves out, and refuses an answer that is no list', () => {
    const answer = (json: unknown) => ({ json }) as CommandResult
    const [visitor] = (parseVisitors(answer([{ id: 1, name: 'Anna', createdAt: '2026-12-01T00:00:00Z' }, { name: 'no id' }])) as { ok: true; value: Visitor[] }).value
    expect(visitor).toEqual({ id: 1, name: 'Anna', email: '', mayWrite: false, createdAt: '2026-12-01T00:00:00Z', lastSeenAt: '2026-12-01T00:00:00Z', visits: 1, askedAt: null, promotedAt: null, person: null })
    expect(parseVisitors(answer({})).ok).toBe(false)
  })

  it('keeps a visitor who just became a client where they were', () => {
    const visitor = (id: number, more: Partial<Visitor>): Visitor => ({ id, name: `V${id}`, email: '', mayWrite: false, createdAt: '2026-12-01', lastSeenAt: '2026-12-01', visits: 1, askedAt: null, promotedAt: null, person: null, ...more })
    const all = [visitor(1, { askedAt: '2026-12-05' }), visitor(3, { askedAt: '2026-12-03' }), visitor(2, { askedAt: '2026-12-04', promotedAt: '2026-12-06' })]
    expect(waiting(all).map((v) => v.id)).toEqual([1, 3])
    expect(waiting(all, [2]).map((v) => v.id)).toEqual([1, 2, 3])
  })
})

describe('making a client', () => {
  it('fills everything in, and one press shows the invitation and the password that was set, only then', async () => {
    const user = userEvent.setup()
    tries('Anna Kowalska', 'anna@example.com', { asks: true })
    show()

    await user.click(await screen.findByRole('button', { name: 'Make client: Anna Kowalska' }))
    expect(screen.getByLabelText('Login')).toHaveValue('anna.kowalska')
    expect(screen.getByLabelText('Client’s name')).toHaveValue('Anna Kowalska')
    await user.click(screen.getByRole('button', { name: 'Make client' }))

    const handed = await screen.findByRole('group', { name: 'Anna Kowalska is a client now' })
    expect(handed).toHaveFocus()
    const [asked] = promotions()
    expect(asked).toEqual(['visitors', 'promote', '1', '--login=anna.kowalska', expect.stringMatching(/^--password=\w{14}$/), '--client=Anna Kowalska', '--json'])
    const password = passwordIn(asked!)
    expect(within(handed).getByText(password)).toBeInTheDocument()
    expect(within(handed).getByText(/#\/signin\?login=anna\.kowalska/)).not.toHaveTextContent(password)
    expect(within(handed).getByRole('link', { name: 'Open their client page' })).toHaveAttribute('href', '/clients/2')
    expect(within(handed).getByRole('link', { name: 'Write an e-mail' })).toHaveAttribute('href', expect.stringMatching(/^mailto:anna%40example\.com\?subject=/))
    await user.click(within(handed).getByRole('button', { name: 'Copy the password' }))
    expect(await navigator.clipboard.readText()).toBe(password)
    expect(within(handed).getByRole('button', { name: 'Copied' })).toBeInTheDocument()

    // The list is asked again meanwhile, and says they are a client: what to send stays until the owner is done with it.
    await refresh()
    expect(screen.getByText(password)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByText(password)).not.toBeInTheDocument()
    expect(screen.getByText('Nobody is waiting')).toBeInTheDocument()
    expect(screen.getByText('Became clients (1)')).toBeInTheDocument()
    expect(screen.getByText(/^Anna Kowalska, who signs in as anna\.kowalska: 2026-12-22$/)).toBeInTheDocument()
  })

  it('suggests a login nobody has, and keeps the line and what is typed when the bot refuses', async () => {
    const user = userEvent.setup()
    tries('Carol', 'other@example.com')
    show()

    await user.click(await screen.findByRole('button', { name: 'Make client: Carol' }))
    await waitFor(() => expect(screen.getByLabelText('Login')).toHaveValue('carol2'))
    await user.clear(screen.getByLabelText('Login'))
    await user.click(screen.getByRole('button', { name: 'Make client' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Give them a login')
    expect(promotions()).toEqual([])

    await user.type(screen.getByLabelText('Login'), 'carol')
    await user.click(screen.getByRole('button', { name: 'Make client' }))
    expect(await screen.findByText(/carol.*(taken|already|exists)/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Login')).toHaveValue('carol')
    expect(screen.queryByText(/is a client now/)).not.toBeInTheDocument()
  })

  it('stays open on the same person, with what was typed, when somebody new asks', async () => {
    const user = userEvent.setup()
    tries('Anna Kowalska', 'anna@example.com')
    show()
    await user.click(await screen.findByRole('button', { name: 'Make client: Anna Kowalska' }))
    await user.type(screen.getByLabelText('Login'), '.one')

    tries('Bo Newcomer', 'bo@example.com', { asks: true })
    await refresh()

    expect(await names()).toEqual(['Bo Newcomer', 'Anna Kowalska'])
    expect(within((await lines())[1]!).getByLabelText('Login')).toHaveValue('anna.kowalska.one')
  })

  it('still shows the password when the bot did it but its answer was lost', async () => {
    const user = userEvent.setup()
    tries('Anna Kowalska', 'anna@example.com', { asks: true })
    instead = (args) => {
      if (args[1] !== 'promote') return null
      run(args)
      return HttpResponse.error()
    }
    show()
    await user.click(await screen.findByRole('button', { name: 'Make client: Anna Kowalska' }))
    await user.click(screen.getByRole('button', { name: 'Make client' }))

    expect(await screen.findByText('Anna Kowalska is a client now')).toBeInTheDocument()
    expect(screen.getByText(passwordIn(promotions()[0]!))).toBeInTheDocument()
    // Which client they are was in the lost answer.
    expect(screen.getByRole('link', { name: 'Open Clients' })).toHaveAttribute('href', '/clients')
  })

  it('promises nothing when the bot could not be reached, and tries again with the same password', async () => {
    const user = userEvent.setup()
    tries('Anna Kowalska', 'anna@example.com', { asks: true })
    instead = (args) => (args[1] === 'promote' ? HttpResponse.error() : null)
    show()
    await user.click(await screen.findByRole('button', { name: 'Make client: Anna Kowalska' }))
    await user.click(screen.getByRole('button', { name: 'Make client' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await refresh()
    expect(screen.queryByText(/is a client now/)).not.toBeInTheDocument()

    instead = null
    await user.click(screen.getByRole('button', { name: 'Make client' }))
    expect(await screen.findByText('Anna Kowalska is a client now')).toBeInTheDocument()
    expect(promotions()).toHaveLength(2)
    expect(passwordIn(promotions()[1]!)).toBe(passwordIn(promotions()[0]!))
  })
})

describe('who the visitor is', () => {
  it('says when they did not agree to be written to, and offers no e-mail then', async () => {
    const user = userEvent.setup()
    tries('Piotr Nowak', 'piotr@example.com')
    show()
    await user.click(await screen.findByRole('button', { name: 'Make client: Piotr Nowak' }))
    expect(screen.getByText(/They did not agree to be written to: wait until they ask\./)).toBeInTheDocument()
    expect(screen.getByText(/Nobody checked the name or the e-mail/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Make client' }))
    expect(await screen.findByRole('button', { name: 'Copy the invitation' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Write an e-mail' })).not.toBeInTheDocument()
  })

  it('has no “Write an e-mail” in the desktop app, which opens web links only', async () => {
    const user = userEvent.setup()
    tries('Anna Kowalska', 'anna@example.com', { mayWrite: true })
    show()
    await user.click(await screen.findByRole('button', { name: 'Make client: Anna Kowalska' }))
    expect(screen.getByText(/They agreed that the fund may write to them\./)).toBeInTheDocument()
    ;(window as { beyondBotDesktop?: unknown }).beyondBotDesktop = {}
    await user.click(screen.getByRole('button', { name: 'Make client' }))
    expect(await screen.findByRole('button', { name: 'Copy the invitation' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Write an e-mail' })).not.toBeInTheDocument()
  })

  it('says who signs in with that e-mail already', async () => {
    const user = userEvent.setup()
    tries('Carol E.', 'carol@example.com')
    show()
    await user.click(await screen.findByRole('button', { name: 'Make client: Carol E.' }))
    expect(screen.getByText(/already signs in with this e-mail/)).toHaveTextContent(/^carol already/)
  })
})

describe('removing and copying', () => {
  it('asks in the line before it removes somebody, and Keep removes nobody', async () => {
    const user = userEvent.setup()
    tries('Anna Kowalska', 'anna@example.com')
    show()
    await user.click(await screen.findByRole('button', { name: 'Make client: Anna Kowalska' }))
    await user.click(screen.getByRole('button', { name: 'Remove from the list' }))
    await user.click(screen.getByRole('button', { name: 'Keep' }))
    expect(sent.some((args) => args[1] === 'remove')).toBe(false)

    await user.click(screen.getByRole('button', { name: 'Remove from the list' }))
    await user.click(within(screen.getByRole('group', { name: 'Remove Anna Kowalska?' })).getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('Anna Kowalska is off the list.')).toBeInTheDocument()
    expect(sent).toContainEqual(['visitors', 'remove', '1'])
    expect(await screen.findByText('Nobody has tried the demo yet')).toBeInTheDocument()
  })

  it('copies the demo’s link, or shows it to select when the browser refuses', async () => {
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Copy the demo link' }))
    const link = await navigator.clipboard.readText()
    expect(link).toBe(`${location.origin}${location.pathname}#/demo`)

    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('no', 'NotAllowedError'))
    await user.click(screen.getByRole('button', { name: 'Copied' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Select the text and copy it by hand.')
    expect(screen.getByText(link)).toBeInTheDocument()
  })
})
