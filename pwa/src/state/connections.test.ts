import { beforeEach, describe, expect, it } from 'vitest'
import { loadRuns } from '../backtest/saved.ts'
import { cachedPack } from '../engine/pack.ts'
import { useConnections, type SignedInPerson } from './connections.ts'
import { db } from './db.ts'

const KEY = 'k'.repeat(48)
const PASS = 'correct horse battery'
const reload = async () => {
  // A reload: memory is gone, only what the device stored comes back.
  useConnections.setState({ keys: {}, loaded: false })
  await useConnections.getState().load()
}
const connection = (id: string) => useConnections.getState().connections.find((c) => c.id === id)!

beforeEach(async () => {
  for (const c of useConnections.getState().connections) await useConnections.getState().remove(c.id)
})

describe('remember me and locking a bot', () => {
  it('remember me keeps the key with the device key, so the bot opens after a reload without a passphrase', async () => {
    const { id } = await useConnections.getState().add({ name: 'Bot', url: 'https://bot.test:8443', key: KEY, storage: 'device' })

    await reload()

    expect(useConnections.getState().keys[id]).toBe(KEY)
  })

  it('locking a remembered bot seals its key under a passphrase, and it stays locked after a reload', async () => {
    const { id } = await useConnections.getState().add({ name: 'Bot', url: 'https://bot.test:8443', key: KEY, storage: 'device' })

    await useConnections.getState().lockWith(id, PASS)
    expect(useConnections.getState().keys[id]).toBeUndefined()
    await reload()

    expect(useConnections.getState().keys[id]).toBeUndefined()
    expect(connection(id)).toMatchObject({ storage: 'passphrase', relock: true })
  })

  it('unlocking a locked remembered bot remembers it again', async () => {
    const { id } = await useConnections.getState().add({ name: 'Bot', url: 'https://bot.test:8443', key: KEY, storage: 'device' })
    await useConnections.getState().lockWith(id, PASS)

    await useConnections.getState().unlock(id, PASS)
    await reload()

    expect(useConnections.getState().keys[id]).toBe(KEY)
    expect(connection(id)).toMatchObject({ storage: 'device', relock: false })
  })

  it('a bot kept with a passphrase can be switched to remember me while it is open', async () => {
    const { id } = await useConnections.getState().add({ name: 'Bot', url: 'https://bot.test:8443', key: KEY, storage: 'passphrase', passphrase: PASS })

    await useConnections.getState().remember(id)
    await reload()

    expect(useConnections.getState().keys[id]).toBe(KEY)
  })

  it('locking a bot kept with a passphrase only forgets the key', async () => {
    const { id } = await useConnections.getState().add({ name: 'Bot', url: 'https://bot.test:8443', key: KEY, storage: 'passphrase', passphrase: PASS })

    await useConnections.getState().lockWith(id, null)

    expect(useConnections.getState().keys[id]).toBeUndefined()
    expect(connection(id)).toMatchObject({ storage: 'passphrase' })
    await useConnections.getState().unlock(id, PASS)
    expect(useConnections.getState().keys[id]).toBe(KEY)
  })
})

describe('a person signing in', () => {
  const URL = 'https://fund.test:8443'
  const olga: SignedInPerson = { login: 'olga', name: 'Olga Example', role: 'owner', device: 'Chrome on macOS', trusted: true }
  const signIn = (token: string, { person = olga, url = URL, remember = true } = {}) => useConnections.getState().addPerson({ url, token, person, remember })
  /** What this device keeps for a sign-in: a saved backtest, the strategies, and an answer for starting offline. */
  const keepThingsFor = async (id: string) => {
    await db.set(`runs:${id}:r1`, { id: 'r1', at: 1 })
    await db.set(`pack:${id}`, { version: '2.13.0', strategies: ['sample'] })
    await db.set(`cache:${id}:portfolio`, { key: [], data: {} })
  }
  const kept = async (id: string) => ({ runs: (await loadRuns(id)).length, pack: (await cachedPack(id)) !== undefined, answers: (await db.prefixed(`cache:${id}:`)).length })

  it('again, after their sign-in ended, keeps what this device saved for them and opens with the new token', async () => {
    const first = await signIn('bbp_1')
    await keepThingsFor(first.id)

    const second = await signIn('bbp_2')
    await reload()

    expect(second.id).toBe(first.id)
    expect(useConnections.getState().connections).toHaveLength(1)
    expect(await kept(second.id)).toEqual({ runs: 1, pack: true, answers: 1 })
    expect(useConnections.getState().keys[second.id]).toBe('bbp_2')
  })

  it('again without "Remember me" forgets the token kept the first time', async () => {
    const { id } = await signIn('bbp_1')

    await signIn('bbp_2', { remember: false })
    expect(useConnections.getState().keys[id]).toBe('bbp_2')
    await reload()

    expect(useConnections.getState().keys[id]).toBeUndefined()
    expect(connection(id)).toMatchObject({ storage: 'session', sealed: null })
  })

  it('again, instead of typing the passphrase they locked the app with, opens it without one from then on', async () => {
    const { id } = await signIn('bbp_1')
    await useConnections.getState().lockWith(id, PASS)

    await signIn('bbp_2')
    await reload()

    expect(useConnections.getState().keys[id]).toBe('bbp_2')
    expect(connection(id)).toMatchObject({ storage: 'device', relock: false })
  })

  it('again follows what the fund says about them now, and remembers which accounts they reached', async () => {
    const { id } = await signIn('bbp_1')
    await useConnections.getState().update(id, { person: { ...olga, reach: ['demo'] } })

    await signIn('bbp_2', { person: { ...olga, name: 'Olga Smith', role: 'client', trusted: false } })

    // The accounts are kept so the app notices when they changed meanwhile (app/reach.ts).
    expect(connection(id)).toMatchObject({ name: 'Olga Smith', person: { name: 'Olga Smith', role: 'client', trusted: false, reach: ['demo'] } })
  })

  it('on a device someone else uses gets a connection of their own, and so does the same login at another server', async () => {
    const first = await signIn('bbp_1')
    await keepThingsFor(first.id)

    const sam = await signIn('bbp_2', { person: { ...olga, login: 'sam', name: 'Sam Example', role: 'staff' } })
    const elsewhere = await signIn('bbp_3', { url: 'https://other.test:8443' })

    expect(new Set([first.id, sam.id, elsewhere.id]).size).toBe(3)
    expect(await kept(sam.id)).toEqual({ runs: 0, pack: false, answers: 0 })
    expect(await kept(first.id)).toEqual({ runs: 1, pack: true, answers: 1 })
  })

  it('again becomes the newest sign-in and the one in use: the sign-in screen offers its server next time', async () => {
    const first = await signIn('bbp_1')
    await signIn('bbp_2', { url: 'https://other.test:8443' })

    await signIn('bbp_3')

    expect(useConnections.getState().connections.at(-1)!.id).toBe(first.id)
    expect(useConnections.getState().activeId).toBe(first.id)
  })

  it('again with the password keeps their fast way back, and without "Remember me" drops it', async () => {
    const { id } = await signIn('bbp_one')
    await useConnections.getState().update(id, { quick: { kind: 'passkey', key: 4 } })

    expect((await signIn('bbp_two')).quick).toEqual({ kind: 'passkey', key: 4 })
    expect((await signIn('bbp_three', { remember: false })).quick).toBeUndefined()
  })

  it('has no token left on the device once it is forgotten, and nothing shows before what runs at the start', async () => {
    const { id } = await signIn('bbp_one')
    await useConnections.getState().forgetToken(id, 'bbp_one')
    useConnections.setState({ loaded: false, connections: [], keys: {} })
    let atStart: { loaded: boolean; keys: Record<string, string>; people: number } | null = null
    await useConnections.getState().load(() => {
      const { loaded, keys, connections } = useConnections.getState()
      atStart = { loaded, keys, people: connections.length }
    })

    expect(atStart).toEqual({ loaded: false, keys: {}, people: 1 })
    expect(useConnections.getState().loaded).toBe(true)
  })

  it('and out again forgets everything this device kept for them', async () => {
    const { id } = await signIn('bbp_1')
    await keepThingsFor(id)

    await useConnections.getState().remove(id)

    expect(useConnections.getState().connections).toEqual([])
    expect(await kept(id)).toEqual({ runs: 0, pack: false, answers: 0 })
  })
})
