// What each role may run on the mock bot (Fund/CommandPolicy.cs in Beyond-Bot-Bybit), in the real bot's words. Apart from people.mjs
// because the app's demo needs it too, in a browser.
// The commands that have commands of their own under them, one a line. Add a new one next to a related one, not simply at the end:
// two branches that add at different places then merge without a conflict.
const BRANCHES = new Set([
  'market',
  'candles',
  'indicators',
  'trading',
  'orders',
  'people',
  'fund',
  'clients',
  'cashflows',
  'menu',
  'published',
  'data-source',
  'keys',
  'visitors',
])
const RANK = { client: 0, staff: 1, owner: 2 }
// The real bot's table: each command's lowest role (client < staff < owner); one it does not know is the owner's alone.
const RULES = {
  help: 'client', me: 'client', signin: 'client', signout: 'client',
  'visitors join': 'client', 'visitors seen': 'client', 'visitors ask': 'client', 'visitors leave': 'client', 'visitors list': 'owner', 'visitors promote': 'owner', 'visitors remove': 'owner',
  'keys list': 'client', 'keys options': 'client', 'keys add': 'client', 'keys rename': 'client', 'keys remove': 'client',
  portfolio: 'client', activity: 'client', statement: 'client',
  'menu list': 'client', 'session strategies': 'client', session: 'client', 'orders close': 'client', 'session system': 'staff', 'fund add-account': 'client', 'trading start': 'client', 'trading check': 'client', 'trading stop': 'client',
  'menu add': 'owner', 'menu change': 'owner', 'menu withdraw': 'owner', 'clients limits': 'staff',
  brokers: 'client',
  accounts: 'client', use: 'client', balance: 'client', positions: 'client', 'trading status': 'client', 'orders list': 'client',
  status: 'staff', audit: 'staff', login: 'staff', logout: 'staff',
  'market list': 'staff', 'market add': 'staff', 'market sync': 'staff', 'candles show': 'staff', 'candles export': 'staff', 'candles oldest': 'staff',
  'indicators show': 'staff', strategies: 'staff', signal: 'staff', backtest: 'staff', backtests: 'staff', kelly: 'staff',
  'trading minimum': 'staff', 'orders place': 'staff',
  'fund accounts': 'staff', 'fund overview': 'staff', 'cashflows list': 'staff', 'cashflows add': 'staff', 'clients list': 'staff', 'clients add': 'staff', 'clients rename': 'staff', 'clients delete': 'owner', 'clients link': 'staff', 'clients unlink': 'staff',
  'market symbols': 'staff', 'data-source list': 'staff', 'data-source set': 'owner', 'data-source map': 'owner', 'data-source unmap': 'owner',
  register: 'owner', credentials: 'owner', 'market remove': 'owner', 'orders clear': 'owner', 'fund manage': 'owner', 'fund unmanage': 'owner',
  'strategies bundle': 'staff', 'published list': 'client', 'published add': 'staff', 'published update': 'staff', 'published delete': 'staff',
}
// Staff commands a client the owner trusts (people trust) may run too: the strategy pack and what a backtest on a device reads.
const TRUSTED = new Set(['strategies', 'strategies bundle', 'market list', 'market symbols', 'candles show', 'candles export', 'candles oldest'])
/** Whether the person sees how a strategy trades (PersonRoles.SeesStrategies): staff, the owner, a client the fund trusts. */
export const seesStrategies = (person) => !person || person.role !== 'client' || Boolean(person.trusted)
const PEOPLE_COMMANDS = ['list', 'add', 'role', 'trust', 'change', 'delete', 'disable', 'enable', 'reset-code', 'reset-password']
for (const command of PEOPLE_COMMANDS) RULES[`people ${command}`] = 'owner'

function key(args) {
  const [first, second] = args
  if (first === undefined) return null
  if (['--help', '-h', '--version', '-v', 'help'].includes(first)) return 'help'
  if (first === 'session' && (second === 'strategies' || second === 'system')) return `session ${second}`
  if (first === 'strategies' && second === 'bundle') return 'strategies bundle'
  if (!BRANCHES.has(first)) return first
  return second !== undefined && !second.startsWith('-') ? `${first} ${second}` : 'help'
}

export const option = (args, name) => {
  const inline = args.find((a) => a.startsWith(`${name}=`))
  if (inline) return inline.slice(name.length + 1)
  const at = args.indexOf(name)
  return at >= 0 ? (args[at + 1] ?? null) : null
}


/** Why the person may not run these arguments (the real bot's message), or null when they may. */
export function refusalFor(person, args) {
  if (person.role === 'owner') return null
  const k = key(args)
  // A client starts and checks only from the menu (CommandPolicy's ClientOptions).
  if (person.role === 'client' && (k === 'trading start' || k === 'trading check')) {
    const usage = k === 'trading start' ? 'trading start --setup <ID> [--budget AMOUNT] [--name NAME] [--live]' : 'trading check --setup <ID> [--budget AMOUNT] [--name NAME] --json'
    const values = ['--setup', '--budget', '--name', '-n'], flags = k === 'trading start' ? ['--live', '--json'] : ['--json']
    let given = false
    for (let i = 2; i < args.length; i++) {
      const name = args[i].split('=')[0]
      if (values.includes(name)) {
        given ||= name === '--setup'
        if (!args[i].includes('=')) i++
      } else if (!flags.includes(args[i])) return `A client starts strategies from the fund's menu, with nothing else: ${usage}. '${args[i]}' is not one of those.`
    }
    if (!given) return `A client starts strategies from the fund's menu: ${usage}.`
  }
  // A client adds their own account only: --client would reach another's (CommandPolicy's AddAccount).
  if (person.role === 'client' && k === 'fund add-account') {
    const usage = 'fund add-account --broker B [--mode Demo|Live] --credential K=V … [--confirm-live]'
    const values = ['--broker', '--mode', '--credential'], flags = ['--confirm-live', '--json']
    let given = false
    for (let i = 2; i < args.length; i++) {
      const name = args[i].split('=')[0]
      if (values.includes(name)) {
        given ||= name === '--broker'
        if (!args[i].includes('=')) i++
      } else if (!flags.includes(args[i])) return `A client adds a trading account, with nothing else: ${usage}. '${args[i]}' is not one of those.`
    }
    if (!given) return `A client adds a trading account: ${usage}.`
  }
  if (person.role === 'client' && TRUSTED.has(k))
    return person.trusted ? null : `Only the fund's staff, owner and the clients it trusts with its strategies can run '${k}'.`
  const lowest = RULES[k]
  if (lowest && RANK[person.role] >= RANK[lowest]) return null
  if (!lowest) return `'${k ?? args[0]}' is not a command you can run.`
  return lowest === 'owner' ? `Only the owner can run '${k}'.` : `Only the fund's staff and owner can run '${k}'.`
}
