// The mock bot's clients (Fund/Clients.cs, Cli/Commands/ClientCommands.cs and FundCommands.cs in Beyond-Bot-Bybit):
// `clients list|add|rename|delete|link|unlink` and `fund accounts|manage|unmanage|add-account`, with the real bot's rules and messages. One client to start with:
// "Carol Example", whom carol signs in for, holding the managed account "demo".
import { brokerNamed, isOffered, modeAt } from './brokers.mjs'

const option = (args, name) => {
  const inline = args.find((a) => a.startsWith(`${name}=`))
  if (inline) return inline.slice(name.length + 1)
  const at = args.indexOf(name)
  return at >= 0 ? (args[at + 1] ?? null) : null
}
const answer = (json, text, asJson) => ({ exitCode: 0, output: asJson ? JSON.stringify(json, null, 2) : text, blocks: [{ type: 'text', text }], error: null, json: asJson ? json : null })
const failed = (message, hint = null) => ({ exitCode: 1, output: message, blocks: [], error: { message, hint }, json: null })

/** `roleOf(login)`: a person's role, or null when there is no such person. `given`: other accounts and clients to begin with (the demo's). */
export function createClients(roleOf, now = () => Date.now(), given = null) {
  // The managed accounts (ManagedAccounts.cs): the mock's one trading account, managed from the start.
  const MANAGED = given?.managed ?? [{ login: 'demo', managedAt: '2026-11-01T09:00:00Z', open: true, broker: 'CTrader', mode: 'Demo', sessions: 1 }]
  const clients = given?.clients ?? [{ id: 1, name: 'Carol Example', createdAt: '2026-11-01T09:05:00Z', people: ['carol'], accounts: ['demo'] }]
  let next = 2

  const view = (client) => ({ ...client, people: [...client.people], accounts: [...client.accounts] })

  function link(args, linking) {
    const id = Number(args[2])
    const client = clients.find((c) => c.id === id)
    if (!client) return failed(`No client ${args[2]}. 'clients list' shows them.`)
    const person = option(args, '--person')?.toLowerCase()
    const account = option(args, '--account')?.toLowerCase()
    if ((person == null) === (account == null)) return failed('Give either --person <LOGIN> or --account <LOGIN>.')
    if (person != null) {
      const role = roleOf(person)
      if (!role) return failed(`No person '${person}'. 'people list' shows who there is.`)
      if (linking) {
        if (role !== 'client') return failed(`${person} is ${role}: staff and the owner reach every managed account already.`)
        const current = clients.find((c) => c.people.includes(person))
        if (current && current !== client) return failed(`${person} belongs to ${current.name}; unlink them there first.`)
        if (!client.people.includes(person)) client.people.push(person)
        return answer(null, `${person} signs in for client ${id}.`, false)
      }
      client.people = client.people.filter((p) => p !== person)
      return answer(null, `${person} no longer signs in for client ${id}.`, false)
    }
    if (linking) {
      if (!MANAGED.some((m) => m.login === account)) return failed(`${account} is not managed: manage it first (fund manage ${account}), so its client reaches it without its password.`)
      const current = clients.find((c) => c.accounts.includes(account))
      if (current && current !== client) return failed(`${account} belongs to ${current.name}; unlink it there first.`)
      if (!client.accounts.includes(account)) client.accounts.push(account)
      return answer(null, `${account} is client ${id}'s.`, false)
    }
    client.accounts = client.accounts.filter((a) => a !== account)
    return answer(null, `${account} is no longer client ${id}'s.`, false)
  }

  return {
    /** The managed accounts as they stand (for data-sources.mjs). */
    managed: () => MANAGED,

    /** The client a person signs in for, or null. */
    clientOf: (login) => clients.find((c) => c.people.includes(login))?.id ?? null,

    /** One client as `clients list` shows it, or null. */
    get: (id) => {
      const client = clients.find((c) => c.id === id)
      return client ? view(client) : null
    },

    /** The accounts a client person reaches: their client's. */
    accountsOf: (login) => clients.find((c) => c.people.includes(login))?.accounts ?? [],

    /**
     * What a person's connection holds now (Fund/PersonConnections.ReachAsync): a client their client's managed accounts, staff
     * and the owner every managed account. Asked before each of their commands, so a link or an unlink counts at once.
     */
    reachOf: (person) =>
      (person.role === 'client' ? (clients.find((c) => c.people.includes(person.login))?.accounts ?? []) : MANAGED.map((m) => m.login))
        .filter((login) => MANAGED.some((m) => m.login === login))
        .sort(),

    /**
     * `fund add-account` (Fund/FundMadeAccounts.cs, ADR 0009): a client's own account, or staff's for a named client, registered as
     * c<client>-<broker>-<n>, managed and linked. An API key or ACCESS_TOKEN of "bad" is refused as the broker would refuse it.
     */
    addAccount(args, person) {
      const asJson = args.includes('--json')
      const own = person?.role === 'client'
      const id = own ? (clients.find((c) => c.people.includes(person.login))?.id ?? null) : Number(option(args, '--client'))
      if (own && id == null) return failed('You are not set up as a client of the fund yet; ask the fund to add you.')
      if (!own && !option(args, '--client')) return failed("Give the client: --client ID ('clients list' shows them).")
      const client = clients.find((c) => c.id === id)
      if (!client) return failed(`No client ${id}. 'clients list' shows them.`)
      let where, mode
      try {
        where = brokerNamed(option(args, '--broker') ?? 'CTrader')
        if (!isOffered(where, person)) return failed(`The fund does not offer ${where.label} accounts to its clients yet.`)
        mode = modeAt(where, option(args, '--mode') ?? 'demo')
      } catch (error) {
        return failed(error.message)
      }
      const broker = where.name
      if (mode === 'Live' && !args.includes('--confirm-live')) return failed('Add a LIVE account? Confirm with --confirm-live.')
      const credentials = args.flatMap((arg, i) => (args[i - 1] === '--credential' ? [arg] : arg.startsWith('--credential=') ? [arg.slice(13)] : []))
      if (credentials.some((pair) => /^(API_KEY|ACCESS_TOKEN)=bad$/i.test(pair)))
        return failed(`${broker} refused the ${where.fields.some((field) => field.key === 'API_KEY') ? 'API key' : 'access token'}: invalid key.`)
      if (client.accounts.length >= 5) return failed(`${client.name} has 5 trading accounts already; unlink one first.`)
      let n = 1
      while (MANAGED.some((m) => m.login === `c${client.id}-${broker.toLowerCase()}-${n}`)) n++
      const login = `c${client.id}-${broker.toLowerCase()}-${n}`
      const createdAt = new Date(now()).toISOString().replace(/\.\d+Z$/, 'Z')
      MANAGED.push({ login, managedAt: createdAt, open: true, broker, mode, sessions: 0 })
      client.accounts.push(login)
      const json = { login, client: client.id, broker, mode, createdAt }
      return answer(json, `Added ${login} (${broker} ${mode}) to client ${client.id}: managed, checked with ${broker} and linked. Its value shows within a minute.`, asJson)
    },

    run(args) {
      const asJson = args.includes('--json')
      if (args[0] === 'fund' && args[1] === 'accounts') return answer(MANAGED, MANAGED.map((m) => m.login).join('\n'), asJson)
      if (args[0] === 'fund' && args[1] === 'manage') {
        const login = args[2]?.toLowerCase()
        const password = option(args, '--password')
        // The mock's one trading account: demo / demo-password (bot.mjs).
        if (login !== 'demo' || password !== 'demo-password') return failed('Invalid login or password.')
        if (!MANAGED.some((m) => m.login === login)) MANAGED.push({ login, managedAt: new Date(now()).toISOString().replace(/\.\d+Z$/, 'Z'), open: true, broker: 'CTrader', mode: 'Demo', sessions: 1 })
        return answer(null, `${login} (CTrader Demo) is managed: the trading process keeps it open, and opens it again after every restart without its password.`, false)
      }
      if (args[0] === 'fund' && args[1] === 'unmanage') {
        const login = args[2]?.toLowerCase()
        const at = MANAGED.findIndex((m) => m.login === login)
        if (at >= 0) MANAGED.splice(at, 1)
        return answer(null, `${args[2]} is not managed any more: it closes once nothing trades or holds it, and its strategies keep trading until stopped.`, false)
      }
      switch (args[1]) {
        case 'list':
          return answer(clients.map(view), clients.length ? clients.map((c) => `${c.id} ${c.name}`).join('\n') : 'No client yet. Add one with: clients add <NAME>', asJson)
        case 'add': {
          const name = (args[2] ?? '').trim()
          if (!name || name.startsWith('-') || name.length > 100) return failed("A client's name has 1 to 100 characters.")
          const client = { id: next++, name, createdAt: new Date(now()).toISOString().replace('.000Z', 'Z'), people: [], accounts: [] }
          clients.push(client)
          return answer(view(client), `Added client ${client.id}: ${name}.`, asJson)
        }
        case 'rename': {
          const name = (args[3] ?? '').trim()
          if (!name || name.length > 100) return failed("A client's name has 1 to 100 characters.")
          const client = clients.find((c) => c.id === Number(args[2]))
          if (!client) return failed(`No client ${args[2]}. 'clients list' shows them.`)
          client.name = name
          return answer(null, `Client ${client.id} is now ${name}.`, false)
        }
        case 'delete': {
          if (!args.includes('--yes') && !args.includes('-y')) return failed(`Deleting client ${args[2]} is for good: add --yes.`)
          const at = clients.findIndex((c) => c.id === Number(args[2]))
          if (at < 0) return failed(`No client ${args[2]}. 'clients list' shows them.`)
          const [client] = clients.splice(at, 1)
          return answer(null, `Deleted client ${client.id}, ${client.name}. Its people and trading accounts stay, linked to no client; running strategies keep trading.`, false)
        }
        case 'link':
          return link(args, true)
        case 'unlink':
          return link(args, false)
        default:
          return failed(`Unknown command '${args[1] ?? ''}'.`)
      }
    },
  }
}
