// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_KEY, startServer } from './server.mjs'

/** Each trading account of the mock has its own money, positions and strategies, as at a real broker; only the candles are shared. */
let mock
let carol

const post = async (bearer, args, account) => {
  const response = await fetch(`http://127.0.0.1:${mock.port}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...(account ? { 'X-BeyondBot-Account': account } : {}) },
    body: JSON.stringify({ args }),
  })
  return { status: response.status, ...(await response.json()) }
}
const asOwner = (...args) => post(DEFAULT_KEY, args)
const asCarol = (args, account) => post(carol, args, account)
const strategiesOn = async (account) => (await asCarol(['session', 'strategies', '--json'], account)).json.map((session) => session.name)
const addBybit = (mode = 'Demo') => asOwner('fund', 'add-account', '--broker', 'Bybit', '--mode', mode, ...(mode === 'Live' ? ['--confirm-live'] : []), '--credential', 'API_KEY=k', '--credential', 'API_SECRET=s', '--client', '1', '--json')

beforeEach(async () => {
  mock = await startServer({ port: 0, botOptions: { ticking: false, seed: 3 } })
  carol = (await post(null, ['signin', 'carol', '--password=demo-password', '--code=123456', '--json'])).json.token
})
afterEach(() => mock.close())

describe('a client with a cTrader and a Bybit account', () => {
  it('has each broker’s own money and positions, and no strategy on the new one', async () => {
    await addBybit()

    const ctrader = (await asCarol(['session', '--json'], 'demo')).json
    const bybit = (await asCarol(['session', '--json'], 'c1-bybit-1')).json

    expect(ctrader.account).toMatchObject({ broker: 'cTrader', mode: 'Demo', currency: 'EUR', balance: 10012.85 })
    expect(ctrader.positions).toHaveLength(1)
    expect(bybit.account).toMatchObject({ broker: 'Bybit', mode: 'Demo', currency: 'USDT', balance: 5000, changeSinceStart: 0 })
    expect(bybit.positions).toEqual([])
    expect([await strategiesOn('demo'), await strategiesOn('c1-bybit-1')]).toEqual([['sample'], []])
    expect((await asCarol(['accounts', '--json'])).json.map((a) => [a.login, a.broker, a.currency, a.strategies])).toEqual([['c1-bybit-1', 'Bybit', 'USDT', 0], ['demo', 'CTrader', 'EUR', 1]])
  })

  it('starts and stops a strategy on the account named, and leaves one of the same name on the other alone', async () => {
    await addBybit()
    const start = ['trading', 'start', '--setup', '1', '--budget', '1000']
    expect((await asCarol(start, 'demo')).exitCode).toBe(0)
    expect((await asCarol(start, 'c1-bybit-1')).exitCode).toBe(0)
    expect([await strategiesOn('demo'), await strategiesOn('c1-bybit-1')]).toEqual([['sample', 'Gold trend steady'], ['Gold trend steady']])

    await asCarol(['trading', 'stop', '--name', 'Gold trend steady'], 'c1-bybit-1')

    expect([await strategiesOn('demo'), await strategiesOn('c1-bybit-1')]).toEqual([['sample', 'Gold trend steady'], []])
  })

  it('is checked against the money of the account named, in its currency', async () => {
    await addBybit()
    const check = (account) => asCarol(['trading', 'check', '--setup', '1', '--json'], account)

    expect((await check('demo')).json).toMatchObject({ currency: 'EUR', balance: 10012.85 })
    const bybit = (await check('c1-bybit-1')).json
    expect(bybit).toMatchObject({ currency: 'USDT', balance: 5000 })
    expect(bybit.largestBudget).toBeLessThanOrEqual(5000)
  })

  it.each([
    [['trading', 'start', '--setup', '1', '--budget', '1000']],
    [['trading', 'check', '--setup', '1', '--json']],
    [['trading', 'stop', '--name', 'sample']],
    [['orders', 'close', '812345', '--yes']],
  ])('has to say which account for %j, and nothing happens without', async (args) => {
    await addBybit()

    const answer = await asCarol(args)

    expect(answer.status).toBe(403)
    expect(answer.error.message).toBe('You have 2 accounts: say which one. If you use the app, reload it.')
    expect(await strategiesOn('demo')).toEqual(['sample'])
  })

  it('sees the value of both in the portfolio, the new one from today on', async () => {
    await addBybit()

    const { accounts } = (await asCarol(['portfolio', '--json'])).json

    expect(accounts.map((a) => [a.login, a.currency, a.series.length])).toEqual([['c1-bybit-1', 'USDT', 1], ['demo', 'EUR', 70]])
  })

  it('trades real money on a Live one only when told so, and only within their limits', async () => {
    await addBybit('Live')
    expect((await asCarol(['accounts', '--json'])).json.find((a) => a.login === 'c1-bybit-1').mode).toBe('Live')

    const refused = await asCarol(['trading', 'start', '--setup', '1', '--budget', '1000', '--live'], 'c1-bybit-1')
    expect(refused.error.message).toMatch(/live|real money/i)
    await asOwner('clients', 'limits', '1', '--live', 'yes')

    expect((await asCarol(['trading', 'start', '--setup', '1', '--budget', '1000'], 'c1-bybit-1')).error.message).toMatch(/is a LIVE Bybit account/)
    expect((await asCarol(['trading', 'start', '--setup', '1', '--budget', '1000', '--live'], 'c1-bybit-1')).exitCode).toBe(0)
  })
})

describe('a client with one account', () => {
  it('needs not name it', async () => {
    expect((await asCarol(['trading', 'check', '--setup', '1', '--budget', '1000', '--json'])).json.wouldStart).toBe(true)
  })
})
