import type { IconName } from '../components/Icon.tsx'
import { t } from '../language/index.ts'
import type { PersonRole } from '../state/connections.ts'

/**
 * Who is using the app (docs/fund-app-redesign-plan.md, section 6, in Beyond-Bot-Bybit): a person's role from their
 * sign-in, or the owner for whoever connects with the API key. The bot refuses what a role may not run; this only
 * leaves it out.
 */
export type Role = PersonRole

export type NavItem = { to: string; label: string; end?: boolean }
export type NavSection = { id: 'overview' | 'strategies' | 'trading' | 'clients' | 'research' | 'admin' | 'home' | 'activity' | 'account'; label: string; icon: IconName; items: NavItem[] }

/** A person's own sign-in: who they are, and signing out. */
const yourSignIn = (): NavItem => ({ to: '/me', label: t`Your sign-in` })

/** A client's places, one screen each (plan, section 7). */
const client = (): NavSection[] => [
  { id: 'home', label: t`Home`, icon: 'home', items: [{ to: '/home', label: t`Home` }] },
  { id: 'strategies', label: t`Strategies`, icon: 'strategies', items: [{ to: '/my-strategies', label: t`Strategies` }] },
  { id: 'activity', label: t`Activity`, icon: 'orders', items: [{ to: '/activity', label: t`Activity` }] },
  {
    id: 'account',
    label: t`Account`,
    icon: 'account',
    items: [
      { to: '/my-account', label: t`Trading account` },
      { to: '/me', label: t`Statements and sign-in` },
    ],
  },
]

const trading = (): NavSection => ({
  id: 'trading',
  label: t`Trading`,
  icon: 'trading',
  items: [
    { to: '/', label: t`Account`, end: true },
    { to: '/trading', label: t`Sessions` },
    { to: '/orders', label: t`Orders` },
  ],
})

/** The fund at a glance (plan, section 7): staff's and the owner's first place. */
const overview = (): NavSection => ({ id: 'overview', label: t`Overview`, icon: 'overview', items: [{ to: '/overview', label: t`Overview` }] })

/** The fund's clients (plan, section 7): staff and the owner set them up and see what each sees. */
const clients = (): NavSection => ({ id: 'clients', label: t`Clients`, icon: 'people', items: [{ to: '/clients', label: t`Clients` }] })

/** Who tried the demo, beside the clients they may become: the owner's, as making one is. */
const clientsAndVisitors = (): NavSection => ({ ...clients(), items: [...clients().items, { to: '/visitors', label: t`Demo visitors` }] })

const research = (): NavSection => ({
  id: 'research',
  label: t`Research`,
  icon: 'markets',
  items: [
    { to: '/markets', label: t`Markets` },
    { to: '/backtest', label: t`Backtest` },
    { to: '/strategies', label: t`Strategies` },
    { to: '/published', label: t`Published` },
  ],
})

const adminItems = (): (NavItem & { ownerOnly?: boolean })[] => [
  { to: '/people', label: t`People`, ownerOnly: true },
  { to: '/menu', label: t`Strategy menu`, ownerOnly: true },
  { to: '/managed', label: t`Managed accounts` },
  { to: '/audit', label: t`Audit log` },
  { to: '/account', label: t`Trading accounts`, ownerOnly: true },
  { to: '/connections', label: t`Connections`, ownerOnly: true },
  { to: '/console', label: t`Console`, ownerOnly: true },
  { to: '/system', label: t`System` },
  { to: '/settings', label: t`Settings` },
  { to: '/install', label: t`Install the app` },
]

/** What a client the fund trusts with its strategies adds: backtests on their device, and how a strategy's rules read. */
const trustedResearch = (): NavSection => ({
  id: 'research',
  label: t`Research`,
  icon: 'markets',
  items: [
    { to: '/backtest', label: t`Backtest` },
    { to: '/strategies', label: t`Strategies` },
  ],
})

/**
 * The sections a role sees, in order. `person` is a person's own sign-in (not the API key), which adds their sign-in page
 * to Admin. `trusted` is a client the fund trusts with its strategies (`me --json`): they backtest too.
 */
export function sectionsFor(role: Role, { person = false, trusted = false } = {}): NavSection[] {
  if (role === 'client') return trusted ? [...client().slice(0, 2), trustedResearch(), ...client().slice(2)] : client()
  const admin = adminItems().filter((item) => role === 'owner' || !item.ownerOnly).map(({ to, label }) => ({ to, label }))
  return [overview(), trading(), role === 'owner' ? clientsAndVisitors() : clients(), research(), { id: 'admin', label: t`Admin`, icon: 'settings', items: person ? [yourSignIn(), ...admin] : admin }]
}

const matches = (item: NavItem, path: string) => (item.end ? path === item.to : path === item.to || path.startsWith(`${item.to}/`))

/** The section a screen belongs to (a market's chart is in Research, with Markets), or none (Connect). */
export const sectionOf = (sections: NavSection[], path: string) => sections.find((section) => section.items.some((item) => matches(item, path)))

/** The navigation item a path is at, if any. */
export const itemAt = (sections: NavSection[], path: string) => sections.flatMap((section) => section.items).find((item) => matches(item, path))
