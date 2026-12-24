// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDemo } from './demo.mjs'
import { DEFAULT_KEY, startServer } from './server.mjs'

/** Where an account can be added (`brokers --json`): the bot says it, and a client hears only of what the fund offers clients. */
let mock

const post = async (bearer, ...args) => {
  const response = await fetch(`http://127.0.0.1:${mock.port}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify({ args }),
  })
  return response.json()
}
const signIn = async (login) => (await post(null, 'signin', login, '--password=demo-password', '--code=123456', '--json')).json.token
const names = (answer) => answer.json.map((broker) => broker.name)
const KEYS = ['--credential', 'API_KEY=k', '--credential', 'API_SECRET=s']
const addSample = (bearer, ...more) => post(bearer, 'fund', 'add-account', '--broker', 'SampleExchange', ...KEYS, ...more, '--json')

beforeEach(async () => {
  mock = await startServer({ port: 0, botOptions: { ticking: false, seed: 3 } })
})
afterEach(() => mock.close())

describe('the list of brokers', () => {
  it('says of each what a form needs', async () => {
    const [ctrader, bybit, sample] = (await post(DEFAULT_KEY, 'brokers', '--json')).json

    expect(ctrader).toMatchObject({ name: 'CTrader', label: 'cTrader', family: 'traditional', modes: ['Demo', 'Live'], positions: 'perOrder', setsLeverage: false })
    expect(ctrader.fields.map((field) => [field.key, field.required, field.secret])).toEqual([
      ['CLIENT_ID', true, false], ['CLIENT_SECRET', true, true], ['ACCESS_TOKEN', true, true], ['REFRESH_TOKEN', false, true], ['ACCOUNT_ID', true, false],
    ])
    expect(bybit).toMatchObject({ name: 'Bybit', label: 'Bybit', family: 'cryptoExchange', modes: ['Demo', 'Live'], positions: 'perSide', setsLeverage: true })
    expect(bybit.fields[0]).toEqual({ key: 'API_KEY', label: 'API key', required: true, secret: false })
    expect(sample).toMatchObject({ name: 'SampleExchange', label: 'Sample Exchange', modes: ['Live'], positions: 'perSymbol', intervals: ['1m', '5m', '15m', '1h', '4h', '1d'] })
  })

  it('offers the exchange without practice accounts to staff and the owner, and not to a client', async () => {
    const [olga, sam, carol] = await Promise.all(['olga', 'sam', 'carol'].map(signIn))

    expect(names(await post(olga, 'brokers', '--json'))).toEqual(['CTrader', 'Bybit', 'SampleExchange'])
    expect(names(await post(sam, 'brokers', '--json'))).toEqual(['CTrader', 'Bybit', 'SampleExchange'])
    expect(names(await post(carol, 'brokers', '--json'))).toEqual(['CTrader', 'Bybit'])
  })

  it('keeps nothing of itself in the demo for visitors but its two brokers', async () => {
    const demo = createDemo({ name: 'Anna Visitor', seed: 5, now: Date.UTC(2026, 11, 14, 9), ticking: false })
    expect(names((await demo.answer(['brokers', '--json'])).body)).toEqual(['CTrader', 'Bybit'])
    demo.stop()
  })
})

describe('an account at the exchange without practice accounts', () => {
  it('is real money, asked for as such, with money and a name of its own', async () => {
    expect((await addSample(DEFAULT_KEY, '--client', '1')).error.message).toBe('Sample Exchange has no Demo accounts: only Live, which trades real money. Add it with --mode live --confirm-live.')
    expect((await addSample(DEFAULT_KEY, '--client', '1', '--mode', 'live')).error.message).toMatch(/--confirm-live/)

    const added = await addSample(DEFAULT_KEY, '--client', '1', '--mode', 'live', '--confirm-live')
    expect(added.json).toMatchObject({ login: 'c1-sampleexchange-1', broker: 'SampleExchange', mode: 'Live' })
    const olga = await signIn('olga')
    expect((await post(olga, 'accounts', '--json')).json.find((account) => account.login === 'c1-sampleexchange-1')).toMatchObject({ broker: 'SampleExchange', mode: 'Live', currency: 'USD' })
  })

  it('is refused to a client who asks for it anyway', async () => {
    const answer = await addSample(await signIn('carol'), '--mode', 'live', '--confirm-live')
    expect(answer.error.message).toBe('The fund does not offer Sample Exchange accounts to its clients yet.')
  })

  it('can be registered with its keys, and not as a practice account', async () => {
    const register = (login, ...more) => post(DEFAULT_KEY, 'register', login, '--password=long-enough', '--broker', 'SampleExchange', ...KEYS, ...more)
    expect((await register('harbour')).error.message).toMatch(/^Sample Exchange has no Demo accounts/)
    expect((await register('harbour', '--mode', 'live', '--confirm-live')).exitCode).toBe(0)
  })

  it('a broker nobody knows is refused, with the ones there are', async () => {
    const answer = await post(DEFAULT_KEY, 'fund', 'add-account', '--broker', 'Nowhere', ...KEYS, '--client', '1', '--json')
    expect(answer.error.message).toBe("Unknown broker 'Nowhere'. Use one of: CTrader, Bybit, SampleExchange.")
  })
})
