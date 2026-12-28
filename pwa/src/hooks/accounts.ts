import { useBot, useCommand } from '../api/bot.ts'
import { cmd } from '../api/commands.ts'
import { parseAccounts, type TradingAccount } from '../api/parse/accounts.ts'
import { accountName } from '../features/accounts/names.ts'
import { isUnknownCommand } from '../api/client.ts'

/**
 * This device's trading accounts on the bot (`accounts --json`). A bot from before accounts does not know the
 * command: then `legacy` is true and the screens fall back to the one login `status` shows.
 */
export function useAccounts() {
  const query = useCommand('accounts', cmd.accounts(), parseAccounts, { refetchInterval: 30_000, persist: true })
  const accounts: TradingAccount[] = query.data?.parsed.ok ? query.data.parsed.value : []
  const legacy = query.error?.kind === 'usage' && isUnknownCommand(query.error)
  return { query, accounts, current: accounts.find((account) => account.current) ?? null, legacy }
}

/**
 * A client's own accounts, for screens that show or act on each: the ones their sign-in reaches (kept on this device, so known
 * offline too), or else those the bot lists. `logins` is null until either is known. A command about one of them names it,
 * always: with several, the one the bot would take by itself may be the wrong one.
 */
export function useMyAccounts() {
  const { connection } = useBot()
  const { query, accounts } = useAccounts()
  const logins = connection?.person?.reach ?? (query.data?.parsed.ok ? accounts.map((account) => account.login) : null)
  return { query, accounts, logins, several: (logins?.length ?? 0) > 1, nameOf: (login: string) => accountName(login, accounts) }
}
