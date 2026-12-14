import { afterEach, describe, expect, it } from 'vitest'
import { queryClient } from '../api/bot.ts'
import { db } from '../state/db.ts'
import type { SignedInPerson } from '../state/connections.ts'
import { forgetReads, reachChanged, reachOf, type MeAnswer } from './reach.ts'

/** A person's sign-in follows the accounts the fund links to them (docs/fund-features-plan.md, F4, in Beyond-Bot-Bybit). */
const carol: SignedInPerson = { login: 'carol', name: 'Carol Example', role: 'client', reach: ['acct-a'] }
const me = (accounts: string[] | null): MeAnswer => ({ login: 'carol', name: 'Carol Example', role: 'client', accounts })

describe('the accounts a person reaches', () => {
  it('change when the fund links another account, whatever the order the bot lists them in', () => {
    expect(reachChanged(carol, me(['acct-b']))).toBe(true)
    expect(reachChanged({ ...carol, reach: ['acct-a', 'acct-b'] }, me(['acct-b', 'acct-a']))).toBe(false)
    expect(reachOf(me(['acct-b', 'acct-a']))).toEqual(['acct-a', 'acct-b'])
  })

  it('are learnt the first time the bot says them, and unknown from a bot that does not', () => {
    expect(reachChanged({ ...carol, reach: undefined }, me(['acct-a']))).toBe(true)
    expect(reachChanged(carol, me(null))).toBe(false)
  })
})

describe('forgetting what was read for the old accounts', () => {
  afterEach(async () => {
    queryClient.clear()
    await db.delPrefixed('cache:conn-1:')
  })

  it('drops the connection’s reads and remembered answers, and keeps who the person is', async () => {
    queryClient.setQueryData(['bot', 'conn-1', 'portfolio', 'portfolio', '--json'], { old: true })
    queryClient.setQueryData(['bot', 'conn-1', 'me'], { login: 'carol' })
    queryClient.setQueryData(['bot', 'conn-2', 'portfolio', 'portfolio', '--json'], { other: true })
    await db.set('cache:conn-1:portfolio', { key: [], data: {} })

    await forgetReads('conn-1')

    expect(queryClient.getQueryData(['bot', 'conn-1', 'portfolio', 'portfolio', '--json'])).toBeUndefined()
    expect(queryClient.getQueryData(['bot', 'conn-1', 'me'])).toEqual({ login: 'carol' })
    expect(queryClient.getQueryData(['bot', 'conn-2', 'portfolio', 'portfolio', '--json'])).toEqual({ other: true })
    expect(await db.prefixed('cache:conn-1:')).toEqual([])
  })
})
