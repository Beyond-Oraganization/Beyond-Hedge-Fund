import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { MarketRow } from '../api/parse/markets.ts'
import type { StrategyDefinition } from '../api/parse/strategies.ts'
import { SAMPLE, LEGACY, MOMENTUM } from '../api/fixtures/catalog.ts'
import { initialConfig, toInput, validateConfig, type StrategyConfig } from '../strategy/config.ts'
import { StrategyForm } from './StrategyForm.tsx'

afterEach(cleanup)

const markets: MarketRow[] = [{ symbol: 'XAUUSD', interval: '1h', candles: 1, first: null, newest: null, age: null, trading: false }]

/** The form as a screen uses it: it owns the config and shows the errors of what is typed. */
function Harness({ definitions, seen }: { definitions: StrategyDefinition[]; seen: StrategyConfig[] }) {
  const [config, setConfig] = useState(() => initialConfig(definitions, markets)!)
  const definition = definitions.find((d) => d.name === config.strategy)
  return (
    <StrategyForm
      definitions={definitions}
      markets={markets}
      config={config}
      errors={validateConfig(config, definition)}
      onChange={(next) => {
        seen.push(next)
        setConfig(next)
      }}
    />
  )
}
const setup = (definitions: StrategyDefinition[]) => {
  const seen: StrategyConfig[] = []
  render(<Harness definitions={definitions} seen={seen} />)
  return { seen, last: () => seen.at(-1)!, rule: (n: number) => screen.getByRole('group', { name: `Rule ${n}` }) }
}

describe('the rule editor', () => {
  it('builds each rule from the strategy’s syntax: a menu per choice, a field per number', () => {
    const { rule } = setup([SAMPLE])
    const first = rule(1)
    expect(within(first).getByRole('combobox', { name: 'Rule 1: open or close' })).toHaveValue('open')
    expect(within(first).getByRole('combobox', { name: 'Rule 1: long or short' })).toHaveValue('long')
    expect(within(first).getByRole('combobox', { name: 'Rule 1: up or down' })).toHaveValue('up')
    expect(within(first).getByRole('combobox', { name: 'Rule 1: below or above' })).toHaveValue('below')
    expect(within(first).getByRole('spinbutton', { name: 'Rule 1: number after below or above' })).toHaveValue(1)
    expect(rule(2)).toBeInTheDocument()
  })

  it('works the same for a strategy the app has never heard of', async () => {
    const { rule, last } = setup([MOMENTUM])
    const first = rule(1)
    await userEvent.selectOptions(within(first).getByRole('combobox', { name: 'Rule 1: above or below' }), 'below')
    await userEvent.selectOptions(within(first).getByRole('combobox', { name: 'Rule 1: long or short' }), 'short')
    const [average, candles] = within(first).getAllByRole('spinbutton')
    await userEvent.clear(candles!)
    await userEvent.type(candles!, '5')
    expect(last().rules).toEqual(['open short on below ema 20 for 5 candles'])
    expect(average).toHaveValue(20)
    expect(screen.getByLabelText('threshold')).toHaveValue('0.5')
  })

  it('keeps the controls while a number is half typed, and says what is missing', async () => {
    const { rule } = setup([SAMPLE])
    const number = within(rule(1)).getByRole('spinbutton')
    await userEvent.clear(number)
    expect(within(rule(1)).getByRole('spinbutton')).toHaveFocus()
    expect(screen.getByText('Write it as: open|close long|short on cross up|down below|above N.')).toBeInTheDocument()
  })

  it('adds, moves and removes rules, keeping their order', async () => {
    const { last } = setup([SAMPLE])
    await userEvent.click(screen.getByRole('button', { name: 'Add a rule' }))
    expect(last().rules).toEqual(['open long on cross up below 1', 'close long on cross down below 1', 'open long on cross up below 1'])
    await userEvent.click(screen.getByRole('button', { name: 'Move rule 2 up' }))
    expect(last().rules[0]).toBe('close long on cross down below 1')
    await userEvent.click(screen.getByRole('button', { name: 'Remove rule 3' }))
    expect(last().rules).toEqual(['close long on cross down below 1', 'open long on cross up below 1'])
    expect(screen.getByRole('button', { name: 'Move rule 1 up' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Reset the rules to the defaults' }))
    expect(last().rules).toEqual(SAMPLE.rules!.defaults)
  })

  it('writes any rule as text, and offers the controls again once the text fits', async () => {
    const { last } = setup([SAMPLE])
    await userEvent.click(screen.getAllByRole('button', { name: 'Write it as text' })[0]!)
    const text = screen.getByRole('textbox', { name: 'Rule 1' })
    await userEvent.clear(text)
    await userEvent.type(text, 'open short on cross down above')
    expect(screen.getByRole('button', { name: 'Fix the text to choose it from the lists' })).toBeDisabled()
    await userEvent.type(text, ' 2')
    expect(last().rules[0]).toBe('open short on cross down above 2')
    await userEvent.click(screen.getByRole('button', { name: 'Choose from the lists' }))
    expect(within(screen.getByRole('group', { name: 'Rule 1' })).getByRole('combobox', { name: 'Rule 1: below or above' })).toHaveValue('above')
  })

  it('edits rules as text when the syntax cannot be built', () => {
    setup([{ ...SAMPLE, rules: { defaults: ['open long on something new'], syntax: 'open|close long|short on CONDITION' } }])
    expect(screen.getByRole('textbox', { name: 'Rule 1' })).toHaveValue('open long on something new')
    expect(screen.queryByRole('button', { name: 'Write it as text' })).toBeNull()
  })

  it('shows no rules for a bot from before rules', () => {
    setup([LEGACY])
    expect(screen.queryByRole('group', { name: 'Rules' })).toBeNull()
    expect(screen.getByLabelText('trigger')).toHaveValue(1)
  })
})

describe('the strategy and its parameters', () => {
  it('switching strategy brings its parameters and rules', async () => {
    const { last } = setup([SAMPLE, MOMENTUM])
    await userEvent.selectOptions(screen.getByLabelText('Strategy'), 'momentum')
    expect(last()).toMatchObject({ strategy: 'momentum', params: { threshold: '0.5' }, rules: MOMENTUM.rules!.defaults })
    expect(screen.queryByLabelText('length')).toBeNull()
  })

  it('shows a parameter’s range error from the catalog', async () => {
    setup([SAMPLE])
    const length = screen.getByLabelText('length')
    await userEvent.clear(length)
    await userEvent.type(length, '900')
    expect(screen.getByText('length must be between 1 and 500.')).toBeInTheDocument()
  })
})

describe('saved setups', () => {
  it('saves a setup and applies it again, keeping the market', async () => {
    const { last } = setup([SAMPLE])
    await userEvent.click(screen.getByText('Saved setups'))
    await userEvent.click(screen.getAllByRole('button', { name: 'Write it as text' })[0]!)
    const text = screen.getByRole('textbox', { name: 'Rule 1' })
    await userEvent.clear(text)
    await userEvent.type(text, 'open short on cross down above 1')
    await userEvent.type(screen.getByLabelText('Save this setup as'), 'Short the top')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reset the rules to the defaults' }))
    expect(last().rules[0]).toBe('open long on cross up below 1')
    await userEvent.selectOptions(screen.getByLabelText('Setup'), 'Short the top')
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(last()).toMatchObject({ market: 'XAUUSD 1h', rules: ['open short on cross down above 1', 'close long on cross down below 1'] })
  })
})

describe('the position sizing', () => {
  it('offers the bot’s methods, each with its own value and range, and keeps it across strategies', async () => {
    const { last } = setup([SAMPLE, MOMENTUM])
    const method = screen.getByRole('combobox', { name: 'Position sizing' })
    expect(method).toHaveValue('percent')
    expect(screen.getByLabelText('Percent of the balance each position is worth')).toHaveValue('50')

    await userEvent.selectOptions(method, 'kelly')
    const share = screen.getByLabelText('Percent of the Kelly percent to use')
    expect(share).toHaveValue('100')
    await userEvent.clear(share)
    await userEvent.type(share, '50')
    expect(last().sizing).toEqual({ method: 'kelly', value: '50' })

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Strategy/ }), 'momentum')
    expect(last().sizing).toEqual({ method: 'kelly', value: '50' })
  })

  it('says when a value is out of range', async () => {
    setup([SAMPLE])
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Position sizing' }), 'fixed')
    const amount = screen.getByLabelText("Amount each position is worth, in the account's currency")
    await userEvent.clear(amount)
    await userEvent.type(amount, '0')
    expect(screen.getByText('amount must be between 0.01 and 1000000000.')).toBeInTheDocument()
  })

  it('shows the amount it understood, or asks, when the sizing is an amount of money', async () => {
    const { last } = setup([SAMPLE])
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Position sizing' }), 'fixed')
    const amount = screen.getByLabelText("Amount each position is worth, in the account's currency")
    await userEvent.clear(amount)
    await userEvent.type(amount, '1000,50')
    expect(amount).toHaveAccessibleDescription(/^= 1,000\.50 /)
    expect(toInput(last(), SAMPLE, markets).sizing).toBe('fixed:1000.5')
  })

  it('says how a percent or a parameter with a decimal comma was read', async () => {
    setup([MOMENTUM])
    const percent = screen.getByLabelText('Percent of the balance each position is worth')
    await userEvent.clear(percent)
    await userEvent.type(percent, '12,5')
    expect(percent).toHaveAccessibleDescription(/^= 12\.5 /)
    const threshold = screen.getByLabelText('threshold')
    await userEvent.clear(threshold)
    await userEvent.type(threshold, '1.000')
    expect(threshold).toHaveAccessibleDescription(/^= 1 /)
  })

  it('is not offered by a bot from before sizing', () => {
    setup([LEGACY])
    expect(screen.queryByRole('combobox', { name: 'Position sizing' })).not.toBeInTheDocument()
  })
})

describe('the market picker', () => {
  const options = (rows: MarketRow[]) => {
    const config = initialConfig([SAMPLE], rows)!
    render(<StrategyForm definitions={[SAMPLE]} markets={rows} config={config} errors={{}} onChange={() => {}} />)
    return within(screen.getByLabelText('Market')).getAllByRole('option').map((option) => option.textContent)
  }
  const row = (symbol: string, feed?: string): MarketRow => ({ ...markets[0]!, symbol, ...(feed ? { feed } : {}) })

  it('says whose candles each market is once they come from more than one broker', () => {
    expect(options([row('XAUUSD', 'cTrader'), row('BTCUSDT', 'Bybit')])).toEqual(['XAUUSD 1h (cTrader)', 'BTCUSDT 1h (Bybit)'])
  })

  it('and leaves it out for one broker’s, or a bot that does not say', () => {
    expect(options([row('XAUUSD', 'cTrader'), row('EURUSD')])).toEqual(['XAUUSD 1h', 'EURUSD 1h'])
  })
})

describe('the weekend switch', () => {
  const row = (symbol: string, weekends?: boolean): MarketRow => ({
    symbol, interval: '1h', candles: 1, first: null, newest: null, age: null, trading: false, ...(weekends == null ? {} : { weekends }),
  })
  const listed = [row('BTCUSD', true), row('EURUSD', false), row('XAUUSD')]
  const off = 'Open positions stay open from Friday to Monday.'

  function Form({ start, also, seen }: { start: string; also?: string[]; seen: StrategyConfig[] }) {
    const [config, setConfig] = useState(() => ({ ...initialConfig([SAMPLE], listed, {})!, market: start }))
    return (
      <StrategyForm
        definitions={[SAMPLE]}
        markets={listed}
        also={also}
        config={config}
        errors={{}}
        onChange={(next) => {
          seen.push(next)
          setConfig(next)
        }}
      />
    )
  }
  const show = (start: string, also?: string[]) => {
    const seen: StrategyConfig[] = []
    render(<Form start={start} also={also} seen={seen} />)
    return { last: () => seen.at(-1)!, toggle: () => screen.queryByRole('switch', { name: 'Also at weekends' }) }
  }

  it('stays with a saved setup, as the switch showed it', async () => {
    const { toggle } = show('BTCUSD 1h')
    const save = async (name: string) => {
      await userEvent.type(screen.getByLabelText('Save this setup as'), name)
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    }
    const apply = async (name: string) => {
      await userEvent.selectOptions(screen.getByLabelText('Setup'), name)
      await userEvent.click(screen.getByRole('button', { name: 'Apply' }))
    }
    await userEvent.click(screen.getByText('Saved setups'))
    await save('All week')
    await userEvent.click(toggle()!)
    await save('Weekdays')

    await apply('All week')
    expect(toggle()).toBeChecked()
    await apply('Weekdays')
    expect(toggle()).not.toBeChecked()
  })

  it('is on as the form opens, and says what turning it off means', async () => {
    const { toggle, last } = show('BTCUSD 1h')
    expect(toggle()).toBeChecked()
    expect(screen.queryByText(off)).not.toBeInTheDocument()

    await userEvent.click(toggle()!)

    expect(toggle()).not.toBeChecked()
    expect(screen.getByText(off)).toBeInTheDocument()
    expect(toggle()).toHaveAccessibleDescription(off)
    expect(toInput(last(), SAMPLE, listed).weekends).toBe(false)
  })

  it('is not there for a market that is closed at weekends, or with a bot that does not say', async () => {
    const { toggle } = show('EURUSD 1h')
    expect(toggle()).not.toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Market'), 'XAUUSD 1h')
    expect(toggle()).not.toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Market'), 'BTCUSD 1h')
    expect(toggle()).toBeInTheDocument()
  })

  it('keeps the choice while another market is picked', async () => {
    const { toggle } = show('BTCUSD 1h')
    await userEvent.click(toggle()!)

    await userEvent.selectOptions(screen.getByLabelText('Market'), 'EURUSD 1h')
    await userEvent.selectOptions(screen.getByLabelText('Market'), 'BTCUSD 1h')

    expect(toggle()).not.toBeChecked()
  })

  it('is offered when any market the same setup also runs on trades at weekends', () => {
    expect(show('EURUSD 1h', ['BTCUSD 1h']).toggle()).toBeInTheDocument()
  })
})
