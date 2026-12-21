import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPeople, type MockPeople } from '../../mock-bot/people.mjs'
import { queryClient, useBot } from '../api/bot.ts'
import Me from '../screens/Me.tsx'
import SignIn from '../screens/SignIn.tsx'
import { useConnections } from '../state/connections.ts'
import { DEFAULT_SETTINGS, useSettings } from '../state/settings.ts'
import { pretendDevice } from '../test/passkeys.ts'
import { forgetDeviceKey, signWithDeviceKey } from './deviceKey.ts'
import { usedWords } from './KeysCard.tsx'
import { stopAsking } from './passkey.ts'
import WelcomeBack from './WelcomeBack.tsx'

/** The fast ways in, against the mock bot's people (mock-bot/people.mjs) over MSW, with a pretend phone. */
const SERVER = 'https://fund.test:8443'
/** The one press with the device's own prompt: "Use Touch ID", and none of the ways to type something. */
const FAST = /^Use (?!your |a )/
let people: MockPeople
let sent: string[][]
let old: boolean
const usage = (message: string) => ({ exitCode: 2, output: '', blocks: [], error: { message, hint: null }, json: null })

const server = setupServer(
  http.post(`${SERVER}/`, async ({ request }) => {
    const { args } = (await request.json()) as { args: string[] }
    sent.push(args)
    const bearer = request.headers.get('authorization')?.slice('Bearer '.length) ?? null
    const known = people.authenticate(bearer)
    if (bearer ? !known : args[0] !== 'signin') return new HttpResponse(null, { status: 401 })
    const caller = known ? { kind: 'person' as const, ...known } : null
    const run = () => {
      if (old && (args[0] === 'keys' || args.includes('--start'))) return usage('Missing required argument LOGIN.')
      if (args[0] === 'signin') return people.signin(args)
      if (args[0] === 'keys') return people.keys(caller!, args)
      if (args[0] === 'signout') return people.signout(caller!, args)
      return usage(`Unknown command '${args[0]}'.`)
    }
    const result = run()
    return HttpResponse.json({ command: args[0], elapsedMs: 3, ok: result.exitCode === 0, account: null, connection: null, ...result })
  }),
)

beforeAll(() => server.listen())
beforeEach(() => {
  people = createPeople()
  sent = []
  old = false
  useSettings.setState(DEFAULT_SETTINGS)
  useConnections.setState({ loaded: true, connections: [], activeId: null, keys: {}, tokens: {} })
})
afterEach(() => {
  cleanup()
  stopAsking()
  queryClient.clear()
  vi.unstubAllGlobals()
  server.resetHandlers()
})
afterAll(() => server.close())

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}
/** The parts of the app a sign-in passes through, as the shell shows them (e2e/passkeys.spec.ts has the shell itself). */
function Account() {
  const { connection, ready } = useBot()
  if (connection && !ready && connection.quick) return <WelcomeBack connection={connection} />
  return ready ? <Me /> : <p>Signed out</p>
}
function show(path = '/signin') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/signin" element={<SignIn />} />
          <Route path="/me" element={<Account />} />
          <Route path="*" element={<p>Started</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** The questions the bot was asked for so far: one for each time something needs one, and none after. */
const questions = () => sent.filter((args) => args.includes('--start') || args[1] === 'options').length
const settled = () => new Promise((done) => setTimeout(done, 100))

/** A code works once, so each sign-in takes another. */
let code = 100000
async function signIn(login: string, { remember = true } = {}) {
  const user = userEvent.setup()
  const shown = show()
  const address = screen.getByLabelText('Server')
  await user.clear(address)
  await user.type(address, SERVER)
  await user.type(screen.getByLabelText('Login'), login)
  await user.type(screen.getByLabelText('Password'), 'demo-password')
  if (!remember) await user.click(screen.getByLabelText('Remember me on this device'))
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  await user.type(await screen.findByLabelText('6-digit code'), String(code++))
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  return { user, ...shown }
}
const connection = () => useConnections.getState().connections[0]!
const where = () => screen.getByTestId('where').textContent

/** Olga with a passkey on this device, whose sign-in has ended, at Welcome back. */
async function lockedOut() {
  const { user, unmount } = await signIn('olga')
  await user.click(await screen.findByRole('button', { name: FAST }))
  await screen.findByText('Started')
  unmount()
  people.endSignIns()
  await useConnections.getState().forgetToken(connection().id, useConnections.getState().keys[connection().id]!)
  show('/me')
  await screen.findByRole('heading', { name: 'Welcome back, Olga' })
  await waitFor(() => expect(screen.getByRole('button', { name: FAST })).toBeEnabled())
  return user
}

describe('after signing in with the password', () => {
  it('offers the owner a fast way, sets it up in one press, and goes on', async () => {
    pretendDevice()
    const { user } = await signIn('olga')

    expect(await screen.findByRole('heading', { name: 'Sign in faster next time' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: FAST }))

    expect(await screen.findByText('Started')).toBeInTheDocument()
    expect(where()).toBe('/overview')
    expect(connection().quick).toEqual({ kind: 'passkey', key: 1 })
    await settled()
    expect(questions()).toBe(1)
  })

  it.each([
    ['someone it is not offered to yet', 'sam', {}],
    ['a computer they asked not to be remembered on', 'olga', { remember: false }],
  ])('goes straight on for %s', async (_, login, options) => {
    pretendDevice()
    await signIn(login, options)

    expect(await screen.findByText('Started')).toBeInTheDocument()
    expect(sent.some(([first]) => first === 'keys')).toBe(false)
  })

  it('says nothing of it with a bot from before keys', async () => {
    pretendDevice()
    old = true
    await signIn('olga')

    expect(await screen.findByText('Started')).toBeInTheDocument()
  })

  it('goes on without one, asks again next time, and never again when told so', async () => {
    pretendDevice()
    const first = await signIn('olga')
    await first.user.click(await screen.findByRole('button', { name: 'Not now' }))
    await screen.findByText('Started')
    first.unmount()

    const second = await signIn('olga')
    await second.user.click(await screen.findByRole('button', { name: 'Don’t ask on this device' }))
    await screen.findByText('Started')
    second.unmount()

    await signIn('olga')
    expect(await screen.findByText('Started')).toBeInTheDocument()
    expect(connection().quick).toBeUndefined()
  })

  it('stays when the prompt was cancelled, and works the second time', async () => {
    const device = pretendDevice()
    const { user } = await signIn('olga')
    device.refuses = 'NotAllowedError'
    await user.click(await screen.findByRole('button', { name: FAST }))
    expect(await screen.findByText('That didn’t work. Try again.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: FAST }))
    expect(await screen.findByText('Started')).toBeInTheDocument()
  })

  it('takes a passkey the device has already for set up', async () => {
    const device = pretendDevice()
    const { user } = await signIn('olga')
    device.refuses = 'InvalidStateError'
    await user.click(await screen.findByRole('button', { name: FAST }))

    expect(await screen.findByText('Started')).toBeInTheDocument()
    expect(connection().quick).toEqual({ kind: 'passkey', key: null })
  })
})

describe('Welcome back', () => {
  it('signs them in with one press, on the connection they had', async () => {
    pretendDevice()
    const user = await lockedOut()
    const { id } = connection()
    await user.click(screen.getByRole('button', { name: FAST }))

    expect(await screen.findByRole('heading', { name: 'Your sign-in' })).toBeInTheDocument()
    expect(connection()).toMatchObject({ id, storage: 'device', person: { login: 'olga', role: 'owner' } })
    await settled()
    expect(questions()).toBe(2)
    // The bot is told the device's name, and the app's own address, which the passkey belongs to.
    expect(sent.find((args) => args[0] === 'signin' && args[1] === '--start')).toContain(`--app=${location.origin}`)
  })

  it('says one thing for a wrong finger, a cancelled prompt and no passkey, and can be tried again', async () => {
    const device = pretendDevice()
    const user = await lockedOut()
    device.refuses = 'NotAllowedError'
    await user.click(screen.getByRole('button', { name: FAST }))
    expect(await screen.findByText('That didn’t work. Try again, or use your password.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: FAST }))
    expect(await screen.findByRole('heading', { name: 'Your sign-in' })).toBeInTheDocument()
  })

  it('asks for the password once the key was removed elsewhere, and forgets the fast way', async () => {
    pretendDevice()
    const user = await lockedOut()
    people.manage(['people', 'reset-code', 'olga'])
    await user.click(screen.getByRole('button', { name: FAST }))

    expect(await screen.findByText("This passkey doesn't work here. Sign in with your password.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: FAST })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Use your password' }))
    expect(where()).toBe('/signin?login=olga')
    expect(connection().quick).toBeUndefined()
  })

  it('gets a new question when the last one was too old', async () => {
    pretendDevice()
    const user = await lockedOut()
    const refuse = vi.spyOn(people, 'signin').mockReturnValueOnce({ exitCode: 1, output: '', blocks: [], error: { message: 'That took too long, or was used already. Try again.', hint: null }, json: null })
    await user.click(screen.getByRole('button', { name: FAST }))
    expect(await screen.findByText(/That took too long/)).toBeInTheDocument()
    refuse.mockRestore()

    await waitFor(() => expect(screen.getByRole('button', { name: FAST })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: FAST }))
    expect(await screen.findByRole('heading', { name: 'Your sign-in' })).toBeInTheDocument()
  })

  it('leaves the password when the server cannot be reached, and tries again', async () => {
    pretendDevice()
    await lockedOut()
    cleanup()
    queryClient.clear()
    server.use(http.post(`${SERVER}/`, () => HttpResponse.error(), { once: true }))
    show('/me')
    const user = userEvent.setup()

    expect(await screen.findByText('The fund’s server could not be reached')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Use your password' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByRole('button', { name: FAST })).toBeEnabled())
  })

  it('leads somebody else to an empty sign-in', async () => {
    pretendDevice()
    const user = await lockedOut()
    await user.click(screen.getByRole('button', { name: 'Not Olga?' }))

    expect(where()).toBe('/signin')
  })
})

describe('a PIN', () => {
  const type = (user: UserEvent, pin: string) => user.keyboard(pin)
  const tap = async (user: UserEvent, pin: string) => {
    for (const digit of pin) await user.click(screen.getByRole('button', { name: digit }))
  }
  /** Olga with a PIN on a browser without passkeys, after the offer. */
  async function withPin(pin = '294817') {
    pretendDevice({ canKeep: false })
    const { user, unmount } = await signIn('olga')
    await user.click(await screen.findByRole('button', { name: 'Use a PIN' }))
    await type(user, pin)
    expect(await screen.findByText('Type it once more')).toBeInTheDocument()
    await type(user, pin)
    await screen.findByText('Started')
    unmount()
    return user
  }
  async function atWelcome(pin?: string) {
    const user = await withPin(pin)
    people.endSignIns()
    await useConnections.getState().forgetToken(connection().id, useConnections.getState().keys[connection().id]!)
    show('/me')
    await screen.findByRole('group', { name: 'Your PIN' })
    return user
  }

  it('is offered where the browser has no passkeys, and beside them where it has', async () => {
    await withPin()
    expect(connection().quick).toEqual({ kind: 'pin', key: 1 })
    expect(sent.find((args) => args[0] === 'keys' && args[1] === 'add')).toContain('--pin=294817')
    cleanup()

    pretendDevice()
    useConnections.setState({ connections: [], activeId: null, keys: {} })
    await signIn('olga')
    expect(await screen.findByRole('button', { name: FAST })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Use a PIN' })).toBeInTheDocument()
  })

  it('opens the app after the sixth digit, a leading 0 included, typed or tapped', async () => {
    const user = await atWelcome('012943')
    await tap(user, '01294')
    expect(screen.getByRole('status')).toHaveTextContent('5 of 6 digits')
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await type(user, '43')

    expect(await screen.findByRole('heading', { name: 'Your sign-in' })).toBeInTheDocument()
    expect(connection()).toMatchObject({ storage: 'device', quick: { kind: 'pin', key: 1 } })
  })

  it('says how many tries are left, and after the fifth asks for the password and forgets the key', async () => {
    const user = await atWelcome()
    for (const left of ['4 tries', '3 tries', '2 tries', '1 try']) {
      await type(user, '999999')
      expect(await screen.findByText(`Wrong PIN. ${left} left, then your password is needed.`)).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('button', { name: '1' })).toBeEnabled())
    }
    await type(user, '999999')

    expect(await screen.findByText('Wrong PIN, 5 times in a row, so it is removed. Sign in with your password.')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Your PIN' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Use your password' }))
    expect(connection().quick).toBeUndefined()
    expect(await signWithDeviceKey(connection().id, 'anything')).toBeNull()
  })

  it('is worth nothing without this device’s key', async () => {
    const user = await atWelcome()
    await forgetDeviceKey(connection().id)
    const before = sent.length
    await type(user, '294817')

    expect(await screen.findByText('This device is not set up any more. Sign in with your password.')).toBeInTheDocument()
    expect(sent.slice(before).some((args) => args.some((arg) => arg.startsWith('--pin=')))).toBe(false)
  })

  it('is refused when it is easy to guess, and chosen again when the two differ', async () => {
    pretendDevice({ canKeep: false })
    const { user } = await signIn('olga')
    await user.click(await screen.findByRole('button', { name: 'Use a PIN' }))
    await type(user, '123456')
    expect(await screen.findByText(/one of the first PINs anybody would try/)).toBeInTheDocument()
    await type(user, '294817')
    await screen.findByText('Type it once more')
    await type(user, '294818')
    expect(await screen.findByText('The two PINs differ. Choose it again.')).toBeInTheDocument()
    expect(sent.some((args) => args[1] === 'add')).toBe(false)

    await type(user, '294817')
    await screen.findByText('Type it once more')
    await type(user, '294817')
    expect(await screen.findByText('Started')).toBeInTheDocument()
  })

  it('leaves the keys of the app alone while something else is typed', async () => {
    const user = await atWelcome()
    await user.keyboard('{Alt>}1{/Alt}{Control>}2{/Control}abc ')

    expect(screen.getByRole('status')).toHaveTextContent('0 of 6 digits')
  })

  it('goes with signing out, on the device and off the person’s list', async () => {
    const user = await withPin()
    const { id } = connection()
    show('/me')
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))

    await waitFor(() => expect(where()).toBe('/signin?login=olga'))
    expect(sent.some((args) => args.join(' ') === 'keys remove 1')).toBe(true)
    expect(await signWithDeviceKey(id, 'anything')).toBeNull()
  })
})

describe('a pattern', () => {
  const tap = async (user: UserEvent, dots: string) => {
    for (const dot of dots) await user.click(screen.getByRole('button', { name: new RegExp(`^Dot ${dot},`) }))
  }

  it('is tapped dot by dot, twice, and opens the app; what a line crosses belongs to it', async () => {
    pretendDevice({ canKeep: false })
    const { user, unmount } = await signIn('olga')
    await user.click(await screen.findByRole('button', { name: 'Use a pattern' }))
    expect(screen.getByText(/A PIN is harder to guess/)).toBeInTheDocument()
    await tap(user, '1478')
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled()
    await tap(user, '9')
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await screen.findByText('Draw it once more')
    // The same L with its corners only.
    await tap(user, '179')
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await screen.findByText('Started')
    unmount()
    expect(connection().quick).toEqual({ kind: 'pattern', key: 1 })
    expect(sent.find((args) => args[1] === 'add')).toContain('--pin=14789')

    people.endSignIns()
    await useConnections.getState().forgetToken(connection().id, useConnections.getState().keys[connection().id]!)
    show('/me')
    await screen.findByRole('group', { name: 'Your pattern' })
    await tap(user, '12345')
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(await screen.findByText('Wrong pattern. 4 tries left, then your password is needed.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /^Dot 1,/ })).toBeEnabled())
    await tap(user, '34')
    await user.click(screen.getByRole('button', { name: 'Start again' }))
    await tap(user, '14789')
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(await screen.findByRole('heading', { name: 'Your sign-in' })).toBeInTheDocument()
  })

  it('joins dots with the keyboard alone', async () => {
    pretendDevice({ canKeep: false })
    const { user } = await signIn('olga')
    await user.click(await screen.findByRole('button', { name: 'Use a pattern' }))
    await user.tab()
    expect(screen.getByRole('button', { name: 'Dot 1, top left' })).toHaveFocus()
    await user.keyboard('{Enter}{Tab} ')

    expect(screen.getByRole('button', { name: 'Dot 2, top middle' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByRole('status').some((status) => status.textContent === '2 dots joined')).toBe(true)
  })
})

describe('the login field', () => {
  it('offers the passkey this device has, and signs in with it', async () => {
    const device = pretendDevice({ inField: true })
    await lockedOut()
    cleanup()
    show()
    await waitFor(() => expect((device.asked.at(-1) as CredentialRequestOptions).mediation).toBe('conditional'))
    device.choose()

    expect(await screen.findByText('Started')).toBeInTheDocument()
    expect(connection().quick).toEqual({ kind: 'passkey', key: null })
  })

  it('gives up with a browser that refuses at once, instead of asking the server again and again', async () => {
    const device = pretendDevice({ inField: true })
    await lockedOut()
    cleanup()
    navigator.credentials.get = () => Promise.reject(new DOMException('no', 'SecurityError'))
    const before = sent.length
    show()
    await new Promise((done) => setTimeout(done, 300))

    expect(sent.slice(before).length).toBeLessThanOrEqual(1)
    expect(device.kept).toHaveLength(1)
  })
})

describe('Ways to sign in', () => {
  const card = async () => within(await screen.findByRole('region', { name: 'Ways to sign in' }))
  async function atAccount(login = 'olga') {
    const { user, unmount } = await signIn(login)
    await waitFor(() => expect(connection()).toBeDefined())
    if (login === 'olga') await user.click(await screen.findByRole('button', { name: 'Not now' }))
    await screen.findByText('Started')
    unmount()
    show('/me')
    return user
  }

  it('adds this device, shows it, and lets them choose when the app locks', async () => {
    pretendDevice()
    const user = await atAccount()
    await user.click((await card()).getByRole('button', { name: /^Add this device/ }))
    await user.click(await (await card()).findByRole('button', { name: FAST }))

    expect(await (await card()).findAllByText('This device')).not.toHaveLength(0)
    expect((await card()).getByRole('radio', { name: 'Never' })).toBeChecked()
    await user.click((await card()).getByRole('radio', { name: '15 min' }))
    expect(useSettings.getState().personLock).toBe(15)
  })

  it('says when each was last used, by a server whose clock may be ahead', () => {
    const now = Date.UTC(2026, 11, 21, 12)
    const at = (seconds: number) => new Date(now + seconds * 1000).toISOString()

    expect([usedWords(null, now), usedWords(at(20), now), usedWords(at(-30), now), usedWords(at(-7200), now)]).toEqual(['Not yet', 'Just now', 'Just now', '2h 00m ago'])
  })

  it('asks for a code first when the sign-in is not a new one', async () => {
    pretendDevice()
    const user = await atAccount()
    people.ageSignIns(11 * 60_000)
    queryClient.clear()
    await user.click((await card()).getByRole('button', { name: /^Add this device/ }))

    await user.type(await (await card()).findByLabelText('6-digit code'), '000000')
    await user.click((await card()).getByRole('button', { name: 'Continue' }))
    expect(await (await card()).findByText('Invalid code.')).toBeInTheDocument()
    await user.clear((await card()).getByLabelText('6-digit code'))
    await user.type((await card()).getByLabelText('6-digit code'), '271828')
    await user.click((await card()).getByRole('button', { name: 'Continue' }))
    await user.click(await (await card()).findByRole('button', { name: FAST }))

    expect(await (await card()).findAllByText('This device')).not.toHaveLength(0)
  })

  it('says that removing this device signs it out, then does', async () => {
    pretendDevice()
    const user = await atAccount()
    await user.click((await card()).getByRole('button', { name: /^Add this device/ }))
    await user.click(await (await card()).findByRole('button', { name: FAST }))
    await user.click((await (await card()).findAllByRole('button', { name: /^Remove / }))[0]!)
    expect((await card()).getAllByText('You are signed out here, and need your password to come back.')).not.toHaveLength(0)
    await user.click((await card()).getAllByRole('button', { name: 'Remove it' })[0]!)

    expect(await screen.findByText('Signed out')).toBeInTheDocument()
    expect(connection().quick).toBeUndefined()
  })

  it('is not there for people who are not offered one, nor with a bot from before keys', async () => {
    pretendDevice()
    await atAccount('sam')
    await screen.findByRole('heading', { name: 'Your sign-in' })
    await waitFor(() => expect(sent.some((args) => args[0] === 'keys')).toBe(true))
    expect(screen.queryByRole('region', { name: 'Ways to sign in' })).not.toBeInTheDocument()
    cleanup()

    old = true
    queryClient.clear()
    const user = await atAccountOld()
    expect(screen.queryByRole('region', { name: 'Ways to sign in' })).not.toBeInTheDocument()
    expect(user).toBeDefined()
  })

  async function atAccountOld() {
    const { user, unmount } = await signIn('olga')
    await screen.findByText('Started')
    unmount()
    show('/me')
    await screen.findByRole('heading', { name: 'Your sign-in' })
    return user
  }
})
