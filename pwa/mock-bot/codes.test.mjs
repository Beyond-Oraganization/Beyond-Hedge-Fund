// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { unreachable } from '../src/api/bot.ts'
import { CommandFailure, isUnknownCommand, runCommand } from '../src/api/client.ts'
import { isGone, needsCode } from '../src/auth/signin.ts'
import { hintAction } from '../src/components/Answer.tsx'
import { parseActivity } from '../src/features/portfolio/portfolio.ts'
import { plainActivity } from '../src/features/portfolio/words.ts'
import { readCheck, warningGroups } from '../src/features/trading/check.ts'
import { DEFAULT_KEY, startServer } from './server.mjs'

/**
 * The app decides by the bot's error codes and facts, not by its sentences; a bot from before them is still read from the
 * sentences. Each is asked of the mock bot and read by the app's own code, once as the bot answers today and once without.
 */
let mock

beforeEach(async () => {
  mock = await startServer({ port: 0, control: true, botOptions: { ticking: false, seed: 3 } })
})
afterEach(() => mock.close())

const ask = (args, target = {}) => runCommand({ url: `http://127.0.0.1:${mock.port}/`, key: DEFAULT_KEY, ...target }, args)
/** The same answer as a bot from before codes and facts gives it. */
const older = (outcome) => {
  const { message, hint } = outcome.result.error
  return { ...outcome, result: { ...outcome.result, error: { message, hint } } }
}
const both = (outcome) => [new CommandFailure(outcome), new CommandFailure(older(outcome))]
/** A code works once: a second sign-in of the same person gives another. */
const signIn = async (login, code = '123456') => {
  const outcome = await ask(['signin', login, '--password=demo-password', `--code=${code}`, '--json'], { key: '' })
  return { key: outcome.result.json.token, person: true, json: outcome.result.json }
}

describe('the bot’s error codes', () => {
  it('a market that is not set up offers to add it', async () => {
    const outcome = await ask(['trading', 'check', 'sample', '--symbol', 'ZZZ', '--interval', '1h', '--json'], await signIn('sam'))
    expect(outcome.result.error).toMatchObject({ code: 'market-missing', about: { symbol: 'ZZZ', interval: '1h' } })
    for (const failure of both(outcome)) expect(hintAction(failure)).toEqual({ to: '/markets?add=ZZZ&interval=1h', label: 'Add ZZZ 1h' })
  })

  it('a command that needs a trading account offers to sign the bot in', async () => {
    await fetch(`http://127.0.0.1:${mock.port}/__mock/reset?signedIn=0`)
    const outcome = await ask(['session', '--json'])
    expect(outcome.result.error.code).toBe('not-signed-in')
    for (const failure of both(outcome)) expect(hintAction(failure)).toEqual({ to: '/account', label: 'Sign the bot in' })
  })

  it('a broker’s refusal offers the system’s state', () => {
    // The mock bot has no broker to refuse anything, so the code is given as the bot names it.
    expect(hintAction({ code: 'broker', hint: null })).toEqual({ to: '/system', label: 'Check the system' })
  })

  it('a command the bot does not know means an older bot', async () => {
    const outcome = await ask(['nonsense'])
    expect(outcome.result.error.code).toBe('unknown-command')
    for (const failure of both(outcome)) expect(isUnknownCommand(failure)).toBe(true)
  })

  it('a command a person may not run at all is unknown to them too', async () => {
    const outcome = await ask(['nonsense'], await signIn('carol'))
    expect(outcome.result.error.code).toBe('unknown-command')
    for (const failure of both(outcome)) expect(isUnknownCommand(failure)).toBe(true)
  })

  it('an account that is not the person’s has the app ask which are', async () => {
    const outcome = await ask(['session', '--json'], { ...(await signIn('carol')), account: 'zzz' })
    expect(outcome.result.error.code).toBe('account-not-yours')
    expect([unreachable(outcome), unreachable(older(outcome))]).toEqual([true, true])
  })

  it('says when a connection is unknown', async () => {
    const outcome = await ask(['status'], { connection: 'zzz' })
    expect(outcome.result.error.code).toBe('connection-expired')
    expect(outcome.kind).toBe('expired')
  })

  it('a sign-in that is not new is asked for a code before another way is added', async () => {
    const sam = await signIn('sam')
    await fetch(`http://127.0.0.1:${mock.port}/__mock/age-sign-ins`)
    const outcome = await ask(['keys', 'options', '--app=http://localhost:5173', '--json'], sam)
    expect(outcome.result.error.code).toBe('code-needed')
    for (const failure of both(outcome)) expect(needsCode(failure)).toBe(true)
  })

  it('a key the bot no longer takes leaves only the password', async () => {
    const challenge = (await ask(['signin', '--start', '--app=http://localhost:5173', '--json'], { key: '' })).result.json.challenge
    const outcome = await ask(['signin', `--challenge=${challenge.id}`, '--key=999', '--pin=123456', '--signature=x', '--json'], { key: '' })
    expect(outcome.result.error.code).toBe('key-gone')
    expect([isGone(outcome), isGone(older(outcome))]).toEqual([true, true])
  })
})

describe('the facts beside the bot’s sentences', () => {
  it('a check says which of its warnings is about size', async () => {
    const outcome = await ask(['trading', 'check', 'sample', '--sizing', 'fixed:100000', '--json'], await signIn('sam'))
    const check = readCheck(outcome.result)
    expect(outcome.result.json.warningDetails.map((warning) => warning.kind)).toEqual(['exposure'])
    expect(outcome.result.json.lines.length).toBeGreaterThan(0)
    const before = readCheck({ ...outcome.result, json: { ...outcome.result.json, warningDetails: undefined, lines: undefined } })
    for (const read of [check, before]) expect(warningGroups(read).map((group) => [group.kind, group.warnings.length])).toEqual([['exposure', 1]])
  })

  it('a line of the activity says what was traded and what was written about money moved', async () => {
    const { result } = await ask(['activity', '--json'])
    const items = result.json
    const close = parseActivity(result).value.find((item) => item.kind === 'close')
    // The facts say the market, so the sentence may be any.
    expect(plainActivity('Zamknięto pozycję.', close.symbol)).toBe('Closed a Gold trade')
    expect(items.find((item) => item.kind === 'close')).toMatchObject({ symbol: 'XAUUSD', side: 'buy', quantity: 2 })
    expect(items.find((item) => item.kind === 'cashFlow')).toMatchObject({ note: 'Second transfer' })
  })
})

describe('a person’s language', () => {
  it('is kept by the bot, and comes back at the next sign-in', async () => {
    const carol = await signIn('carol')
    expect(carol.json.person.language).toBeNull()
    expect((await ask(['me', '--language=pl', '--json'], carol)).result.json.language).toBe('pl')
    expect((await signIn('carol', '654321')).json.person.language).toBe('pl')
  })

  it('is one of the four, and ua is the country', async () => {
    const outcome = await ask(['me', '--language=ua', '--json'], await signIn('carol'))
    expect(outcome.result.error.message).toBe('uk is Ukrainian; ua is the country.')
  })
})
