// The mock bot's people, as the real bot has them (Fund/ in Beyond-Bot-Bybit): signin with a password and a 6-digit
// code, a token (bbp_…) as the bearer afterwards, me and signout, and the policy of what each role may run
// (policy.mjs). Everyone's password is demo-password, except newbie's temporary one.
//
//   olga   owner    signed in before: password, then any 6-digit code but 000000
//   sam    staff    the same
//   carol  client   the same; reaches the demo account (her client's)
//   newbie staff    first sign-in: temporary-1, then a password of their own, then adds the code app
//
// A code of 000000 is always wrong, so a test can see a refused code. Each can add passkeys (keys.mjs) and come back with one.
import { randomBytes } from 'node:crypto'
import { createKeys, NEEDS_CODE, NOT_THIS_DEVICE, NOT_THIS_PASSKEY } from './keys.mjs'
import { option, refusalFor, seesStrategies } from './policy.mjs'

export { seesStrategies }

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const PREFIX = 'bbp_'

const PEOPLE = () => [
  { login: 'olga', name: 'Olga Example', email: null, role: 'owner', password: 'demo-password', mustChange: false, codeSet: true },
  { login: 'sam', name: 'Sam Example', email: null, role: 'staff', password: 'demo-password', mustChange: false, codeSet: true },
  { login: 'carol', name: 'Carol Example', email: 'carol@example.com', role: 'client', password: 'demo-password', mustChange: false, codeSet: true },
  { login: 'newbie', name: 'Newbie Example', email: null, role: 'staff', password: 'temporary-1', mustChange: true, codeSet: false },
]

const answer = (json, text, asJson) => ({ exitCode: 0, output: asJson ? JSON.stringify(json, null, 2) : text, blocks: [{ type: 'text', text }], error: null, json: asJson ? json : null })
const failed = (message, hint = null, code = null) => ({ exitCode: 1, output: message, blocks: [], error: { message, hint, ...(code && { code }) }, json: null })
/** The bot's error code of a key's refusal (Api/ErrorCodes.cs), or none. */
const codeOf = (refusal) => (refusal === NEEDS_CODE ? 'code-needed' : refusal === NOT_THIS_DEVICE || refusal === NOT_THIS_PASSKEY || /so it is removed/.test(refusal) ? 'key-gone' : null)
const refused = (refusal) => failed(refusal, null, codeOf(refusal))
/** Fund/People.cs AppLanguages: the four an app speaks, or none. */
export const language = (text) => {
  const code = text?.trim().toLowerCase()
  if (!code) return { code: null }
  if (['en', 'uk', 'pl', 'de'].includes(code)) return { code }
  return { refusal: code === 'ua' ? 'uk is Ukrainian; ua is the country.' : `'${text}' is not a language the app speaks: en, uk, pl or de.` }
}

/** `origins`: the addresses of the app the bot knows (BEYONDBOT_API_ORIGINS); any when not given. */
export function createPeople({ origins = () => true } = {}) {
  const people = PEOPLE()
  const keys = createKeys()
  const tokens = new Map() // token → { login, device, endsAt, createdAt, key }
  const used = new Map() // login → the last code used, so a code works once
  const failures = new Map() // login → wrong tries in a row

  const view = (person, session) => ({
    via: 'person', login: person.login, name: person.name, email: person.email, role: person.role, device: session?.device ?? null, endsAt: session?.endsAt ?? null,
    trusted: seesStrategies(person), language: person.language ?? null,
  })
  /** A code works once, and 000000 never. */
  const rightCode = (login, code) => {
    if (!/^\d{6}$/.test(code) || code === '000000' || used.get(login) === code) return false
    used.set(login, code)
    return true
  }
  /** Where every way to sign in ends: a token of the same kind and lifetime. */
  const signedIn = (person, device, asJson, key = null) => {
    const token = PREFIX + randomBytes(32).toString('base64url')
    const session = { login: person.login, device, endsAt: new Date(Date.now() + 12 * 3600_000).toISOString(), createdAt: Date.now(), key }
    tokens.set(token, session)
    return answer({ status: 'signedIn', token, endsAt: session.endsAt, person: view(person, session) }, `Signed in as ${person.login}. Token: ${token}`, asJson)
  }
  /** Ends the sign-ins that use a key which is gone. */
  const endFor = (key) => {
    for (const [token, session] of tokens) if (session.key === key) tokens.delete(token)
  }
  const NOT_THE_APP = '--app is not an address of the app (BEYONDBOT_API_ORIGINS).'
  /** `signin --start` and `signin --challenge`: no login, a key says who it is. */
  const signInWithKey = (args) => {
    const asJson = args.includes('--json')
    if (args.includes('--start')) {
      const app = option(args, '--app')
      if (!app || !origins(app)) return failed(app ? NOT_THE_APP : "Give the app's address: signin --start --app=<ORIGIN>.")
      const challenge = keys.askToSignIn(app)
      return answer({ status: 'challenge', challenge }, `Answer the challenge ${challenge.id}.`, asJson)
    }
    const challenge = option(args, '--challenge')
    const passkey = option(args, '--passkey'), device = option(args, '--key'), pin = option(args, '--pin'), signature = option(args, '--signature')
    if (!passkey && !(device && pin && signature)) return failed('Answer the challenge with --passkey, or with --key, --pin and --signature.')
    const { key, refusal, removed } = passkey ? keys.signIn(challenge, passkey) : keys.signInOnDevice(challenge, Number(device), pin, signature)
    if (removed) endFor(removed)
    if (refusal) return refused(refusal)
    const person = people.find((p) => p.login === key.login)
    return person.disabled ? failed('This login is disabled; ask the fund.') : signedIn(person, option(args, '--device'), asJson, key.id)
  }

  return {
    /** Tests only: ends every sign-in as time would, or makes them older. The keys stay. */
    endSignIns: () => tokens.clear(),
    ageSignIns(ms) {
      for (const session of tokens.values()) session.createdAt -= ms
    },

    /** `keys list|options|add|rename|remove` (Cli/Commands/KeysCommands.cs): a person's own. */
    keys(caller, args) {
      if (caller.kind !== 'person') return failed('keys are for people using the app with their own sign-in; the terminal and the API key are not signed in.')
      const { person, session } = caller
      const asJson = args.includes('--json')
      switch (args[1]) {
        case 'list': {
          const mine = keys.list(person.login, session)
          return answer(mine, mine.map((key) => `${key.id} ${key.kind} ${key.name}`).join('\n') || 'None yet: you sign in with your password and code.', asJson)
        }
        case 'options': {
          const app = option(args, '--app'), code = option(args, '--code')
          if (!app || !origins(app)) return failed(app ? NOT_THE_APP : "Give the app's address: --app=<ORIGIN>.")
          const { challenge, refusal } = keys.askToAdd(person, session, app, code === null ? null : rightCode(person.login, code))
          return refusal ? refused(refusal) : answer(challenge, `Add a key with the challenge ${challenge.id}.`, asJson)
        }
        case 'add': {
          const passkey = option(args, '--passkey'), challenge = option(args, '--challenge'), name = option(args, '--name')
          const given = { kind: option(args, '--kind'), secret: option(args, '--pin'), publicKey: option(args, '--public-key'), signature: option(args, '--signature'), name }
          if (!passkey && !(given.kind && given.secret && given.publicKey && given.signature)) return failed('Give --passkey, or --kind=pin|pattern with --pin, --public-key and --signature.')
          const { key, refusal } = passkey ? keys.add(person, session, challenge, passkey, name) : keys.addOnDevice(person, session, challenge, given)
          return refusal ? refused(refusal) : answer(key, `${key.name} can sign you in from now on, with a ${key.kind === 'pin' ? 'PIN' : key.kind}.`, asJson)
        }
        case 'rename':
        case 'remove': {
          const id = Number(args[2])
          if (args[1] === 'rename') {
            const key = keys.rename(person.login, id, option(args, '--name') ?? '')
            return key ? answer(null, `It is called ${key.name} now.`, false) : failed(`You have no key ${args[2]}; 'keys list' shows yours.`)
          }
          const key = keys.remove(person.login, id)
          if (!key) return failed(`You have no key ${args[2]}; 'keys list' shows yours.`)
          const here = session.key === id
          endFor(id)
          return answer(null, `Removed ${key.name}: it can no longer sign you in, and is signed out${here ? ', this device included' : ''}.`, false)
        }
        default:
          return failed(`Unknown keys command '${args[1]}'.`)
      }
    },

    /** The person a bearer token names, with their session; null for anything else (the API key is checked before). */
    authenticate(bearer) {
      if (!bearer?.startsWith(PREFIX)) return null
      const session = tokens.get(bearer)
      const person = session && people.find((p) => p.login === session.login)
      return person ? { person, session, token: bearer } : null
    },

    /** Why the person may not run these arguments (the real bot's message), or null when they may. */
    refusal: refusalFor,


    /** `people list|add|role|disable|enable|reset-code|reset-password` (Cli/Commands/PeopleCommands.cs), the owner's. */
    manage(args, by = null) {
      const asJson = args.includes('--json')
      const view = (p) => ({ login: p.login, name: p.name, email: p.email, role: p.role, mustChangePassword: p.mustChange, codeSet: p.codeSet, disabled: Boolean(p.disabled),
        createdAt: p.createdAt ?? '2026-11-01T09:00:00Z', sessions: [...tokens.values()].filter((t) => t.login === p.login).length, trusted: seesStrategies(p), keys: keys.countOf(p.login), language: p.language ?? null })
      const signOut = (login) => { for (const [token, session] of tokens) if (session.login === login) tokens.delete(token) }
      const sub = args[1]
      if (sub === 'list') return answer(people.map(view), people.map((p) => `${p.login} ${p.role}`).join('\n'), asJson)
      const login = args[2]?.toLowerCase()
      if (sub === 'add') {
        const name = option(args, '--name'), email = option(args, '--email'), role = option(args, '--role'), password = option(args, '--password')
        if (!login || !/^[A-Za-z0-9._-]+$/.test(login)) return failed("A login may only contain letters, digits, '.', '_' and '-'.")
        if (!role) return failed('Give --role owner, staff or client.')
        if (!['owner', 'staff', 'client'].includes(role)) return failed(`'${role}' is not a role: owner, staff or client.`)
        if (!name) return failed('Give --name.')
        if (name.length > 100) return failed('A name has 1 to 100 characters.')
        if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return failed('That does not look like an e-mail address.')
        if (!password) return failed('Give a temporary --password; their first sign-in replaces it.')
        if (password.length < 8) return failed('A password has at least 8 characters.')
        if (people.some((p) => p.login === login)) return failed(`The login '${args[2]}' is taken; choose another.`)
        people.push({ login, name, email: email ?? null, role, password, mustChange: true, codeSet: false, disabled: false, createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z') })
        return answer(null, `Added ${login} (${name}), ${role}. Give them the temporary password; at their first sign-in they choose their own and add their code app.`, false)
      }
      const person = people.find((p) => p.login === login)
      if (!person) return failed(`No person '${args[2] ?? ''}'. 'people list' shows who there is.`)
      switch (sub) {
        case 'role': {
          const role = args[3]
          if (!role) return failed('Give the role: people role <LOGIN> owner|staff|client.')
          if (!['owner', 'staff', 'client'].includes(role)) return failed(`'${role}' is not a role: owner, staff or client.`)
          person.trusted = person.role === role && Boolean(person.trusted)
          person.role = role
          return answer(null, `${login} is now ${role}.`, false)
        }
        case 'change': {
          const name = option(args, '--name'), email = option(args, '--email'), noEmail = args.includes('--no-email')
          if (name == null && email == null && !noEmail) return failed('Give what changes: --name, --email or --no-email.')
          if (name != null && (!name.trim() || name.trim().length > 100)) return failed('A name has 1 to 100 characters.')
          if (email != null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return failed('That does not look like an e-mail address.')
          if (name != null) person.name = name.trim()
          person.email = noEmail ? null : email != null ? email.trim() : person.email
          return answer(null, `${login} is now ${person.name}${person.email ? ` (${person.email})` : ', with no e-mail'}.`, false)
        }
        case 'delete': {
          if (!args.includes('--yes') && !args.includes('-y')) return failed(`Deleting ${login} is for good: add --yes. (people disable stops a sign-in and can be undone.)`)
          if (by && by === login) return failed('You cannot delete yourself: another owner, the terminal or the API key can.')
          if (person.role === 'owner' && people.filter((p) => p.role === 'owner').length === 1) return failed(`${login} is the fund's only owner: make someone else owner first.`)
          signOut(login)
          keys.forget(login)
          people.splice(people.indexOf(person), 1)
          return answer(null, `Deleted ${login} (${person.name}): they can no longer sign in, and are signed out everywhere. The audit log keeps what they did.`, false)
        }
        case 'trust': {
          const value = args[3]?.toLowerCase()
          if (value !== 'on' && value !== 'off') return failed('Give on or off: people trust <LOGIN> on|off.')
          if (person.role !== 'client') return failed(`${login} is ${person.role}: staff and the owner have the strategies by their role. Trust is for clients.`)
          person.trusted = value === 'on'
          return answer(null, person.trusted
            ? `${login} is trusted: from their next request they get the strategies' code, can backtest, and see how a strategy trades.`
            : `${login} is no longer trusted: from their next request they choose setups by name only. A copy of the strategies they fetched before stays on their device.`, false)
        }
        case 'disable':
          person.disabled = true
          signOut(login)
          return answer(null, `${login} cannot sign in, and is signed out everywhere.`, false)
        case 'enable':
          person.disabled = false
          return answer(null, `${login} can sign in again.`, false)
        case 'reset-code':
          person.codeSet = false
          signOut(login)
          keys.forget(login)
          return answer(null, `${login} is signed out; their next sign-in adds their code app again.`, false)
        case 'reset-password': {
          const password = option(args, '--password')
          if (!password) return failed('Give the temporary --password.')
          if (password.length < 8) return failed('A password has at least 8 characters.')
          person.password = password
          person.mustChange = true
          signOut(login)
          keys.forget(login)
          return answer(null, `${login} is signed out; their next sign-in replaces the temporary password.`, false)
        }
        default:
          return failed(`Unknown people command '${sub}'.`)
      }
    },

    /** Who has this e-mail, or null (for the demo's visitors). */
    withEmail: (email) => people.find((p) => p.email?.toLowerCase() === email)?.login ?? null,

    /** A person's role, or null when there is no such person (for the clients' rules). */
    roleOf: (login) => people.find((p) => p.login === login?.toLowerCase())?.role ?? null,

    signin(args) {
      if (args.includes('--start') || option(args, '--challenge')) return signInWithKey(args)
      const login = args[1]?.toLowerCase()
      const password = option(args, '--password')
      const newPassword = option(args, '--new-password')
      const code = option(args, '--code')
      const asJson = args.includes('--json')
      const person = people.find((p) => p.login === login)
      if ((failures.get(login) ?? 0) >= 5) return failed(`Too many attempts for '${args[1]}'; try again in 60 s.`)
      if (!password) return failed('Give the password: signin <LOGIN> --password <PASSWORD>.')
      if (person?.disabled) return failed('Invalid login or password.')
      if (!person || person.password !== password) {
        if (person) failures.set(login, (failures.get(login) ?? 0) + 1)
        return failed('Invalid login or password.')
      }
      if (person.mustChange) {
        if (!newPassword) return answer({ status: 'newPasswordRequired' }, 'The password is temporary: send it again with --new-password.', asJson)
        if (newPassword.length < 8) return failed('A password has at least 8 characters.')
        if (newPassword === password) return failed('Choose a password of your own, not the one you were given.')
        person.password = newPassword
        person.mustChange = false
      }
      if (!code) {
        return person.codeSet
          ? answer({ status: 'codeRequired' }, 'Send the 6-digit code of your code app with --code.', asJson)
          : answer({ status: 'codeSetup', secret: SECRET, link: `otpauth://totp/Beyond%20Hedge%20Fund:${person.login}?secret=${SECRET}&issuer=Beyond%20Hedge%20Fund&algorithm=SHA1&digits=6&period=30` },
              `Add Beyond Hedge Fund to your code app with this secret: ${SECRET}`, asJson)
      }
      if (!rightCode(login, code)) {
        failures.set(login, (failures.get(login) ?? 0) + 1)
        return failed('Invalid code.')
      }
      failures.delete(login)
      person.codeSet = true
      return signedIn(person, option(args, '--device'), asJson)
    },

    /** `me`, with the accounts the person reaches now and their client (`reach`), as the real bot answers it. */
    me(caller, args, reach = { accounts: null, client: null }) {
      const asJson = args.includes('--json')
      const given = option(args, '--language')
      if (given !== null) {
        if (caller.kind !== 'person') return failed('There is no person here to keep a language for: use people change <LOGIN> --language <CODE>.')
        const { code, refusal } = language(given)
        if (refusal) return failed(refusal)
        caller.person.language = code
      }
      if (caller.kind === 'person') return answer({ ...view(caller.person, caller.session), ...reach }, `${caller.person.name} (${caller.person.login}), ${caller.person.role}.`, asJson)
      return answer({ via: 'apiKey', login: null, name: null, email: null, role: 'owner', device: null, endsAt: null, trusted: true, accounts: null, client: null }, 'The owner, through the API key.', asJson)
    },

    signout(caller, args) {
      if (caller.kind !== 'person') return failed('signout is for people using the app with their own sign-in; the terminal and the API key are not signed in.')
      if (args.includes('--all')) {
        let ended = 0
        for (const [token, session] of tokens) if (session.login === caller.person.login) ended += tokens.delete(token) ? 1 : 0
        const removed = keys.forgetSecrets(caller.person.login)
        return answer(null, `Signed out on ${ended} device(s).${removed ? ' Their PINs and patterns are removed.' : ''}`, false)
      }
      tokens.delete(caller.token)
      return answer(null, 'Signed out.', false)
    },
  }
}
