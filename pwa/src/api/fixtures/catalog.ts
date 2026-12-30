import type { SizingCatalog, StrategyDefinition } from '../parse/strategies.ts'

/** Catalog entries for tests: the bot's own strategy, one the app has never heard of, and one from before rules. */

/** How the bot sizes positions (Sizing/SizingMethods.cs), the same for every strategy. */
export const SIZING: SizingCatalog = {
  default: 'percent:50',
  syntax: 'percent:N | fixed:AMOUNT | kelly[:N]',
  methods: [
    { name: 'percent', title: 'Percentage of the balance', description: 'Each position is worth this percent of the balance when it opens.', value: { name: 'percent', default: 50, min: 0.01, max: 100, meaning: 'Percent of the balance each position is worth' } },
    { name: 'fixed', title: 'Fixed amount', description: "Each position is worth this amount of the account's currency when it opens, whatever the balance.", value: { name: 'amount', default: 100, min: 0.01, max: 1000000000, meaning: "Amount each position is worth, in the account's currency" } },
    { name: 'kelly', title: 'Kelly criterion', description: 'Each position is worth the Kelly percent of the balance, from a backtest of the same setup.', value: { name: 'share', default: 100, min: 1, max: 100, meaning: 'Percent of the Kelly percent to use' } },
  ],
}

export const SAMPLE: StrategyDefinition = {
  name: 'sample',
  title: 'Sample bands',
  description: 'Bands around the EMA.',
  defaultMarket: { symbol: 'XAUUSD', interval: '1h' },
  parameters: [
    { name: 'length', default: 23, min: 1, max: 500, meaning: 'Lookback', whole: true },
    { name: 'spread', default: 1, min: 1, max: 20, meaning: 'Spacing', whole: true },
    { name: 'lines', default: 2, min: 1, max: 10, meaning: 'Bands', whole: true },
  ],
  rules: { defaults: ['open long on cross up below 1', 'close long on cross down below 1'], syntax: 'open|close long|short on cross up|down below|above N' },
  sizing: SIZING,
}

/** A strategy the app has never heard of, with a decimal parameter and another kind of condition. */
export const MOMENTUM: StrategyDefinition = {
  name: 'momentum',
  title: 'Momentum',
  description: 'Rides a price above its average.',
  defaultMarket: null,
  parameters: [{ name: 'threshold', default: 0.5, min: 0.1, max: 5, meaning: 'Percent above the average', whole: false }],
  rules: { defaults: ['open long on above ema 20 for 3 candles'], syntax: 'open|close long|short on above|below ema N for N candles' },
  sizing: SIZING,
}

/** One with a stop, so the bot also offers to size it by what a position loses there. */
export const STOPPED: StrategyDefinition = {
  ...SAMPLE,
  name: 'stopped',
  title: 'Sample with a stop',
  sizing: {
    ...SIZING,
    syntax: `${SIZING.syntax} | risk:AMOUNT`,
    methods: [
      ...SIZING.methods,
      { name: 'risk', title: 'Loss at the stop', description: "Each position is as large as loses this amount of the account's currency at the strategy's stop.", value: { name: 'amount', default: 100, min: 0.01, max: 1000000000, meaning: "Amount each position loses at its stop, in the account's currency" } },
    ],
  },
}

/** One that trades two symbols against each other: made up like the others, and its logic is its code, so it has no rules. */
export const PAIR: StrategyDefinition = { ...SAMPLE, name: 'two', title: 'Sample of two', against: 'XAGUSD', rules: null }

/** A strategy of a bot from before rules. */
export const LEGACY: StrategyDefinition = { ...SAMPLE, name: 'old', rules: null, sizing: null, parameters: [...SAMPLE.parameters, { name: 'trigger', default: 1, min: 1, max: 10, meaning: 'Band', whole: true }] }

