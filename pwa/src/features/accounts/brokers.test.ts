import { describe, expect, it } from 'vitest'
import { brokers } from '../../../mock-bot/brokers.mjs'
import type { CommandResult } from '../../api/types.ts'
import { brokerLabel, credentialsOf, fieldName, findBroker, KNOWN_BROKERS, parseBrokers } from './brokers.ts'

const answer = (json: unknown): CommandResult => ({ command: 'brokers', exitCode: 0, ok: true, elapsedMs: 1, output: '', blocks: [], error: null, json })
const read = (json: unknown) => {
  const list = parseBrokers(answer(json))
  if (!list.ok) throw new Error(list.reason)
  return list.value
}
/** A broker as the bot lists it (`brokers --json`). */
const harbor = { name: 'Harbor', label: 'Harbor', family: 'traditional', modes: ['Demo'], positions: 'perOrder', setsLeverage: false, note: '', fields: [] }

describe('the bot’s list of brokers', () => {
  it('reads each broker as a form needs it', () => {
    expect(read(brokers(['brokers', '--json'], null).json).at(-1)).toEqual({
      name: 'SampleExchange',
      label: 'Sample Exchange',
      modes: ['live'],
      positions: 'perSymbol',
      note: 'A made-up exchange, for tests and development.',
      fields: [
        { key: 'API_KEY', label: 'API key', required: true, secret: false },
        { key: 'API_SECRET', label: 'API secret', required: true, secret: true },
      ],
      intervals: ['1m', '5m', '15m', '1h', '4h', '1d'],
    })
  })

  it('says the same of cTrader and Bybit as the app knows by itself, for a bot from before the list', () => {
    expect(read(brokers(['brokers', '--json'], { login: 'carol', role: 'client' }).json)).toEqual(KNOWN_BROKERS)
  })

  it('leaves out what the app cannot offer: a broker without a name, or without a mode it knows', () => {
    expect(read([{ ...harbor, name: undefined }, { ...harbor, modes: ['Paper'] }, null, { ...harbor, modes: ['Paper', 'Live'] }]).map((broker) => broker.modes)).toEqual([['live']])
  })

  it('does not guess how a broker keeps positions, nor its intervals', () => {
    expect(read([{ ...harbor, positions: 'perMoon', intervals: [] }])[0]).toMatchObject({ positions: null, intervals: null })
    expect(read([{ ...harbor, intervals: ['7m', '1h'] }, { ...harbor, intervals: ['7m'] }]).map((broker) => broker.intervals)).toEqual([['1h'], null])
  })

  it('takes a field for a secret, and for a required one, unless the bot says otherwise', () => {
    expect(read([{ ...harbor, fields: [{ key: 'PASSPHRASE' }, { label: 'No key' }] }])[0]!.fields).toEqual([{ key: 'PASSPHRASE', label: 'PASSPHRASE', required: true, secret: true }])
  })

  it('is unreadable when it is no list', () => {
    expect(parseBrokers(answer({ brokers: [] })).ok).toBe(false)
  })
})

describe('a broker’s name', () => {
  it('is written as people write it, whatever way the bot spells it', () => {
    expect(['CTrader', 'ctrader', 'cTrader', 'BYBIT'].map((name) => brokerLabel(name))).toEqual(['cTrader', 'cTrader', 'cTrader', 'Bybit'])
  })

  it('stays its own for one the app does not know', () => {
    expect(brokerLabel('Harbor')).toBe('Harbor')
  })

  it('is the bot’s label where its list is at hand', () => {
    const list = read([{ ...harbor, label: 'Harbor & Sons' }])
    expect(brokerLabel('harbor', list)).toBe('Harbor & Sons')
    expect(findBroker('Harbor & Sons', list)?.name).toBe('Harbor')
  })
})

describe('the keys typed into a form', () => {
  const [ctrader, bybit] = KNOWN_BROKERS as [(typeof KNOWN_BROKERS)[number], (typeof KNOWN_BROKERS)[number]]

  it('are sent trimmed, without the empty ones', () => {
    const typed = { [fieldName(ctrader, 'CLIENT_ID')]: ' 12 ', [fieldName(ctrader, 'REFRESH_TOKEN')]: '  ', [fieldName(ctrader, 'ACCOUNT_ID')]: '7' }
    expect(credentialsOf(ctrader, typed)).toEqual([['CLIENT_ID', '12'], ['ACCOUNT_ID', '7']])
  })

  it('are never those typed for another broker that asks for the same field', () => {
    const other = { ...bybit, name: 'Sample.Exchange' }
    expect(credentialsOf(other, { [fieldName(bybit, 'API_KEY')]: 'bybit-key' })).toEqual([])
    // react-hook-form reads a dot or a bracket in a name as a path into the values.
    expect(fieldName(other, 'API_KEY')).toMatch(/^\w+$/)
  })
})
