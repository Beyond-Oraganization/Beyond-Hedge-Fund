// The mock bot without a web server around it: a command in, the real bot's answer out (Api/CommandRunner.cs in Beyond-Bot-Bybit).
// server.mjs serves it over HTTP for development and the tests; the app's demo runs it in the visitor's browser (src/demo). So nothing
// here, nor in what it imports, may use Node.
import { createAudit } from './audit.mjs'
import { createBot } from './bot.mjs'
import { brokers } from './brokers.mjs'
import { createClients } from './clients.mjs'
import { createDataSources } from './data-sources.mjs'
import { createMenu } from './menu.mjs'
import { overview } from './overview.mjs'
import { seesStrategies } from './policy.mjs'
import { createPortfolio } from './portfolio.mjs'
import { createPublished } from './published.mjs'
import { SECRET_OPTIONS } from './secrets.mjs'
import { createVisitors } from './visitors.mjs'

export { openToAnyone } from './visitors.mjs'

const TERMINAL_ONLY = new Set(['run', 'serve', 'ui', 'shell', 'exit', 'quit'])
const WATCHABLE = new Set(['session', 'balance', 'positions'])
/** What a client with several accounts has to name the account for: it trades, and the default one could be the wrong one. */
const NAMES_ACCOUNT = ['trading start', 'trading check', 'trading stop', 'orders close']

const split = (line) => [...line.matchAll(/"[^"]*"|[^\s]+/g)].map((m) => m[0].replace(/^"+|"+$/g, '')).filter(Boolean)
const normalize = (args) => (args.length === 1 && (args[0] === 'help' || args[0] === '?') ? ['--help'] : args)
const isWatch = (a) => a === '-w' || a === '--watch' || a.startsWith('--watch=') || a.startsWith('--watch:')

export function refusal(args) {
  if (!args.length) return { message: "Send a command, e.g. 'market list'.", hint: "'help' lists the commands." }
  if (TERMINAL_ONLY.has(args[0].toLowerCase())) return { message: `'${args[0]}' only works in a terminal on the server.`, hint: null }
  if (WATCHABLE.has(args[0].toLowerCase()) && args.some(isWatch)) return { message: '--watch never ends, so it does not work over the API.', hint: "Ask for 'session --json' as often as you need." }
  return null
}

export function describe(args) {
  // Nothing of what a visitor typed about themselves is shown or logged.
  if (args[0] === 'visitors' && args[1] === 'join') return 'visitors join'
  const hide = (o, v) => (o === '--credential' && v.indexOf('=') > 0 ? v.slice(0, v.indexOf('=') + 1) + '***' : '***')
  const out = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    const inline = SECRET_OPTIONS.find((o) => a.length > o.length && a.startsWith(o) && (a[o.length] === '=' || a[o.length] === ':'))
    if (SECRET_OPTIONS.includes(a) && i + 1 < args.length) out.push(a, hide(a, args[++i]))
    else if (inline) out.push(a.slice(0, inline.length + 1) + hide(inline, a.slice(inline.length + 1)))
    else out.push(a)
  }
  return out.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')
}

const refused = (command, error) => ({ command, exitCode: 2, elapsedMs: 0, output: '', blocks: [], error, json: null, ok: false })

/** A line typed in one piece, as the API reads it (Cli/Arguments.cs); `help` and `?` alone stand for --help. */
export const splitLine = split
export const normalizeArgs = normalize
/** The API's own refusal of a request (HTTP 400): the command, and what is wrong with it. */
export const refusedAnswer = refused

/**
 * A fund: its bot, people, clients, menu and logs. `newPeople()`: who signs in (people.mjs, or the demo's one visitor). `newToken()`: a
 * connection's token. `bundle()`: the strategy pack, for whoever may have it. `parts`: what the demo has of its own (demo.mjs): `clients`,
 * `menu` and `published` to begin with, `portfolio(bot, accounts)` in place of portfolio.mjs, and `place(args, account)`, the last word on a
 * start from the menu ({ args } or { answer }).
 */
export function createFund({ botOptions = {}, newPeople, newToken = () => crypto.randomUUID(), bundle = () => null, parts = {} }) {
  // Set once the clients are (below); the bot reads it only when a command runs.
  let sources
  const bot = createBot({ ...botOptions, dataSources: () => sources })
  let gate = Promise.resolve()
  // Token → { accounts, current }: each app's connection and the accounts it signed in to.
  const connections = new Map()
  const people = newPeople()
  const clients = createClients((login) => people.roleOf(login), undefined, parts.clients)
  sources = createDataSources(() => clients.managed(), () => bot.everySession())
  const audit = createAudit()
  const menu = createMenu({ clientOf: (login) => clients.clientOf(login), sees: seesStrategies, ...parts.menu })
  const published = createPublished({ setupOf: (id) => menu.setup(id), sees: seesStrategies, published: parts.published })
  const visitors = createVisitors({ people, clients, newToken })
  // Person's login → their connection: what they may reach, kept between their commands.
  const personal = new Map()

  /**
   * One command's HTTP status and answer; null when `signal` ended it. `caller`: { kind: 'apiKey' | 'anonymous' } or
   * { kind: 'person', person, session, token }; `connection`: the token of an app connected with the API key; `account`: one of the
   * caller's accounts, for this command.
   */
  async function answer(given, { caller, connection: token = null, account: picked = null, signal } = {}) {
    let args = given
    // A person's own sign-in commands, and the policy for everything else they send.
    const reply = (result) => {
      audit.record(args, caller, result)
      return ok({ command: describe(args), elapsedMs: 1, blocks: [], account: null, connection: null, ...result, json: result.json ?? null, ok: result.exitCode === 0 })
    }
    if (args[0] === 'signin') return reply(people.signin(args))
    if (args[0] === 'me')
      return reply(people.me(caller, args, caller.kind === 'person' ? { accounts: clients.reachOf(caller.person), client: caller.person.role === 'client' ? clients.clientOf(caller.person.login) : null } : undefined))
    if (args[0] === 'signout') return reply(people.signout(caller, args))
    if (args[0] === 'keys') return reply(people.keys(caller, args))
    if (caller.kind === 'anonymous') return reply(visitors.run(args))
    if (caller.kind === 'person') {
      const no = people.refusal(caller.person, args)
      if (no) {
                  audit.record(args, caller, { exitCode: 2, error: { message: no }, refused: true })
        return forbidden(refused(describe(args), { message: no, hint: null, ...(no.includes('is not a command you can run') && { code: 'unknown-command' }) }))
      }
      // Brought up to date before each command, as the real bot does: a link or an unlink counts at once.
      const reach = clients.reachOf(caller.person)
      const known = personal.get(caller.person.login)
      personal.set(caller.person.login, { accounts: reach, current: known && reach.includes(known.current) ? known.current : (reach[0] ?? null) })
      if (caller.person.role === 'client' && reach.length > 1 && !picked && NAMES_ACCOUNT.includes(`${args[0]} ${args[1]}`)) {
        const unnamed = `You have ${reach.length} accounts: say which one. If you use the app, reload it.`
                  audit.record(args, caller, { exitCode: 2, error: { message: unnamed }, refused: true })
        return forbidden(refused(describe(args), { message: unnamed, hint: null }))
      }
    }
    // The accounts this caller reaches, and the one a command without a name acts on.
    const held = caller.kind === 'person' ? personal.get(caller.person.login) : connections.get(token)
    const acting = held?.accounts.find((login) => login.toLowerCase() === picked?.toLowerCase()) ?? held?.current ?? 'demo'
    // The accounts the fund's portfolio shows: a person's own reach; everyone else's is the whole fund.
    const accounts = () => (caller.kind === 'person' ? held.accounts : clients.managed().map((m) => m.login)).map((login) => ({ login, ...bot.accountOf(login) }))
    const fund = () => (parts.portfolio ? parts.portfolio(bot, accounts) : createPortfolio(() => bot.now(), accounts))

    // The fund's people (owner), audit log, clients and managed accounts.
    if (args[0] === 'visitors') return reply(visitors.run(args))
    if (args[0] === 'people') return reply(people.manage(args, caller.kind === 'person' ? caller.person.login : null))
    // The strategy menu, clients' limits, and a start or check from the menu (turned into the bot's own arguments).
    const person = caller.kind === 'person' ? caller.person : null
    if (args[0] === 'menu' || (args[0] === 'clients' && args[1] === 'limits')) return reply(menu.run(args, person))
    // Published backtests, and the strategy pack (the made-up sample: no strategy of the fund's is in this repository).
    if (args[0] === 'published') return reply(published.run(args, person))
    if (args[0] === 'strategies' && args[1] === 'bundle') {
      const pack = bundle()
      return reply({ exitCode: 0, output: JSON.stringify(pack, null, 2), blocks: [], error: null, json: args.includes('--json') ? pack : null })
    }
    let menuCheck = null
    if (args[0] === 'trading' && (args[1] === 'start' || args[1] === 'check') && args.some((a) => a === '--setup' || a.startsWith('--setup='))) {
      const { balance, currency, live, sessions } = bot.accountOf(acting)
      const expanded = menu.expand(args, person, { balance, currency, live, sessions: sessions.map((session) => session.name) })
      if (expanded.answer) return reply(expanded.answer)
      if (expanded.check?.refusal && args[1] === 'start') return reply({ exitCode: 1, output: expanded.check.refusal, blocks: [], error: { message: expanded.check.refusal, hint: null }, json: null })
      const placed = parts.place ? parts.place(expanded.args, bot.accountOf(acting)) : { args: expanded.args }
      if (placed.answer) return reply(placed.answer)
      args = placed.args
      menuCheck = expanded.check
    }
    if (args[0] === 'audit') return ok({ command: describe(args), elapsedMs: 1, account: null, connection: null, ...audit.run(args), ok: true })
    if (args[0] === 'fund' && args[1] === 'add-account') {
      const added = clients.addAccount(args, person)
      // The trading process keeps a managed account open: so does the mock.
      if (added.exitCode === 0 && added.json) bot.openAccount(added.json.login)
      return reply(added)
    }
    if (args[0] === 'brokers') return reply(brokers(args, person))
    if (args[0] === 'data-source') return reply(sources.run(args))
    if (args[0] === 'fund' && args[1] === 'unmanage') {
      const read = sources.readersOf(args[2]?.toLowerCase())
      if (read) return reply({ exitCode: 1, output: read, blocks: [], error: { message: read, hint: null }, json: null })
    }
    if (args[0] === 'clients' || (args[0] === 'fund' && ['accounts', 'manage', 'unmanage'].includes(args[1]))) return reply(clients.run(args))
    if (args[0] === 'fund' && args[1] === 'overview')
      return reply(overview(args, { portfolio: fund(), clients, sessions: () => bot.everySession(), asking: () => (caller.kind === 'apiKey' || person?.role === 'owner' ? visitors.asking() : []), now: () => bot.now() }))
    // The fund's portfolios, on the bot's clock (so /__mock/advance moves them too).
    if (args[0] === 'portfolio') return reply(fund().portfolio(args))
    if (args[0] === 'activity') return reply(fund().activity(args))
    // A client's statement: a client gets their own (Fund/Statements.cs), staff and the owner name the client.
    if (args[0] === 'statement') {
      const at = args.indexOf('--client')
      const asked = at >= 0 ? Number(args[at + 1]) : null
      const own = person?.role === 'client' ? clients.clientOf(person.login) : null
      const failed = (message) => reply({ exitCode: 1, output: message, blocks: [], error: { message, hint: null }, json: null })
      if (person?.role === 'client' && own == null) return failed('You are not linked to a client yet: the fund links you when your account is ready.')
      if (own != null && asked != null && asked !== own) return failed(`Client ${asked} is not yours.`)
      const id = own ?? asked
      if (id == null) return failed("Give the client: --client <ID> ('clients list' shows them).")
      const client = clients.get(id)
      if (!client) return failed(`No client ${id}. 'clients list' shows them.`)
      return reply(fund().statement(args, client))
    }

    const connection = caller.kind === 'person' ? personal.get(caller.person.login) : token ? connections.get(token) : { accounts: [], current: null }
    if (!connection) {
              return forbidden(refused(describe(args), { message: 'This connection has expired or is unknown; log in again.', hint: 'Send login without X-BeyondBot-Connection to start a new connection.', code: 'connection-expired' }))
    }
    const account = picked ? connection.accounts.find((login) => login.toLowerCase() === picked.toLowerCase()) : null
    if (picked && !account) {
              const message = caller.kind === 'person' ? `You cannot reach the account '${picked}'.` : `This connection is not signed in to '${picked}'.`
      return forbidden(refused(describe(args), { message, hint: caller.kind === 'person' ? null : `Sign in to it first: login ${picked}`, ...(caller.kind === 'person' && { code: 'account-not-yours' }) }))
    }

    const run = gate.then(async () => {
      if (signal?.aborted) return null
      const started = performance.now()
      const result = await bot.run(args, { signal, connection, account })
      return { result, elapsedMs: Math.round(performance.now() - started) }
    })
    gate = run.catch(() => {})
    const done = await run
    if (!done) return null
    const { result, elapsedMs } = done
    // A new connection that signed in gets its token, once; one that did not is forgotten.
    let issued = null
    if (caller.kind !== 'person' && !token && connection.accounts.length) {
      issued = newToken()
      connections.set(issued, connection)
    }
    // A client's check from the menu: their limits' refusal first, and the largest budget they allow.
    if (menuCheck && result.json && typeof result.json === 'object') {
      result.json.largestBudget = menuCheck.largest
      if (menuCheck.refusal) Object.assign(result.json, { wouldStart: false, refusal: menuCheck.refusal, text: `${menuCheck.refusal} ${result.json.text}` })
    }
    // A client's session leaves out the server's own details (Fund/SealedViews.ForClient).
    if (person?.role === 'client' && args[0] === 'session' && result.json && typeof result.json === 'object' && result.json.system)
      result.json.system = { ...result.json.system, version: '', processUptime: '00:00:00', database: null, databaseCheckedAt: null, managedMemoryBytes: 0, workingSetBytes: 0, logPath: null }
    // Nor is a client told whose account their signals come through (SealedViews.ForClient): only the broker and the market.
    if (person?.role === 'client' && result.json && typeof result.json === 'object') {
      const hidden = (holder) => (holder?.data ? { ...holder, data: { ...holder.data, from: '' } } : holder)
      if (args[0] === 'session' && Array.isArray(result.json)) result.json = result.json.map(hidden)
      else if (args[0] === 'session' && Array.isArray(result.json.strategies)) result.json.strategies = result.json.strategies.map(hidden)
      else if (args[0] === 'trading' && result.json.data) result.json = { ...hidden(result.json), text: result.json.text.replace(` (through ${result.json.data.from})`, '') }
    }
    const body = { command: describe(args), exitCode: result.exitCode, elapsedMs, output: result.output, blocks: result.blocks, error: result.error, json: result.json ?? null, ok: result.exitCode === 0, account: result.account ?? null, connection: issued }
    audit.record(args, caller, result)
    return ok(body)
  }

  return { bot, people, answer, stop: () => bot.stop() }
}

const ok = (body) => ({ status: 200, body })
const forbidden = (body) => ({ status: 403, body })
