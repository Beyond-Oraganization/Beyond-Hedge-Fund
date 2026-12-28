import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { forgetDeviceKey } from '../auth/deviceKey.ts'
import { clearRuns } from '../backtest/saved.ts'
import type { SecretKind } from '../auth/secrets.ts'
import { forgetPack } from '../engine/pack.ts'
import { db } from './db.ts'
import { seal, unseal, type Sealed } from './vault.ts'
import { t } from '../language/index.ts'

/**
 * How the API key is kept: sealed under a passphrase, sealed with a device key ("remember me": the bot opens
 * without asking), or not at all.
 */
export type KeyStorage = 'passphrase' | 'device' | 'session'

/** Who a person's sign-in is (the fund's people sign in with their own login; others connect with the API key). */
export type PersonRole = 'owner' | 'staff' | 'client'
/** `trusted`: staff and the owner always; a client the fund trusts with its strategies (`me --json`, bot 2.4.0), who then gets the strategy pack. */
/**
 * `reach`: the trading accounts the person may reach, as `me --json` last said (bot 2.11.0 with Beyond-Bot-Bybit#41). The app
 * reads it again every half minute and forgets what it remembered when it changes (the fund linked or unlinked an account).
 */
export type SignedInPerson = { login: string; name: string; role: PersonRole; device?: string | null; trusted?: boolean; reach?: string[] }

/**
 * How a person comes back on this device without their password (src/auth). `key` is the bot's number for it, null when this
 * device does not know it: the passkey was there before the app, from another of their devices.
 */
export type FastWay = { kind: 'passkey'; key: number | null } | { kind: SecretKind; key: number }

/** Something the demo suggests to try. */
export type DemoStep = 'start' | 'skip' | 'statement'

/** A visitor's demo on this device (src/demo): who they say they are, what the fund was told, and how far they skipped ahead. */
export type DemoVisit = {
  email: string
  /** They agreed that the fund writes to them about becoming a client. */
  mayWrite: boolean
  /** Which prices this demo got. */
  seed: number
  /** The days they skipped, in milliseconds. */
  skipped: number
  tried: DemoStep[]
  /** What the bot gave this device to come back with; null until it could be reached. */
  token: string | null
  toldAt: number | null
  askedAt: number | null
  /** The bot knows that they asked. */
  askTold: boolean
}

/** Where a demo's connection points: nowhere. api/client.ts answers it on the device. */
export const DEMO_URL = 'demo:'
const DEMO_KEY = 'demo'

export type Connection = {
  id: string
  name: string
  url: string
  storage: KeyStorage
  sealed: Sealed | null
  addedAt: number
  lastOkAt?: number
  botVersion?: string | null
  /** Locked with "Lock the bot" while remembered: unlocking with the passphrase remembers it again. */
  relock?: boolean
  /** A person's sign-in: the key is then their token (bbp_…), not the API key. */
  person?: SignedInPerson
  /** A person's fast way back on this device; with it, an ended or locked sign-in opens Welcome back. */
  quick?: FastWay
  /** The demo of somebody who is not a client yet; its `person` is made up too. */
  demo?: DemoVisit
}

/**
 * What a person's sign-in gives this device: the server, their token, who they are, whether to remember them here, and the fast
 * way they came in with, if they did.
 */
export type NewSignIn = { url: string; token: string; person: SignedInPerson; remember: boolean; quick?: FastWay }

type Saved = { connections: Connection[]; activeId: string | null; tokens?: Record<string, string> }

type ConnectionState = Saved & {
  loaded: boolean
  /** Unsealed API keys, in memory only. */
  keys: Record<string, string>
  /**
   * Each bot's connection token: what its first login answered with, sent with every command so the bot knows
   * which trading accounts this device signed in to. Kept on the device (useless without the API key) until the
   * bot says it expired; a restart of the bot forgets it too.
   */
  tokens: Record<string, string>
  setToken: (id: string, token: string | null) => Promise<void>
  /** Reads what this device keeps. `opening` runs once it is known, before any screen shows it (auth/lock.ts locks then). */
  load: (opening?: () => void) => Promise<void>
  add: (input: { name: string; url: string; key: string; storage: KeyStorage; passphrase?: string }) => Promise<Connection>
  /**
   * A person's sign-in to the fund's server: their token kept like a key, with the device key (remember me) or for this
   * visit only. The same person signing in to the same server again keeps their connection, and so everything this device
   * saved under it: only `remove` (signing out) forgets that. Screens sign in with `signInPerson` (api/bot.ts).
   */
  addPerson: (input: NewSignIn) => Promise<Connection>
  /**
   * Forgets a person's token, in memory and on the device, and keeps everything else of theirs: they come back with their fast
   * way or their password. Only while it is still this one: a refusal of an old token must not end a new sign-in.
   */
  forgetToken: (id: string, token: string) => Promise<void>
  /** Forgets a person's fast way back on this device, and the key behind their PIN: they come back with their password. */
  forgetFastWay: (id: string) => Promise<void>
  /** Opens a demo for a visitor, in place of one this device had. */
  addDemo: (visitor: { name: string; email: string; mayWrite: boolean }) => Promise<Connection>
  updateDemo: (id: string, patch: Partial<DemoVisit>) => Promise<void>
  update: (id: string, patch: Partial<Omit<Connection, 'id'>>) => Promise<void>
  replaceKey: (id: string, key: string, storage: KeyStorage, passphrase?: string) => Promise<void>
  remove: (id: string) => Promise<void>
  setActive: (id: string | null) => Promise<void>
  unlock: (id: string, passphrase: string) => Promise<void>
  enterKey: (id: string, key: string) => void
  lock: () => void
  /**
   * Locks one bot. A remembered bot gets its key sealed under `passphrase` until it is unlocked with it (then it
   * is remembered again); a bot kept with a passphrase (`passphrase` null) or not kept only forgets the key.
   */
  lockWith: (id: string, passphrase: string | null) => Promise<void>
  /** Remember me: keeps the open key with the device key, so the bot opens without a passphrase. */
  remember: (id: string) => Promise<void>
}

const SAVED = 'connections'
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`)

/** The bot's address, as typed: https://IP:8443 is the usual form; a bare host gets https://. */
export function normalizeUrl(input: string): string {
  const value = input.trim()
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`
  const url = new URL(withScheme)
  return url.toString().replace(/\/$/, url.pathname === '/' ? '' : '/')
}

export const useConnections = create<ConnectionState>((set, get) => {
  const save = () => db.set(SAVED, { connections: get().connections, activeId: get().activeId, tokens: get().tokens } satisfies Saved)

  return {
    loaded: false,
    connections: [],
    activeId: null,
    keys: {},
    tokens: {},

    async load(opening) {
      const saved = (await db.get<Saved>(SAVED)) ?? { connections: [], activeId: null }
      const keys: Record<string, string> = {}
      for (const connection of saved.connections) {
        if (connection.demo) keys[connection.id] = DEMO_KEY
        else if (connection.storage === 'device' && connection.sealed) {
          try {
            keys[connection.id] = await unseal(connection.id, connection.sealed)
          } catch {
            // the device key is gone (storage cleared): the key must be entered again
          }
        }
      }
      set({ connections: saved.connections, activeId: saved.activeId, tokens: saved.tokens ?? {}, keys })
      opening?.()
      set({ loaded: true })
    },

    async add({ name, url, key, storage, passphrase }) {
      const id = newId()
      const sealed = storage === 'session' ? null : await seal(id, key.trim(), storage === 'passphrase' ? (passphrase ?? '') : null)
      const connection: Connection = { id, name: name.trim() || new URL(normalizeUrl(url)).host, url: normalizeUrl(url), storage, sealed, addedAt: Date.now() }
      set({ connections: [...get().connections, connection], activeId: id, keys: { ...get().keys, [id]: key.trim() } })
      await save()
      return connection
    },

    async addPerson({ url, token, person, remember, quick }) {
      const address = normalizeUrl(url)
      const before = get().connections.find((c) => c.person?.login === person.login && c.url === address)
      const id = before?.id ?? newId()
      // The token of the sign-in before goes either way: replaced by this one's, or by none when it is for this visit only.
      const sealed = remember ? await seal(id, token, null) : null
      const connection: Connection = {
        ...before,
        id,
        name: person.name,
        url: address,
        storage: remember ? 'device' : 'session',
        sealed,
        relock: false,
        addedAt: Date.now(),
        // `reach` stays until `me` says otherwise: a change since the last sign-in is how the app knows to forget old answers.
        person: { ...before?.person, ...person },
        // A sign-in for this visit only leaves nothing behind, and so no way back either.
        quick: remember ? (quick ?? before?.quick) : undefined,
      }
      // Whoever has a sign-in needs no demo any more.
      for (const demo of get().connections.filter((c) => c.demo)) await get().remove(demo.id)
      // Last in the list is the newest sign-in, whose server the sign-in screen offers.
      set({ connections: [...get().connections.filter((c) => c.id !== id), connection], activeId: id, keys: { ...get().keys, [id]: token } })
      await save()
      if (!connection.quick) await forgetDeviceKey(id)
      return connection
    },

    async forgetToken(id, token) {
      if (get().keys[id] !== token) return
      const keys = { ...get().keys }
      delete keys[id]
      set({ keys, connections: get().connections.map((c) => (c.id === id ? { ...c, sealed: null } : c)) })
      await save()
    },

    async addDemo({ name, email, mayWrite }) {
      for (const before of get().connections.filter((c) => c.demo)) await get().remove(before.id)
      const id = newId()
      const demo: DemoVisit = { email, mayWrite, seed: Math.floor(Math.random() * 2 ** 31), skipped: 0, tried: [], token: null, toldAt: null, askedAt: null, askTold: false }
      const connection: Connection = { id, name, url: `${DEMO_URL}${id}`, storage: 'device', sealed: null, addedAt: Date.now(), person: { login: 'visitor', name, role: 'client', device: null, trusted: false }, demo }
      set({ connections: [...get().connections, connection], activeId: id, keys: { ...get().keys, [id]: DEMO_KEY } })
      await save()
      return connection
    },

    async updateDemo(id, patch) {
      set({ connections: get().connections.map((c) => (c.id === id && c.demo ? { ...c, demo: { ...c.demo, ...patch } } : c)) })
      await save()
    },

    async forgetFastWay(id) {
      await get().update(id, { quick: undefined })
      await forgetDeviceKey(id)
    },

    async update(id, patch) {
      set({ connections: get().connections.map((c) => (c.id === id ? { ...c, ...patch, url: patch.url ? normalizeUrl(patch.url) : c.url } : c)) })
      await save()
    },

    async replaceKey(id, key, storage, passphrase) {
      const sealed = storage === 'session' ? null : await seal(id, key.trim(), storage === 'passphrase' ? (passphrase ?? '') : null)
      set({ connections: get().connections.map((c) => (c.id === id ? { ...c, storage, sealed } : c)), keys: { ...get().keys, [id]: key.trim() } })
      await save()
    },

    async remove(id) {
      const connections = get().connections.filter((c) => c.id !== id)
      const keys = { ...get().keys }
      delete keys[id]
      const tokens = { ...get().tokens }
      delete tokens[id]
      set({ connections, keys, tokens, activeId: get().activeId === id ? (connections[0]?.id ?? null) : get().activeId })
      await save()
      // Everything this device remembered about that bot goes too.
      await db.delPrefixed(`cache:${id}:`)
      await db.del(`ticks:${id}`)
      await db.del(`activity:${id}`)
      await forgetPack(id)
      await clearRuns(id)
      await forgetDeviceKey(id)
      await db.del(`demo:world:${id}`)
    },

    async setToken(id, token) {
      if ((get().tokens[id] ?? null) === token) return
      const tokens = { ...get().tokens }
      if (token) tokens[id] = token
      else delete tokens[id]
      set({ tokens })
      await save()
    },

    async setActive(id) {
      set({ activeId: id })
      await save()
    },

    async unlock(id, passphrase) {
      const connection = get().connections.find((c) => c.id === id)
      if (!connection?.sealed) throw new Error(t`This connection has no stored key.`)
      const key = await unseal(id, connection.sealed, passphrase)
      set({ keys: { ...get().keys, [id]: key } })
      // Locked from "remember me": remember it again.
      if (connection.relock) await get().remember(id)
    },

    async lockWith(id, passphrase) {
      const connection = get().connections.find((c) => c.id === id)
      const key = get().keys[id]
      if (!connection) return
      if (connection.storage === 'device' && key && passphrase != null) {
        const sealed = await seal(id, key, passphrase)
        set({ connections: get().connections.map((c) => (c.id === id ? { ...c, storage: 'passphrase', sealed, relock: true } : c)) })
        await save()
      }
      const keys = { ...get().keys }
      delete keys[id]
      set({ keys })
    },

    async remember(id) {
      const key = get().keys[id]
      if (!key) throw new Error(t`Unlock this bot first.`)
      const sealed = await seal(id, key, null)
      set({ connections: get().connections.map((c) => (c.id === id ? { ...c, storage: 'device', sealed, relock: false } : c)) })
      await save()
    },

    enterKey(id, key) {
      set({ keys: { ...get().keys, [id]: key.trim() } })
    },

    /** Forgets every key that needs a passphrase or was only typed in (device-sealed keys stay open). */
    lock() {
      const keys: Record<string, string> = {}
      for (const connection of get().connections) {
        const key = get().keys[connection.id]
        if (key && connection.storage === 'device') keys[connection.id] = key
      }
      set({ keys })
    },
  }
})

export function useActive() {
  return useConnections(
    useShallow((state) => {
      const connection = state.connections.find((c) => c.id === state.activeId) ?? null
      return { connection, key: connection ? (state.keys[connection.id] ?? null) : null }
    }),
  )
}
