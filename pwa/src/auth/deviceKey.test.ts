import { afterEach, describe, expect, it, vi } from 'vitest'
import { browserStore } from '../storage/local-store.ts'
import { toBytes } from './base64url.ts'
import { forgetDeviceKey, makeDeviceKey, signWithDeviceKey } from './deviceKey.ts'
import { tooEasy } from './secrets.ts'
import { waysHere } from './ways.ts'

afterEach(() => {
  delete window.beyondBotDesktop
})

const signedBy = async (publicKey: string, text: string, signature: string) =>
  crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    await crypto.subtle.importKey('spki', toBytes(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']),
    toBytes(signature),
    new TextEncoder().encode(text),
  )

describe('this device’s key', () => {
  it('signs for its connection, and for no other', async () => {
    const publicKey = await makeDeviceKey('a')
    const signature = (await signWithDeviceKey('a', 'beyond-pin-1\nc_1\n4'))!

    expect(await signedBy(publicKey, 'beyond-pin-1\nc_1\n4', signature)).toBe(true)
    expect(await signedBy(publicKey, 'beyond-pin-1\nc_1\n5', signature)).toBe(false)
    expect(await signWithDeviceKey('b', 'x')).toBeNull()
  })

  it('cannot be taken out of the browser', async () => {
    await makeDeviceKey('a')
    const pair = (await browserStore('app').get<CryptoKeyPair>('pin-key:a'))!

    expect(pair.privateKey.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('pkcs8', pair.privateKey)).rejects.toThrow()
  })

  it('stays in the page in the desktop app, which offers it in place of a passkey', async () => {
    const set = vi.fn(async () => {})
    window.beyondBotDesktop = { storage: 'sqlite', get: async () => null, set, delete: async () => {}, keys: async () => [] }
    await makeDeviceKey('a')

    expect(await signWithDeviceKey('a', 'x')).not.toBeNull()
    expect(set).not.toHaveBeenCalled()
    expect(await waysHere()).toEqual({ passkey: false, secret: true })
  })

  it('is another one each time, and gone once forgotten', async () => {
    const first = await makeDeviceKey('a')
    expect(await makeDeviceKey('a')).not.toBe(first)
    await forgetDeviceKey('a')

    expect(await signWithDeviceKey('a', 'x')).toBeNull()
  })
})

describe('a PIN anybody would try', () => {
  it.each(['000000', '111111', '123456', '012345', '654321', '987654'])('%s is refused', (pin) => expect(tooEasy('pin', pin)).toMatch(/first PINs/))
  it.each(['294817', '012943', '112233', '123457', '135791'])('%s is not', (pin) => expect(tooEasy('pin', pin)).toBeNull())
})
