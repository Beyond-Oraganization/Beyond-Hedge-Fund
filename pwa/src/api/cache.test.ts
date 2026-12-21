import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../state/db.ts'
import { queryClient, queryKey, rememberAnswer, restoreCache, unreachable } from './bot.ts'
import type { Outcome } from './client.ts'
import type { CommandData } from './bot.ts'

// Answers kept on the device are kept already read, so only the app version that read them may put them back.
describe('the answers this device remembers for a bot', () => {
  const data = { result: { exitCode: 0 }, parsed: { ok: true, value: ['sample'] }, at: Date.now(), roundTripMs: 5 } as unknown as CommandData<string[]>

  afterEach(async () => {
    queryClient.clear()
    await db.del('cache:bot-1:strategies')
  })

  it('come back after a restart of the same app version', async () => {
    await rememberAnswer('bot-1', 'strategies', ['strategies', '--json'], data)

    await restoreCache('bot-1')

    expect(queryClient.getQueryData(queryKey('bot-1', 'strategies', ['strategies', '--json']))).toEqual(data)
  })

  it('are dropped when an older app version read them, so a new field (position sizing) is not hidden', async () => {
    // What an app from before versioned answers kept: no version.
    await db.set('cache:bot-1:strategies', { key: queryKey('bot-1', 'strategies', ['strategies', '--json']), data })

    await restoreCache('bot-1')

    expect(queryClient.getQueryData(queryKey('bot-1', 'strategies', ['strategies', '--json']))).toBeUndefined()
  })
})

// A person's answers are about the accounts they reached when they were read (docs/fund-features-plan.md, F4).
describe('a person’s remembered answers', () => {
  const data = { result: { exitCode: 0 }, parsed: { ok: true, value: ['acct-a'] }, at: Date.now(), roundTripMs: 5 } as unknown as CommandData<string[]>
  const key = queryKey('bot-2', 'portfolio', ['portfolio', '--json'])

  afterEach(async () => {
    queryClient.clear()
    await db.del('cache:bot-2:portfolio')
  })

  it('come back while the person reaches the same accounts', async () => {
    await rememberAnswer('bot-2', 'portfolio', ['portfolio', '--json'], data, 'acct-a')
    await restoreCache('bot-2', 'acct-a')
    expect(queryClient.getQueryData(key)).toEqual(data)
  })

  it('stay out once the fund linked them another account', async () => {
    await rememberAnswer('bot-2', 'portfolio', ['portfolio', '--json'], data, 'acct-a')
    await restoreCache('bot-2', 'acct-b')
    expect(queryClient.getQueryData(key)).toBeUndefined()
  })
})

describe('answers read for one of several accounts', () => {
  const at = Date.now()
  const strategies = (name: string) => ({ result: { exitCode: 0 }, parsed: { ok: true, value: [name] }, at, roundTripMs: 5 }) as unknown as CommandData<string[]>
  const args = ['session', 'strategies', '--json']

  afterEach(async () => {
    queryClient.clear()
    await db.delPrefixed('cache:bot-3:')
  })

  it('are kept side by side, and each comes back for its own account', async () => {
    await rememberAnswer('bot-3', 'strategies-of', args, strategies('gold'), null, 'ctrader-1')
    await rememberAnswer('bot-3', 'strategies-of', args, strategies('euro'), null, 'bybit-1')

    await restoreCache('bot-3')

    expect(queryClient.getQueryData(queryKey('bot-3', 'strategies-of', args, 'ctrader-1'))).toEqual(strategies('gold'))
    expect(queryClient.getQueryData(queryKey('bot-3', 'strategies-of', args, 'bybit-1'))).toEqual(strategies('euro'))
    expect(queryClient.getQueryData(queryKey('bot-3', 'strategies-of', args))).toBeUndefined()
  })
})

describe('an answer that says an account is not the person’s', () => {
  const refused = (kind: 'forbidden' | 'failed', message: string) =>
    ({ kind, roundTripMs: 1, result: { command: 'x', exitCode: 2, ok: false, elapsedMs: 1, output: message, blocks: [], error: { message, hint: null }, json: null } }) as Outcome

  it('is the bot’s 403 for an account the person cannot reach, or the portfolio’s refusal', () => {
    expect(unreachable(refused('forbidden', "You cannot reach the account 'acct-a'."))).toBe(true)
    expect(unreachable(refused('failed', "'acct-a' is not one of your accounts."))).toBe(true)
  })

  it('is not any other refusal', () => {
    expect(unreachable(refused('forbidden', "Only the fund's staff and owner can run 'status'."))).toBe(false)
  })
})
