import { browserStore } from '../storage/local-store.ts'
import { toText } from './base64url.ts'

/**
 * The key behind a PIN or a pattern: made in this browser, which signs with it and never gives it out. The bot knows its public
 * half (Fund/DeviceKeys.cs in Beyond-Bot-Bybit), so a PIN somebody saw is worth nothing on another device.
 *
 * It is kept in the browser's own storage, also inside the desktop app: no bridge can carry a key like this one, and it has no
 * business in that app's file.
 */
const store = () => browserStore('app')
const at = (connectionId: string) => `pin-key:${connectionId}`
const SIGNING = { name: 'ECDSA', hash: 'SHA-256' } as const

/** Whether this browser can keep one: every current one can, on an https page. */
export const canKeepKey = () => typeof crypto !== 'undefined' && Boolean(crypto.subtle)

/** Makes this device's key for a connection, in place of one it had, and answers with its public half. */
export async function makeDeviceKey(connectionId: string): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])) as CryptoKeyPair
  await store().set(at(connectionId), pair)
  return toText(await crypto.subtle.exportKey('spki', pair.publicKey))
}

/** The text signed with this device's key; null when it has none (any more). */
export async function signWithDeviceKey(connectionId: string, text: string): Promise<string | null> {
  const pair = await store()
    .get<CryptoKeyPair>(at(connectionId))
    .catch(() => undefined)
  return pair ? toText(await crypto.subtle.sign(SIGNING, pair.privateKey, new TextEncoder().encode(text))) : null
}

export const forgetDeviceKey = (connectionId: string) =>
  store()
    .delete(at(connectionId))
    .catch(() => undefined)
