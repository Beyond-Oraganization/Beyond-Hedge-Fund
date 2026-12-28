// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { filterSentences, mockSentences, SERVER } from './sentences.mjs'

const said = (file, pattern, gaps = [], more = {}) => ({ file, pattern, gaps, piece: false, ...more })
const patterns = (list) => list.map((p) => p.pattern)
const filter = (all, secrets = []) => filterSentences(all, { secrets, mock: [] })

describe('the bot’s list, filtered for a public app', () => {
  it('takes what people meet, and says who can meet it', () => {
    const { list } = filter([
      said('Trading/TradingEvents.cs', 'The trade was closed.'),
      said('Cli/Commands/SweepCommand.cs', 'The sweep is done.'),
      said('Cli/Commands/MarketCommands.cs', 'The market is added.'),
    ])
    expect(list.map((p) => [p.pattern, p.reader])).toEqual([['The market is added.', 'staff'], ['The sweep is done.', 'backtest'], ['The trade was closed.', 'client']])
  })

  it.each(['Strategies/Sample.cs', 'Tui/Screen.cs', 'Native/Host.cs', 'Fund/Signals/SignalTexts.cs', 'Fund/Telegram/TelegramTexts.cs', 'Fund/Telegram/Messages.cs', 'Fund/Telegram/ChatNumbers.cs', 'Fund/Alerts/AlertTexts.cs', 'Fund/Alerts/OutsideCheck.cs', 'StrategyLink/StrategyProcesses.cs'])(
    'never takes %s',
    (file) => expect(filter([said(file, 'This one stays with the bot.')]).list).toEqual([]),
  )

  it('refuses what holds a rule or has no word to translate, from the simulated bot too', () => {
    const unfit = ['EMA + ATR', 'EMA − ATR', '{0} UTC → {1} UTC', 'Give your own with --rule, as often as needed.', 'For example: open long on cross up below 1.']
    const fit = ['At (UTC)', 'Cross-validation used {0} parts.']
    const bot = unfit.concat(fit).map((text) => said('Fund/A.cs', text))
    const mock = unfit.map((pattern) => ({ pattern, gaps: [], reader: 'client' }))
    expect(patterns(filterSentences(bot, { secrets: [], mock }).list)).toEqual(fit)
  })

  it('leaves the rest of StrategyLink to staff', () => {
    expect(filter([said('StrategyLink/Link.cs', 'The link is closed now.')]).list[0].reader).toBe('staff')
  })

  it('leaves out what speaks of the server', () => {
    const server = ['Set BEYONDBOT_SOMETHING on the server.', 'It lies in /var/lib/something on the server.', 'See: systemctl status something.', 'BeyondBot.Trader']
    expect(patterns(filter([...server, 'The command is too long.'].map((text) => said('Api/CommandRunner.cs', text))).list)).toEqual(['The command is too long.'])
  })

  it('leaves out how the server is looked after: its copies, its keys, its logs', () => {
    const inside = [
      'The nightly copy did not come.',
      'The database has no copy yet.',
      'The newest copy is from {0}.',
      'Bring it back from the copy of the keys.',
      'The stored secret is too short.',
      'The log file has the details.',
      'The service’s log says why.',
      'Look for the reason, as the README says.',
      'Message {{Id}} was sent: {{Result}}',
      'Look how BybitBroker sends it.',
      'Update it. Deploy a newer service.',
      'The runbook says what to do.',
    ]
    const met = ['The broker did not carry out the order.', "Pass 'scenarios': {{'method', 'seed'}}."]
    expect(patterns(filter([...inside, ...met].map((text) => said('Fund/A.cs', text))).list)).toEqual(met.toSorted())
  })

  it('leaves out what only a terminal shows', () => {
    expect(filter([said('Fund/A.cs', '[grey]Nothing is stored yet.[/]'), said('Fund/A.cs', 'Start it unattended with: beyondbot run sample')]).list).toEqual([])
  })

  it('leaves out pieces, and what is no sentence', () => {
    expect(filter([said('Fund/A.cs', 'and then some', [], { piece: true }), said('Fund/A.cs', 'trading start <SETUP>'), said('Fund/A.cs', 'quote')]).list).toEqual([])
  })

  it('stops at a folder nobody has decided about, and writes nothing', () => {
    expect(() => filter([said('Brand/New.cs', 'A new folder speaks.')])).toThrow('Brand/New.cs')
  })

  it('stops when a strategy’s name shows up, even among the words of a gap', () => {
    const gap = { closed: false, words: [{ pattern: 'by Made-Up Name', gaps: [] }] }
    expect(() => filter([said('Fund/A.cs', 'Started {0} just now.', [gap])], ['made-up name'])).toThrow('strategy')
  })

  it('keeps the words the bot puts into a gap, and drops those of the server', () => {
    const gap = { format: '0.00', closed: true, words: [{ pattern: '{0} positions', gaps: [{ words: [], closed: false }] }, { pattern: 'the /etc/ file', gaps: [] }] }
    expect(filter([said('Fund/A.cs', 'Room for {0} at once.', [gap])]).list[0].gaps).toEqual([{ format: '0.00', closed: true, words: [{ pattern: '{0} positions', gaps: [null] }] }])
  })

  it('adds the demo’s own sentences, but never over the bot’s', () => {
    const { list } = filterSentences([said('Fund/A.cs', 'The trade was closed.')], {
      secrets: [],
      mock: mockSentences('mock-bot/demo.mjs', "const a = `The demo does not trade ${x}.`; const b = 'The trade was closed.'; const c = 'market add'; const d = 'Set BEYONDBOT_X first, please.'"),
    })
    expect(list.map((p) => [p.pattern, p.gaps, p.reader])).toEqual([['The demo does not trade {0}.', [null], 'client'], ['The trade was closed.', [], 'client']])
  })
})

// What comes from the private bot. (The app's own sentences are public where the code says them.) The names of strategies are
// secret, so only `npm run sentences`, which reads them from the bot's folder, can look for those.
it('the list copied from the bot speaks of no server', () => {
  expect(readFileSync(new URL('../src/language/bot-sentences.json', import.meta.url), 'utf8').split('\n').filter((line) => SERVER.test(line))).toEqual([])
})
