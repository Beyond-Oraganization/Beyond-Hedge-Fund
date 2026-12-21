import { vi } from 'vitest'

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (value: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(value)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

/**
 * A phone in place of the browser's passkey functions, which jsdom does not have: it keeps the passkeys made on it and answers
 * with the newest. It signs nothing; the mock bot checks the question and the key, the real bot's own tests the signature.
 */
export function pretendDevice({ canKeep = true, inField = false } = {}) {
  const kept: { id: string; user: Uint8Array }[] = []
  const device = {
    kept,
    /** What the next prompt does instead of answering: `NotAllowedError` is a refused finger or a cancelled prompt. */
    refuses: null as string | null,
    /** The options of every question asked, newest last. */
    asked: [] as (CredentialCreationOptions | CredentialRequestOptions)[],
    /** Answers the question the login field has open, as if its passkey were chosen. */
    choose: () => {},
  }
  const refuse = () => {
    const name = device.refuses
    device.refuses = null
    if (name) throw new DOMException('refused', name)
  }
  const credential = (id: string, type: string, challenge: BufferSource, extra: object) => ({
    id,
    rawId: bytes(id),
    type: 'public-key',
    response: { clientDataJSON: bytes(JSON.stringify({ type, challenge: text(challenge as Uint8Array), origin: location.origin })), ...extra },
  })
  const answer = (challenge: BufferSource) => {
    const key = kept.at(-1)
    if (!key) throw new DOMException('no passkey here', 'NotAllowedError')
    return credential(key.id, 'webauthn.get', challenge, { authenticatorData: bytes('a'), signature: bytes('s'), userHandle: key.user })
  }

  vi.stubGlobal('PublicKeyCredential', {
    isUserVerifyingPlatformAuthenticatorAvailable: async () => canKeep,
    isConditionalMediationAvailable: async () => inField,
  })
  // Only this part of `navigator`: jsdom's others work on the real one alone. Without PublicKeyCredential nothing asks it.
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: {
      async create(options: CredentialCreationOptions) {
        device.asked.push(options)
        refuse()
        const { user, challenge, excludeCredentials = [] } = options.publicKey!
        if (excludeCredentials.some(({ id }) => kept.some((key) => key.id === text(id as Uint8Array)))) throw new DOMException('here already', 'InvalidStateError')
        const id = text(crypto.getRandomValues(new Uint8Array(16)))
        kept.push({ id, user: user.id as Uint8Array })
        return credential(id, 'webauthn.create', challenge, { attestationObject: bytes('o') })
      },
      async get(options: CredentialRequestOptions) {
        device.asked.push(options)
        const { challenge } = options.publicKey!
        if (options.mediation === 'conditional')
          return new Promise((done, stopped) => {
            device.choose = () => done(answer(challenge))
            options.signal!.addEventListener('abort', () => stopped(new DOMException('ended', 'AbortError')))
          })
        refuse()
        return answer(challenge)
      },
    },
  })
  return device
}
