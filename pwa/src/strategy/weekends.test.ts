import { describe, expect, it } from 'vitest'
import { createBot } from '../../mock-bot/bot.mjs'
import { cmd } from '../api/commands.ts'
import { SAMPLE } from '../api/fixtures/catalog.ts'
import { parseMarketList, type MarketRow } from '../api/parse/markets.ts'
import type { CommandResult } from '../api/types.ts'
import { menuAddArgs, offered, offerLink, parseMenu, type MenuSetup } from '../features/menu/menu.ts'
import { ranSetup } from '../features/published/published.ts'
import { applySetup, configFromInput, initialConfig, toInput, weekendsFor } from './config.ts'

/**
 * Whether a strategy trades on Saturdays and Sundays. Where the choice is shown it is always sent: left unsaid, the engine
 * goes by the market's name and the bot by its broker, and the two would trade different days.
 */

const row = (symbol: string, weekends?: boolean): MarketRow => ({
  symbol, interval: '1h', candles: 10, first: 0, newest: 0, age: 0, trading: false, ...(weekends == null ? {} : { weekends }),
})
/** A coin, which trades all week, a currency, which does not, and a market of a bot from before 2.16.0, which does not say. */
const markets = [row('BTCUSD', true), row('EURUSD', false), row('XAUUSD')]
const config = (market: string, weekends?: boolean) => ({ ...initialConfig([SAMPLE], markets, {})!, market, ...(weekends == null ? {} : { weekends }) })
const input = (market: string, weekends?: boolean) => toInput(config(market, weekends), SAMPLE, markets)

describe('what the app sends about weekends', () => {
  it('is on where the market trades at weekends and nothing was chosen, as the bot’s own default', () => {
    expect(input('BTCUSD 1h').weekends).toBe(true)
  })

  it('is what was chosen', () => {
    expect(input('BTCUSD 1h', false).weekends).toBe(false)
    expect(input('BTCUSD 1h', true).weekends).toBe(true)
  })

  it('is nothing where the market is closed then, or the bot does not say', () => {
    expect(input('EURUSD 1h', false)).not.toHaveProperty('weekends')
    expect(input('XAUUSD 1h', false)).not.toHaveProperty('weekends')
    expect(weekendsFor(config('BTCUSD 1h'), markets, 'EURUSD 1h')).toBeUndefined()
  })

  const commands = {
    signal: (market: string, weekends?: boolean) => cmd.signal(input(market, weekends)),
    backtest: (market: string, weekends?: boolean) => cmd.backtest(input(market, weekends)),
    kelly: (market: string, weekends?: boolean) => cmd.kelly(input(market, weekends), 50),
    'trading start': (market: string, weekends?: boolean) => cmd.tradingStart(input(market, weekends)),
    'trading check': (market: string, weekends?: boolean) => cmd.tradingCheck(input(market, weekends)),
    'menu add': (market: string, weekends?: boolean) => menuAddArgs(input(market, weekends), { name: 'A', description: 'B', risk: 'steady' }),
  }

  describe.each(Object.entries(commands))('with %s', (_name, command) => {
    const sent = (args: string[]) => (args.includes('--weekends') ? args[args.indexOf('--weekends') + 1] : null)

    it('says on or off where there is a choice, and nothing where there is none', () => {
      expect(sent(command('BTCUSD 1h'))).toBe('on')
      expect(sent(command('BTCUSD 1h', false))).toBe('off')
      expect(sent(command('EURUSD 1h', false))).toBeNull()
      expect(sent(command('XAUUSD 1h'))).toBeNull()
    })
  })

  it('is kept when a run is used again or offered to clients, and a run from before has none', () => {
    expect(configFromInput(input('BTCUSD 1h', false)).weekends).toBe(false)
    expect(offered(offerLink(input('BTCUSD 1h', false)).split('offer=')[1]!)?.weekends).toBe(false)
    expect(configFromInput(input('EURUSD 1h'))).not.toHaveProperty('weekends')
  })

  it('comes back with a saved setup, and one saved without a choice gets the default', () => {
    const saved = { strategy: 'sample', params: {}, rules: [] }
    const applied = (current: boolean, setup: typeof saved & { weekends?: boolean }) =>
      toInput(applySetup(config('BTCUSD 1h', current), setup, SAMPLE).config, SAMPLE, markets).weekends
    expect(applied(true, { ...saved, weekends: false })).toBe(false)
    expect(applied(false, { ...saved, weekends: true })).toBe(true)
    expect(applied(false, saved)).toBe(true)
  })

  it('publishes a run for a menu setup only when both trade the same days', () => {
    const setup = (weekends?: boolean): MenuSetup => ({
      id: 1, name: 'Coin', description: '', risk: 'bold', strategy: 'sample', market: 'BTCUSD 1h', parameters: {}, rules: [], sizing: input('BTCUSD 1h').sizing!,
      backtestId: null, withdrawn: false, createdAt: '2026-11-02T10:00:00Z', ...(weekends == null ? {} : { weekends }),
    })
    expect(ranSetup(input('BTCUSD 1h', false), setup(false), SAMPLE)).toBe(true)
    expect(ranSetup(input('BTCUSD 1h', false), setup(true), SAMPLE)).toBe(false)
    expect(ranSetup(input('BTCUSD 1h'), setup(false), SAMPLE)).toBe(false)
    // A setup of a bot from before says nothing about weekends.
    expect(ranSetup(input('BTCUSD 1h', false), setup(), SAMPLE)).toBe(true)
  })
})

describe('which markets trade at weekends', () => {
  const bot = createBot({ ticking: false, addDelayMs: 0 })
  const run = async (args: string[]): Promise<CommandResult> => {
    const result = await bot.run(args)
    return { ...result, json: result.json ?? null, command: args.join(' '), elapsedMs: 1, ok: result.exitCode === 0 }
  }

  it('is read from the bot’s market list', async () => {
    await run(cmd.marketAdd('BTCUSD', '1h'))
    const read = parseMarketList(await run(cmd.marketList()))
    expect(read.ok && read.value.map((market) => [market.symbol, market.weekends])).toEqual([
      ['BTCUSD', true],
      ['EURUSD', false],
      ['XAUUSD', false],
    ])
  })

  it('is read from the bot’s menu', async () => {
    await run(menuAddArgs(input('BTCUSD 1h', false), { name: 'Coin on weekdays', description: 'A coin', risk: 'bold' }))
    const read = parseMenu(await run(['menu', 'list', '--json']))
    expect(read.ok && read.value.find((setup) => setup.name === 'Coin on weekdays')?.weekends).toBe(false)
  })

  it('is read with the same figures as the printed table', async () => {
    const json = parseMarketList(await run(cmd.marketList()))
    const table = parseMarketList(await run(cmd.marketListText()))
    if (!json.ok || !table.ok) throw new Error('unreadable')
    expect(table.value.every((market) => market.weekends === undefined)).toBe(true)
    // The table rounds its age and prints times to the minute, which the bot's hourly and 4-hour candles open on.
    expect(json.value.map(({ symbol, interval, candles, first, newest, trading, feed }) => ({ symbol, interval, candles, first, newest, trading, feed }))).toEqual(
      table.value.map(({ symbol, interval, candles, first, newest, trading, feed }) => ({ symbol, interval, candles, first, newest, trading, feed })),
    )
    for (const [index, market] of json.value.entries()) expect(Math.abs(market.age! - table.value[index]!.age!)).toBeLessThan(120)
  })
})
