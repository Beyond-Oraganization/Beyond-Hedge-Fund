import { afterEach, describe, expect, it, vi } from 'vitest'
import { pretendDevice } from '../test/passkeys.ts'
import { askForPasskey, canKeepPasskey, canOfferInField, makePasskey, offerInField, stopAsking, type PasskeyQuestion } from './passkey.ts'

const toAdd: PasskeyQuestion = { challenge: 'AAEC_-8', rp: { id: 'app.example.com', name: 'app.example.com' }, user: { id: 'MTc', name: 'carol', displayName: 'Carol' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }] }
const toSignIn: PasskeyQuestion = { challenge: 'AAEC_-8', rpId: 'app.example.com' }
const read = (answer: string) => JSON.parse(atob(answer.replace(/-/g, '+').replace(/_/g, '/'))) as { id: string; rawId: string; response: Record<string, string> }

afterEach(() => {
  stopAsking()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  delete window.beyondBotDesktop
})

describe('passkeys in the browser', () => {
  it('makes one under the fund’s name, and answers with it, in the bot’s own form', async () => {
    const device = pretendDevice()

    const made = await makePasskey(toAdd)
    const asked = await askForPasskey(toSignIn)

    expect((device.asked[0] as CredentialCreationOptions).publicKey!.rp).toEqual({ id: 'app.example.com', name: 'Beyond Hedge Fund' })
    if (made.kind !== 'answer' || asked.kind !== 'answer') throw new Error('No answer.')
    expect(read(made.answer).id).toBe(device.kept[0]!.id)
    expect(read(asked.answer).response).toMatchObject({ userHandle: 'MTc', authenticatorData: 'YQ', signature: 'cw' })
    // The bytes of the question come back as they were asked, '-' and '_' included.
    expect(JSON.parse(atob(read(asked.answer).response.clientDataJSON!)).challenge).toBe('AAEC_-8')
  })

  it('never names a key, so the device has to say whose it uses', async () => {
    const device = pretendDevice()
    await makePasskey(toAdd)
    await askForPasskey(toSignIn)

    expect((device.asked[1] as CredentialRequestOptions).publicKey).toMatchObject({ allowCredentials: [], userVerification: 'required' })
  })

  it('tells a refusal from a device that has a passkey already', async () => {
    const device = pretendDevice()
    await makePasskey(toAdd)

    expect(await makePasskey({ ...toAdd, excludeCredentials: [{ type: 'public-key', id: device.kept[0]!.id }] })).toEqual({ kind: 'already' })
    device.refuses = 'NotAllowedError'
    expect(await askForPasskey(toSignIn)).toEqual({ kind: 'failed' })
  })

  it('ends the login field’s question before it asks another', async () => {
    const device = pretendDevice({ inField: true })
    await makePasskey(toAdd)
    const waiting = offerInField(toSignIn)

    const asked = await askForPasskey(toSignIn)

    expect(await waiting).toEqual({ kind: 'stopped' })
    expect(asked.kind).toBe('answer')
    expect((device.asked.at(-2) as CredentialRequestOptions).signal!.aborted).toBe(true)
  })

  it('answers from the field once its passkey is chosen', async () => {
    const device = pretendDevice({ inField: true })
    await makePasskey(toAdd)
    const waiting = offerInField(toSignIn)
    await vi.waitFor(() => expect(device.asked).toHaveLength(2))
    device.choose()

    expect((await waiting).kind).toBe('answer')
  })
})

describe('what this device can do', () => {
  it('knows what the browser says', async () => {
    pretendDevice({ canKeep: true, inField: true })
    expect([await canKeepPasskey(), await canOfferInField()]).toEqual([true, true])
    pretendDevice({ canKeep: false, inField: false })
    expect([await canKeepPasskey(), await canOfferInField()]).toEqual([false, false])
  })

  it('takes a browser without passkeys, one that fails, one that never answers, and the desktop app for a no', async () => {
    expect([await canKeepPasskey(), await canOfferInField()]).toEqual([false, false])

    pretendDevice()
    vi.stubGlobal('PublicKeyCredential', { isUserVerifyingPlatformAuthenticatorAvailable: () => Promise.reject(new Error('no')) })
    expect([await canKeepPasskey(), await canOfferInField()]).toEqual([false, false])

    vi.useFakeTimers()
    vi.stubGlobal('PublicKeyCredential', { isUserVerifyingPlatformAuthenticatorAvailable: () => new Promise(() => {}) })
    const silent = canKeepPasskey()
    await vi.advanceTimersByTimeAsync(2000)
    expect(await silent).toBe(false)

    pretendDevice({ inField: true })
    window.beyondBotDesktop = { storage: 'sqlite', get: async () => null, set: async () => {}, delete: async () => {}, keys: async () => [] }
    expect([await canKeepPasskey(), await canOfferInField()]).toEqual([false, false])
  })
})
