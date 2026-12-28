import { useCommand } from '../../api/bot.ts'
import { cmd } from '../../api/commands.ts'
import { parsed, unreadable, type Parsed } from '../../api/parse/blocks.ts'
import type { CommandFailure } from '../../api/client.ts'
import type { CommandResult } from '../../api/types.ts'
import { isUnknownCommand } from '../../api/client.ts'

/**
 * Whose candles an account's strategies read (`data-source list --json`, Trading/DataSources.cs; ADR 0011 in Beyond-Bot-Bybit):
 * its own broker's, or another managed account's (`from`), whose signals it trades on its own symbols. A broker is null while
 * its account is not open. `sessionsOnAnotherSource` still read what was set when they started.
 */
export type DataSource = {
  login: string
  broker: string | null
  from: string | null
  fromBroker: string | null
  links: { data: string; traded: string }[]
  sessionsOnAnotherSource: string[]
}

/** A symbol an account's broker trades (`market symbols --json`, bot 2.13.0): its instrument reads the same at every broker. */
export type BrokerSymbol = { symbol: string; instrument: string; kind: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const str = (value: unknown) => (typeof value === 'string' ? value : null)

export function parseDataSources(result: CommandResult): Parsed<DataSource[]> {
  if (!Array.isArray(result.json)) return unreadable('No list of data sources in the answer.')
  return parsed(
    result.json.filter(isObject).flatMap((s) =>
      typeof s.login === 'string'
        ? [
            {
              login: s.login,
              broker: str(s.broker),
              from: str(s.from),
              fromBroker: str(s.fromBroker),
              links: (Array.isArray(s.links) ? s.links : []).filter(isObject).flatMap((link) => (typeof link.data === 'string' && typeof link.traded === 'string' ? [{ data: link.data, traded: link.traded }] : [])),
              sessionsOnAnotherSource: (Array.isArray(s.sessionsOnAnotherSource) ? s.sessionsOnAnotherSource : []).filter((name): name is string => typeof name === 'string'),
            },
          ]
        : [],
    ),
  )
}

export function parseSymbols(result: CommandResult): Parsed<BrokerSymbol[]> {
  if (!Array.isArray(result.json)) return unreadable('No list of symbols in the answer.')
  return parsed(
    result.json.filter(isObject).flatMap((s) => (typeof s.symbol === 'string' ? [{ symbol: s.symbol, instrument: str(s.instrument) ?? s.symbol, kind: str(s.kind) ?? 'Other' }] : [])),
  )
}

/** Every managed account's data source (staff and the owner). */
export const useDataSources = () => useCommand('data-sources', cmd.dataSourceList(), parseDataSources, { staleTime: 10_000 })

/** What an account's broker trades; none while `account` is null. A broker has hundreds, and they hardly change. */
export const useSymbols = (account: string | null) => useCommand('symbols', cmd.marketSymbols(), parseSymbols, { account, enabled: account !== null, staleTime: 10 * 60_000 })

/** True when the bot has no such command: it is from before the command (a person is told it is not theirs). */
export const beforeCommand = (error: CommandFailure | null) => error != null && isUnknownCommand(error)
/** {@link beforeCommand}, for `data-source`. */
export const beforeDataSources = beforeCommand

/**
 * The symbol a person means: as typed, or by its instrument ("eur/usd" is EURUSD at cTrader and EURUSDT at Bybit, when only one
 * symbol is that instrument); what they typed when the broker's list does not have it, or is not known.
 */
export function symbolMeant(typed: string, symbols: BrokerSymbol[]): string {
  const clean = typed.trim().toUpperCase()
  if (symbols.some((s) => s.symbol.toUpperCase() === clean)) return clean
  const byInstrument = symbols.filter((s) => s.instrument.toUpperCase() === clean)
  return byInstrument.length === 1 ? byInstrument[0]!.symbol.toUpperCase() : clean
}
