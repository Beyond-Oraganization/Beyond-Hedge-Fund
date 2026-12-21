import { FUND } from '../app/brand.ts'
import { desktopBridge } from '../storage/local-store.ts'

/**
 * Passkeys in the browser: a key this phone or computer keeps, and opens with a fingerprint, a face or its own code. The bot
 * asks the question (`signin --start`, `keys options`), the device signs it, and the bot checks the answer
 * (Fund/KeySignIn.cs and Api/DotNetPasskeys.cs in Beyond-Bot-Bybit).
 *
 * The questions and answers are taken apart and built here, field by field: the browser's own JSON helpers are missing in
 * older browsers, and some password managers break them.
 */
export type PasskeyQuestion = {
  challenge: string
  timeout?: number
  rpId?: string
  rp?: { id?: string; name: string }
  user?: { id: string; name: string; displayName: string }
  pubKeyCredParams?: PublicKeyCredentialParameters[]
  excludeCredentials?: { type: 'public-key'; id: string }[]
  authenticatorSelection?: AuthenticatorSelectionCriteria
}

/**
 * How asking the device ended. `failed` is a refused finger, a cancelled prompt, no passkey here or a timeout: the browser does
 * not say which, on purpose. `already`: this device has a key for the person. `stopped`: this app ended the question itself.
 */
export type Asked = { kind: 'answer'; answer: string } | { kind: 'failed' } | { kind: 'already' } | { kind: 'stopped' }

const toText = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const toBytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** The answer as the bot takes it: the JSON of the browser's credential, in base64url. */
const pack = (credential: PublicKeyCredential, response: Record<string, unknown>) =>
  toText(new TextEncoder().encode(JSON.stringify({ id: credential.id, rawId: toText(credential.rawId), type: credential.type, clientExtensionResults: {}, response })))

const within = <T>(promise: Promise<T>, ms: number, otherwise: T) => Promise.race([promise, new Promise<T>((done) => setTimeout(() => done(otherwise), ms))])

const available = () => typeof PublicKeyCredential !== 'undefined' && Boolean(navigator.credentials)

/**
 * Whether this phone or computer can keep a passkey by itself. Not the desktop app: macOS asks for a signed one there. Some
 * browsers never answer, so two seconds without one is a no.
 */
export async function canKeepPasskey(): Promise<boolean> {
  if (!available() || desktopBridge()) return false
  try {
    return await within(PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(), 2000, false)
  } catch {
    return false
  }
}

/** Whether a login field here can offer the passkeys this device has. */
export async function canOfferInField(): Promise<boolean> {
  if (!available() || desktopBridge()) return false
  try {
    return (await PublicKeyCredential.isConditionalMediationAvailable?.()) ?? false
  } catch {
    return false
  }
}

// A page has one question open at a time, and a login field's waits for as long as the page does: whoever asks next ends it.
let open: AbortController | null = null
let ending: Promise<void> | null = null

/** Ends the question that is open, if any. */
export function stopAsking() {
  if (!open) return
  open.abort()
  open = null
  // The browser lets go of it a turn later; before that it answers "a request is already pending".
  ending = new Promise((done) =>
    setTimeout(() => {
      ending = null
      done()
    }),
  )
}

async function alone(ask: (signal: AbortSignal) => Promise<string>): Promise<Asked> {
  stopAsking()
  if (ending) await ending
  const mine = (open = new AbortController())
  try {
    return { kind: 'answer', answer: await ask(mine.signal) }
  } catch (error) {
    if (mine.signal.aborted) return { kind: 'stopped' }
    return { kind: (error as Error)?.name === 'InvalidStateError' ? 'already' : 'failed' }
  } finally {
    if (open === mine) open = null
  }
}

async function get(question: PasskeyQuestion, signal: AbortSignal, mediation?: CredentialMediationRequirement): Promise<string> {
  const credential = (await navigator.credentials.get({
    signal,
    ...(mediation ? { mediation } : {}),
    // No key is named, although this device may know its own: the answer then has to say whose key it is, which the bot checks.
    publicKey: { challenge: toBytes(question.challenge), rpId: question.rpId, timeout: question.timeout, userVerification: 'required', allowCredentials: [] },
  })) as PublicKeyCredential
  const { clientDataJSON, authenticatorData, signature, userHandle } = credential.response as AuthenticatorAssertionResponse
  return pack(credential, {
    clientDataJSON: toText(clientDataJSON),
    authenticatorData: toText(authenticatorData),
    signature: toText(signature),
    userHandle: userHandle ? toText(userHandle) : null,
  })
}

/** Asks for a passkey of this device now, after a press: iPhones refuse a prompt nobody asked for. */
export const askForPasskey = (question: PasskeyQuestion) => alone((signal) => get(question, signal))

/** Has the login field offer this device's passkeys, until one is chosen or `stopAsking`. */
export const offerInField = (question: PasskeyQuestion) => alone((signal) => get(question, signal, 'conditional'))

/** Makes a passkey on this device, after a press. */
export const makePasskey = (question: PasskeyQuestion) =>
  alone(async (signal) => {
    const credential = (await navigator.credentials.create({
      signal,
      publicKey: {
        challenge: toBytes(question.challenge),
        // The name the device shows and files it under; the bot knows only its address.
        rp: { id: question.rp?.id, name: FUND },
        user: { id: toBytes(question.user!.id), name: question.user!.name, displayName: question.user!.displayName },
        pubKeyCredParams: question.pubKeyCredParams ?? [],
        excludeCredentials: (question.excludeCredentials ?? []).map(({ id }) => ({ type: 'public-key', id: toBytes(id) })),
        authenticatorSelection: question.authenticatorSelection,
        timeout: question.timeout,
        attestation: 'none',
      },
    })) as PublicKeyCredential
    const response = credential.response as AuthenticatorAttestationResponse
    return pack(credential, {
      clientDataJSON: toText(response.clientDataJSON),
      attestationObject: toText(response.attestationObject),
      transports: response.getTransports?.() ?? [],
    })
  })
