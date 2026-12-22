import { describe, expect, it } from 'vitest'
import { createDemo, DEMO_VERSION } from './demo.mjs'

/** The demo's world (demo.mjs): a visitor's two practice accounts, on made-up prices nobody can beat. */
const NOW = Date.UTC(2026, 11, 21, 10, 20) // a Monday
const CTRADER = 'practice-1'
const BYBIT = 'practice-2'

async function demo({ seed = 5, now = NOW, ...rest } = {}) {
  const world = createDemo({ name: 'Anna', seed, now, ticking: false, ...rest })
  await world.prepare(now)
  const run = async (args, account = null) => (await world.answer(args, { account })).body
  const json = async (args, account = null) => (await run([...args, '--json'], account)).json
  return { world, run, json }
}
const accountsOf = async (json) => (await json(['portfolio'])).accounts

describe('the world a visitor finds', () => {
  it('has seventy days behind it, and money that adds up', async () => {
    const { json } = await demo()
    const [ctrader, bybit] = await accountsOf(json)
    expect([ctrader.login, ctrader.currency, bybit.login, bybit.currency]).toEqual([CTRADER, 'EUR', BYBIT, 'USDT'])
    expect(ctrader.series).toHaveLength(71)
    expect(ctrader.cashFlows.map((flow) => flow.amount)).toEqual([8000, 2000])
    // The second deposit is no gain: the return is what trading made, not what was paid in.
    expect(ctrader.series.reduce((sum, day) => sum + day.cashFlow, 0)).toBe(2000)
    expect(Math.abs(ctrader.returns.sinceStart)).toBeLessThan(0.1)
    expect(bybit).toMatchObject({ value: 5000, returns: { today: 0, month: 0, sinceStart: 0 } })

    // Every trade that closed is in the balance, to the cent.
    const closed = (await json(['activity', '--last', '1000'])).filter((item) => item.kind === 'close' && item.account === CTRADER)
    const balance = (await json(['session'], CTRADER)).account.balance
    expect(balance).toBeCloseTo(10_000 + closed.reduce((sum, item) => sum + item.amount, 0), 1)
  })

  it('makes the same world of the same seed, and another of another', async () => {
    const values = async (seed) => (await accountsOf((await demo({ seed })).json))[0].series.map((day) => day.value)
    expect(await values(5)).toEqual(await values(5))
    expect(await values(5)).not.toEqual(await values(6))
  })

  it('adds up in a month’s statement', async () => {
    const { json } = await demo()
    expect((await json(['statement', '--list'])).months).toEqual(['2026-12', '2026-11', '2026-10'])
    const november = (await json(['statement', '--month', '2026-11'])).accounts.find((account) => account.login === CTRADER)
    expect(november.deposits).toBe(2000)
    expect(november.change).toBeCloseTo(november.closing - november.opening - 2000, 2)
    expect(november.realized).toBeCloseTo(november.tradeList.reduce((sum, trade) => sum + trade.result, 0), 1)
    expect(november.trades).toBe(november.wins + november.losses + november.tradeList.filter((trade) => trade.result === 0).length)
  })
})

describe('what a visitor does', () => {
  it('starts a strategy that then trades within its budget', async () => {
    const { world, run, json } = await demo()
    expect(await run(['trading', 'start', '--setup', '3', '--budget', '1000'], BYBIT)).toMatchObject({ ok: true })
    for (let week = 0; week < 4; week++) {
      await world.skip(7)
      const { positions } = await json(['session'], BYBIT)
      expect(positions.length).toBeLessThanOrEqual(4)
    }
    const [session] = await json(['session', 'strategies'], BYBIT)
    expect(session.market.symbol).toBe('BTCUSDT')
    expect(session.trades).toBeGreaterThan(10)
  })

  it('is told in words what an account cannot trade, or may not', async () => {
    const { run } = await demo()
    expect(await run(['trading', 'check', '--setup', '3', '--budget', '1000'], CTRADER)).toMatchObject({ ok: false, error: { message: 'cTrader does not trade Bitcoin. Choose your other account for this strategy.' } })
    expect(await run(['trading', 'start', '--setup', '2', '--budget', '1000'], BYBIT)).toMatchObject({ ok: false, error: { message: 'Bybit does not trade the euro. Choose your other account for this strategy.' } })
    expect(await run(['trading', 'start', '--setup', '3', '--budget', '4000'], BYBIT)).toMatchObject({ ok: false, error: { message: expect.stringContaining('more than your largest here, 2,000.00 USDT (40%') } })
  })

  it('never takes the keys of a real account', async () => {
    const { run } = await demo()
    const answer = await run(['fund', 'add-account', '--broker', 'Bybit', '--key', 'their-real-key', '--secret', 'their-real-secret', '--json'])
    expect(answer).toMatchObject({ ok: false, error: { message: expect.stringContaining('Never type the keys of a real account here.') } })
    expect(JSON.stringify(answer)).not.toContain('their-real')
  })

  it('reaches nothing that is not a client’s', async () => {
    const { world, run } = await demo()
    for (const args of [['clients', 'list'], ['people', 'list'], ['visitors', 'list'], ['trading', 'start', 'sample', '--market', 'XAUUSD', '1h']]) expect((await world.answer(args)).status, args.join(' ')).toBe(403)
    for (const args of [['keys', 'list'], ['signout']]) expect(await run(args)).toMatchObject({ ok: false, error: { message: 'That is not part of the demo.' } })
  })

  it('goes on to Monday when a skip ends at the weekend', async () => {
    const { world } = await demo({ now: Date.UTC(2026, 11, 18, 10, 20) }) // a Friday
    expect(await world.skip(1)).toBe(3)
    expect(new Date(world.now()).getUTCDay()).toBe(1)
    expect(await world.skip(7)).toBe(7)
  })
})

describe('coming back', () => {
  it('finds everything as it was, and goes on the same way', async () => {
    const before = await demo()
    await before.run(['trading', 'start', '--setup', '3', '--budget', '1000'], BYBIT)
    await before.world.skip(7)
    const saved = JSON.parse(JSON.stringify(before.world.save()))
    const after = await demo({ seed: 99, now: before.world.now(), saved })
    expect(await after.json(['portfolio'])).toEqual(await before.json(['portfolio']))
    await before.world.skip(7)
    await after.world.skip(7)
    expect(await after.json(['portfolio'])).toEqual(await before.json(['portfolio']))
    expect(await after.json(['session', 'strategies'], BYBIT)).toEqual(await before.json(['session', 'strategies'], BYBIT))
  })

  it('trades the days that passed while they were away', async () => {
    const first = await demo()
    const { world, json } = await demo({ now: NOW + 5 * 86_400_000, saved: first.world.save() })
    expect(new Date(world.now()).toISOString().slice(0, 10)).toBe('2026-12-26')
    expect((await accountsOf(json))[0].series.at(-1).date).toBe('2026-12-26')
  })

  it('starts over when it was kept in a way this version does not know', async () => {
    const { json } = await demo({ saved: { version: DEMO_VERSION + 1, bot: { unknown: true } } })
    expect((await accountsOf(json))[0].series).toHaveLength(71)
  })

  it('keeps little on the device', async () => {
    const { world } = await demo()
    await world.skip(7)
    expect(JSON.stringify(world.save()).length).toBeLessThan(1_000_000)
  })
})

// Measured with 300 visitors for each strategy when this was written: 50 to 54% ahead, the average within chance of nothing.
it('shows nobody a strategy that earns by itself: over four weeks about half come out ahead, and on average nothing is made', async () => {
  const made = { [CTRADER]: [], [BYBIT]: [] }
  for (let seed = 1; seed <= 60; seed++) {
    const { world, run, json } = await demo({ seed: seed * 7919 })
    await run(['trading', 'start', '--setup', '2', '--budget', '2000'], CTRADER)
    await run(['trading', 'start', '--setup', '3', '--budget', '2000'], BYBIT)
    const equity = async (login) => (await json(['session'], login)).account.equity
    const before = { [CTRADER]: await equity(CTRADER), [BYBIT]: await equity(BYBIT) }
    await world.skip(28)
    for (const login of [CTRADER, BYBIT]) made[login].push((await equity(login)) - before[login])
  }
  for (const results of Object.values(made)) {
    const average = results.reduce((a, b) => a + b) / results.length
    const spread = Math.sqrt(results.reduce((sum, result) => sum + (result - average) ** 2, 0) / results.length)
    const ahead = results.filter((result) => result > 0).length / results.length
    expect(ahead).toBeGreaterThan(0.35)
    expect(ahead).toBeLessThan(0.65)
    // Within what chance alone gives sixty people.
    expect(Math.abs(average)).toBeLessThan((2.5 * spread) / Math.sqrt(results.length))
  }
}, 60_000)
