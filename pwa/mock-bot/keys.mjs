// The mock bot's sign-in keys (Fund/KeySignIn.cs and Fund/SignInKeys.cs in Beyond-Bot-Bybit): the challenges it hands out, the
// passkeys people added, and what it says when something is wrong. It checks the challenge, the address and which key answered;
// not the signature, which the bot's own tests do with real cryptography.
import { randomBytes } from 'node:crypto'

const LIFETIME = 5 * 60_000
const FRESH = 10 * 60_000
const MOST = 10

export const TOO_LATE = 'That took too long, or was used already. Try again.'
export const NOT_THIS_PASSKEY = "This passkey doesn't work here. Sign in with your password."
export const NOT_ADDED = 'This device could not be set up. Try again.'
export const NEEDS_CODE = 'Give a code of your code app too (--code): this sign-in is not a new one.'

const text = (value) => Buffer.from(value).toString('base64url')
const iso = (at) => new Date(at).toISOString()

/** The browser's answer (base64url of its JSON) and the challenge it signed, or null when it is not one. */
function read(answer, type) {
  try {
    const credential = JSON.parse(Buffer.from(answer, 'base64url').toString('utf8'))
    const client = JSON.parse(Buffer.from(credential.response.clientDataJSON, 'base64url').toString('utf8'))
    return client.type === type ? { credential, client } : null
  } catch {
    return null
  }
}

export function createKeys(now = () => Date.now()) {
  const open = new Map() // challenge id → { purpose, login, app, challenge, endsAt }
  let keys = []
  let next = 1

  /** A question as the bot asks it: `passkey` is what the browser's passkey functions take, its bytes in base64url. */
  const issue = (purpose, login, app, passkey) => {
    const id = `c_${randomBytes(24).toString('base64url')}`
    const challenge = randomBytes(32).toString('base64url')
    const endsAt = now() + LIFETIME
    open.set(id, { purpose, login, app, challenge, endsAt })
    return { id, endsAt: iso(endsAt), passkey: { challenge, timeout: 300000, ...passkey } }
  }
  const take = (id, purpose, login = null) => {
    const challenge = open.get(id)
    open.delete(id)
    return challenge && challenge.endsAt > now() && challenge.purpose === purpose && challenge.login === login ? challenge : null
  }
  const view = (key, session) => ({ id: key.id, kind: key.kind, name: key.name, createdAt: iso(key.createdAt), lastUsedAt: key.lastUsedAt ? iso(key.lastUsedAt) : null, synced: key.synced, thisDevice: key.id === session.key })
  const of = (login) => keys.filter((key) => key.login === login)

  return {
    countOf: (login) => of(login).length,
    list: (login, session) => of(login).map((key) => view(key, session)),
    /** A reset, a deletion: every key of theirs. */
    forget(login) {
      keys = keys.filter((key) => key.login !== login)
    },

    /** `signin --start`: says nothing about who has a key. */
    askToSignIn: (app) => issue('signIn', null, app, { rpId: new URL(app).hostname, allowCredentials: [], userVerification: 'required', hints: [] }),

    /** The key that answered, or the bot's refusal. */
    signIn(id, answer) {
      const challenge = take(id, 'signIn')
      if (!challenge) return { refusal: TOO_LATE }
      const got = read(answer, 'webauthn.get')
      const key = got && got.client.challenge === challenge.challenge && got.client.origin === challenge.app ? keys.find((k) => k.credential === got.credential.id) : null
      // Whose key it says it is has to be whose it is.
      if (!key || got.credential.response.userHandle !== text(key.login)) return { refusal: NOT_THIS_PASSKEY }
      key.lastUsedAt = now()
      return { key }
    },

    /** `keys options`: why not, or the question. `code`: null, or whether the code given was right. */
    askToAdd(person, session, app, code) {
      if (of(person.login).length >= MOST) return { refusal: `You have ${MOST} ways to sign in already; remove one first.` }
      if (code === false) return { refusal: 'Invalid code.' }
      if (code === null && now() - session.createdAt > FRESH) return { refusal: NEEDS_CODE }
      return {
        challenge: issue('addKey', person.login, app, {
          rp: { name: new URL(app).hostname, id: new URL(app).hostname },
          user: { id: text(person.login), name: person.login, displayName: person.name },
          pubKeyCredParams: [-7, -37, -35, -38, -39, -257, -36, -258, -259].map((alg) => ({ type: 'public-key', alg })),
          excludeCredentials: of(person.login).map((key) => ({ type: 'public-key', id: key.credential, transports: ['internal'] })),
          authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
          hints: [], attestation: 'none', attestationFormats: [],
        }),
      }
    },

    /** `keys add --passkey`. The sign-in open on the device counts as the key's from now on. */
    add(person, session, id, answer, name) {
      const challenge = take(id, 'addKey', person.login)
      if (!challenge) return { refusal: TOO_LATE }
      const made = read(answer, 'webauthn.create')
      if (!made || made.client.challenge !== challenge.challenge || made.client.origin !== challenge.app || keys.some((key) => key.credential === made.credential.id)) return { refusal: NOT_ADDED }
      if (!name?.trim() || name.trim().length > 100) return { refusal: 'Give the device a name of 1 to 100 characters (--name).' }
      const key = { id: next++, login: person.login, kind: 'passkey', name: name.trim(), credential: made.credential.id, createdAt: now(), lastUsedAt: null, synced: false }
      keys.push(key)
      session.key ??= key.id
      return { key: view(key, session) }
    },

    rename(login, id, name) {
      const key = of(login).find((k) => k.id === id)
      if (!key) return null
      key.name = name.trim()
      return key
    },

    /** Takes the key away; its sign-ins end with it (people.mjs). */
    remove(login, id) {
      const key = of(login).find((k) => k.id === id)
      keys = keys.filter((k) => k !== key)
      return key ?? null
    },
  }
}
