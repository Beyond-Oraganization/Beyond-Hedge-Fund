// The mock bot's brokers (Infrastructure/Brokers/BrokerCatalog.cs, `brokers --json` in Beyond-Bot-Bybit): where an account can be added,
// with the fields each asks for. A client gets those the fund offers clients; Sample Exchange, a made-up exchange without practice
// accounts, is for staff and the owner. `opens`: what a new account there begins with, in this mock only.

const field = (key, label, { secret = false, required = true } = {}) => ({ key, label, required, secret })
const API_KEYS = [field('API_KEY', 'API key'), field('API_SECRET', 'API secret', { secret: true })]

const BROKERS = [
  {
    name: 'CTrader', label: 'cTrader', family: 'traditional', modes: ['Demo', 'Live'], positions: 'perOrder', setsLeverage: false,
    note: "A cTrader Open API application (client ID and secret), an access token, and the trader account's ID.",
    fields: [
      field('CLIENT_ID', 'Client ID'), field('CLIENT_SECRET', 'Client secret', { secret: true }), field('ACCESS_TOKEN', 'Access token', { secret: true }),
      field('REFRESH_TOKEN', 'Refresh token', { secret: true, required: false }), field('ACCOUNT_ID', 'Account ID'),
    ],
    offeredToClients: true, opens: { accountId: 5012345, balance: 10000, currency: 'EUR', leverage: 30 },
  },
  {
    name: 'Bybit', label: 'Bybit', family: 'cryptoExchange', modes: ['Demo', 'Live'], positions: 'perSide', setsLeverage: true,
    note: "USDT perpetuals from a unified trading account, in hedge mode (Position mode: Both Sides). Demo keys come from Bybit's Demo Trading.",
    fields: API_KEYS,
    offeredToClients: true, opens: { accountId: 24017000, balance: 5000, currency: 'USDT', leverage: 10 },
  },
  {
    name: 'SampleExchange', label: 'Sample Exchange', family: 'cryptoExchange', modes: ['Live'], positions: 'perSymbol', setsLeverage: true,
    note: 'A made-up exchange, for tests and development.',
    fields: API_KEYS, intervals: ['1m', '5m', '15m', '1h', '4h', '1d'],
    offeredToClients: false, opens: { accountId: 7001000, balance: 2000, currency: 'USD', leverage: 5 },
  },
]

const same = (a, b) => a.toLowerCase() === b.toLowerCase()
/** The broker of that name in any spelling, by its name or its label; throws the real bot's words for one it does not know. */
export function brokerNamed(name) {
  const broker = BROKERS.find((one) => same(one.name, name.trim()) || same(one.label, name.trim()))
  if (!broker) throw new Error(`Unknown broker '${name}'. Use one of: ${BROKERS.map((one) => one.name).join(', ')}.`)
  return broker
}

/** The mode an account is asked for in ('demo', 'Live'), as the bot writes it; throws for one the broker does not have. */
export function modeAt(broker, asked) {
  const mode = same(asked, 'live') ? 'Live' : 'Demo'
  if (!broker.modes.includes(mode)) throw new Error(`${broker.label} has no ${mode} accounts: only Live, which trades real money. Add it with --mode live --confirm-live.`)
  return mode
}

/** Whether `person` may add an account there: a client only where the fund offers it to clients. */
export const isOffered = (broker, person) => broker.offeredToClients || person?.role !== 'client'

/** The first broker that asks for the field, for the refusal of a key that is another broker's. */
export const brokerAsking = (key) => BROKERS.find((one) => one.fields.some((asked) => asked.key === key))

/** `brokers [--json]`. */
export function brokers(args, person) {
  const list = BROKERS.filter((one) => isOffered(one, person)).map((one) => {
    const shown = { ...one }
    delete shown.offeredToClients
    delete shown.opens
    return shown
  })
  const text = list.map((one) => `${one.label}: ${one.modes.join(', ')}`).join('\n')
  const asJson = args.includes('--json')
  return { exitCode: 0, output: asJson ? JSON.stringify(list, null, 2) : text, blocks: [{ type: 'text', text }], error: null, json: asJson ? list : null }
}
