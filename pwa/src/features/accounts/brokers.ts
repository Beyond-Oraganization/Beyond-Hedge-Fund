import type { Broker } from '../../api/commands.ts'

/** One credential a broker needs, as the bot asks for it. */
export type CredentialField = { key: string; label: string; required: boolean; secret: boolean }

/** The credential fields of each broker (Brokers/BrokerFactory.cs). */
export const FIELDS: Record<Broker, CredentialField[]> = {
  CTrader: [
    { key: 'CLIENT_ID', label: 'Client ID', required: true, secret: false },
    { key: 'CLIENT_SECRET', label: 'Client secret', required: true, secret: true },
    { key: 'ACCESS_TOKEN', label: 'Access token', required: true, secret: true },
    { key: 'REFRESH_TOKEN', label: 'Refresh token', required: false, secret: true },
    { key: 'ACCOUNT_ID', label: 'Account ID', required: true, secret: false },
  ],
  Bybit: [
    { key: 'API_KEY', label: 'API key', required: true, secret: false },
    { key: 'API_SECRET', label: 'API secret', required: true, secret: true },
  ],
}

export const BROKER_NOTE: Record<Broker, string> = {
  CTrader: 'A cTrader Open API application (client ID and secret), an access token, and the trader account’s ID.',
  Bybit: 'USDT perpetuals from a unified trading account, in hedge mode (Position mode: Both Sides). Demo keys come from Bybit’s Demo Trading.',
}

/** The broker an account trades through, from the bot's name for it. */
export const brokerOf = (name: string | undefined): Broker => (name?.toLowerCase() === 'bybit' ? 'Bybit' : 'CTrader')

/** The broker as people write it: cTrader, Bybit. */
export const brokerLabel = (broker: string) => (broker.toLowerCase() === 'bybit' ? 'Bybit' : 'cTrader')

/** The filled-in fields of a broker's form, as `--credential KEY=VALUE` pairs; empty ones are left out. */
export const credentialsOf = (broker: Broker, values: Record<string, string | undefined>): [string, string][] =>
  FIELDS[broker].map((field) => [field.key, (values[field.key] ?? '').trim()] as [string, string]).filter(([, value]) => value)
