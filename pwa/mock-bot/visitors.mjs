// The mock bot's visitors of the demo (Fund/DemoVisitors.cs in Beyond-Bot-Bybit, ADR 0013): `visitors join|seen|ask|leave`, which need no
// sign-in and answer the same whoever the e-mail belongs to, and the owner's `visitors list|promote|remove`. The real bot also limits
// how often an address may join; this one does not.
import { option } from './policy.mjs'

const MOST = 1000
const VISIT = 30 * 60_000
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString())
const answer = (json, text, args) => ({ exitCode: 0, output: args.includes('--json') ? JSON.stringify(json, null, 2) : text, blocks: [{ type: 'text', text }], error: null, json: args.includes('--json') ? json : null })
const failed = (message) => ({ exitCode: 1, output: message, blocks: [], error: { message, hint: null }, json: null })

/** What whoever is not signed in may run: signing in, and these. */
export const openToAnyone = (args) => args[0] === 'signin' || (args[0] === 'visitors' && ['join', 'seen', 'ask', 'leave'].includes(args[1]))

export function createVisitors({ people, clients, newToken, now = () => Date.now() }) {
  let visitors = []
  const devices = new Map() // token → the visitor's id
  let next = 1
  const of = (token) => visitors.find((visitor) => visitor.id === devices.get(token))
  const seen = (visitor) => {
    if (now() - visitor.lastSeenAt >= VISIT) visitor.visits++
    visitor.lastSeenAt = now()
  }

  function join(args) {
    const name = option(args, '--name')?.trim(), email = option(args, '--email')?.trim().toLowerCase(), mayWrite = option(args, '--may-write') === 'yes'
    if (!name || name.length > 100) return failed('A name has 1 to 100 characters, on one line.')
    if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email ?? '')) return failed('That does not look like an e-mail address.')
    const token = `bbv_${newToken()}`
    let visitor = visitors.find((other) => other.email === email)
    if (visitor) {
      seen(visitor)
      visitor.mayWrite &&= mayWrite
    } else if (visitors.length < MOST) visitors.push((visitor = { id: next++, name, email, mayWrite, createdAt: now(), lastSeenAt: now(), visits: 1, askedAt: null, promotedAt: null, login: null }))
    if (visitor && !visitor.promotedAt) devices.set(token, visitor.id)
    return answer({ token }, `Welcome to the demo. Token: ${token}`, args)
  }

  function visit(args) {
    const token = option(args, '--token')
    if (!token) return failed(`Give the device's token: visitors ${args[1]} --token=<TOKEN>.`)
    const visitor = of(token)
    if (visitor && args[1] !== 'leave') seen(visitor)
    if (visitor && args[1] === 'ask') visitor.askedAt ??= now()
    if (visitor && args[1] === 'leave') {
      devices.delete(token)
      if (![...devices.values()].includes(visitor.id)) visitors = visitors.filter((other) => other !== visitor)
    }
    return answer({ status: 'noted' }, { ask: 'The fund sees that you would like to become a client.', leave: 'You left the demo on this device.' }[args[1]] ?? 'Noted.', args)
  }

  function promote(args) {
    const visitor = visitors.find((other) => other.id === Number(args[2]))
    if (!visitor) return failed(`No visitor ${args[2]}. 'visitors list' shows them.`)
    if (visitor.promotedAt) return failed(`Visitor ${visitor.id} is a client already.`)
    const login = option(args, '--login'), password = option(args, '--password')
    if (!login || !password) return failed('Give their login and a temporary password: visitors promote <ID> --login=<LOGIN> --password=<PASSWORD>.')
    const added = people.manage(['people', 'add', login, `--name=${visitor.name}`, `--email=${visitor.email}`, '--role=client', `--password=${password}`])
    if (added.exitCode) return added
    const client = clients.run(['clients', 'add', option(args, '--client') || visitor.name, '--json']).json
    clients.run(['clients', 'link', String(client.id), '--person', login])
    Object.assign(visitor, { promotedAt: now(), login: login.toLowerCase() })
    for (const [token, id] of devices) if (id === visitor.id) devices.delete(token)
    return answer({ login: visitor.login, client: client.id }, `${visitor.login} is client ${client.id} now.`, args)
  }

  return {
    /** Who asked and is no client yet, the newest first (for `fund overview`). */
    asking: () => visitors.filter((visitor) => visitor.askedAt && !visitor.promotedAt).sort((a, b) => b.askedAt - a.askedAt).map((visitor) => visitor.name),
    run(args) {
      switch (args[1]) {
        case 'join':
          return join(args)
        case 'seen':
        case 'ask':
        case 'leave':
          return visit(args)
        case 'list': {
          const place = (visitor) => (visitor.promotedAt ? 2 : visitor.askedAt ? 0 : 1)
          const list = [...visitors].sort((a, b) => place(a) - place(b) || (b.promotedAt ?? b.askedAt ?? b.lastSeenAt) - (a.promotedAt ?? a.askedAt ?? a.lastSeenAt))
            .map(({ login, ...visitor }) => ({ ...visitor, createdAt: iso(visitor.createdAt), lastSeenAt: iso(visitor.lastSeenAt), askedAt: iso(visitor.askedAt), promotedAt: iso(visitor.promotedAt), person: login ?? people.withEmail(visitor.email) }))
          return answer(list, list.map((visitor) => `${visitor.id} ${visitor.name}`).join('\n') || 'Nobody has tried the demo yet.', args)
        }
        case 'promote':
          return promote(args)
        case 'remove': {
          const visitor = visitors.find((other) => other.id === Number(args[2]))
          if (!visitor) return failed(`No visitor ${args[2]}. 'visitors list' shows them.`)
          visitors = visitors.filter((other) => other !== visitor)
          return answer(null, `Visitor ${visitor.id} is off the list.${visitor.login ? " Their sign-in stays: 'people delete' removes that." : ''}`, args)
        }
        default:
          return failed(`Unknown visitors command '${args[1]}'.`)
      }
    },
  }
}
