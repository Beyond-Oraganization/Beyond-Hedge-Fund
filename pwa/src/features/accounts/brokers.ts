import type { Mode } from '../../api/commands.ts'
import { INTERVALS } from '../../api/intervals.ts'
import { parsed, unreadable, type Parsed } from '../../api/parse/blocks.ts'
import type { CommandResult } from '../../api/types.ts'

/** One credential a broker needs, as the bot asks for it. */
export type CredentialField = { key: string; label: string; required: boolean; secret: boolean }

/**
 * What a broker keeps of several orders in one contract: each its own position, one for longs and one for shorts, or a single one.
 * Closing a position closes all of what it holds.
 */
export type PositionModel = 'perOrder' | 'perSide' | 'perSymbol'

/** A broker an account can be added at (`brokers --json`, Cli/Commands/BrokerCommands.cs in Beyond-Bot-Bybit). */
export type Broker = {
  /** As the bot's commands and accounts spell it. */
  name: string
  /** As people write it. */
  label: string
  /** At least one. */
  modes: Mode[]
  /** Null when the bot said something the app does not know. */
  positions: PositionModel | null
  /** What to know before typing the keys. */
  note: string
  fields: CredentialField[]
  /** Codes of the candle intervals it has; null when the bot names none the app knows. */
  intervals: string[] | null
}

/** The brokers of a bot from before `brokers`. */
export const KNOWN_BROKERS: Broker[] = [
  {
    name: 'CTrader',
    label: 'cTrader',
    modes: ['demo', 'live'],
    positions: 'perOrder',
    note: 'A cTrader Open API application (client ID and secret), an access token, and the trader account’s ID.',
    fields: [
      { key: 'CLIENT_ID', label: 'Client ID', required: true, secret: false },
      { key: 'CLIENT_SECRET', label: 'Client secret', required: true, secret: true },
      { key: 'ACCESS_TOKEN', label: 'Access token', required: true, secret: true },
      { key: 'REFRESH_TOKEN', label: 'Refresh token', required: false, secret: true },
      { key: 'ACCOUNT_ID', label: 'Account ID', required: true, secret: false },
    ],
    intervals: null,
  },
  {
    name: 'Bybit',
    label: 'Bybit',
    modes: ['demo', 'live'],
    positions: 'perSide',
    note: 'USDT perpetuals from a unified trading account, in hedge mode (Position mode: Both Sides). Demo keys come from Bybit’s Demo Trading.',
    fields: [
      { key: 'API_KEY', label: 'API key', required: true, secret: false },
      { key: 'API_SECRET', label: 'API secret', required: true, secret: true },
    ],
    intervals: null,
  },
]

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
const texts = (value: unknown) => (Array.isArray(value) ? value : []).filter((item): item is string => typeof item === 'string')
const MODES: readonly string[] = ['demo', 'live'] satisfies Mode[]
const POSITION_MODELS: readonly string[] = ['perOrder', 'perSide', 'perSymbol'] satisfies PositionModel[]

/** The brokers `brokers --json` lists. One without a name, or with no mode the app knows, is left out: no account could be added there. */
export function parseBrokers(result: CommandResult): Parsed<Broker[]> {
  if (!Array.isArray(result.json)) return unreadable('No list of brokers in the answer.')
  return parsed(
    result.json.filter(isObject).flatMap((broker) => {
      const name = text(broker.name)
      const modes = texts(broker.modes).map((mode) => mode.toLowerCase()).filter((mode): mode is Mode => MODES.includes(mode))
      if (!name || !modes.length) return []
      const positions = text(broker.positions)
      const intervals = texts(broker.intervals).filter((code) => INTERVALS.some((interval) => interval.code === code))
      return [
        {
          name,
          label: text(broker.label) ?? name,
          modes,
          positions: positions && POSITION_MODELS.includes(positions) ? (positions as PositionModel) : null,
          // The bot writes a typewriter's apostrophe, the app a printer's.
          note: (text(broker.note) ?? '').replaceAll("'", '’'),
          fields: (Array.isArray(broker.fields) ? broker.fields : []).filter(isObject).flatMap((field) => {
            const key = text(field.key)
            return key ? [{ key, label: text(field.label) ?? key, required: field.required !== false, secret: field.secret !== false }] : []
          }),
          intervals: intervals.length ? intervals : null,
        },
      ]
    }),
  )
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The broker the bot means by `name`, which is its name in accounts and its label in a session. */
export const findBroker = (name: string, brokers: Broker[]): Broker | null => brokers.find((broker) => same(broker.name, name) || same(broker.label, name)) ?? null

/** The broker as people write it (cTrader, Bybit); one that is not in `brokers` keeps its own name. */
export const brokerLabel = (name: string, brokers: Broker[] = KNOWN_BROKERS) => findBroker(name, brokers)?.label ?? name

/**
 * What a form calls a broker's field: with the broker, because two exchanges both ask for an API_KEY, and a key typed for one must
 * never be sent to the other. Letters, digits and underscores only: react-hook-form reads a dot as a path.
 */
export const fieldName = (broker: Broker, key: string) => `${broker.name}_${key}`.replace(/\W/g, '_')

/** The filled-in fields of a broker's form, as `--credential KEY=VALUE` pairs; empty ones are left out. */
export const credentialsOf = (broker: Broker, values: Record<string, string | undefined>): [string, string][] =>
  broker.fields.map(({ key }) => [key, (values[fieldName(broker, key)] ?? '').trim()] as [string, string]).filter(([, value]) => value)
