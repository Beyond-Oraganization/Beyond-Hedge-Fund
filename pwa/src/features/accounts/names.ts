import type { TradingAccount } from '../../api/parse/accounts.ts'
import { brokerLabel } from './brokers.ts'

const plain = (account: TradingAccount) => `${brokerLabel(account.broker)} · ${account.live ? 'Live' : 'Demo'}`

/**
 * What a client calls one of their accounts: its broker and whether it trades real money ("Bybit · Live"), with its login when
 * another of `all` would read the same. The login alone while the bot has not said what the account is.
 */
export function accountName(login: string, all: TradingAccount[]): string {
  const account = all.find((one) => one.login === login)
  if (!account) return login
  const name = plain(account)
  return all.some((other) => other.login !== login && plain(other) === name) ? `${name} (${login})` : name
}
