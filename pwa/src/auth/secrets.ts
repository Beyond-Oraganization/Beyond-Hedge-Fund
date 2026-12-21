/** What a person types to open the app on their device, together with the key the device keeps (deviceKey.ts). */
export type SecretKind = 'pin' | 'pattern'

/** How many digits a PIN has. */
export const PIN_DIGITS = 6

export const WORD: Record<SecretKind, string> = { pin: 'PIN', pattern: 'pattern' }

/**
 * Why a PIN may not be chosen, or null: the bot's own rules (DeviceKeys.EnsureValidSecret), said before it is typed a second time.
 * A pattern has none but its length, which its pad sees to.
 */
export function tooEasy(kind: SecretKind, secret: string): string | null {
  if (kind === 'pattern') return null
  const steps = [...secret].slice(1).map((digit, i) => Number(digit) - Number(secret[i]))
  const row = [0, 1, -1].some((step) => steps.every((other) => other === step))
  return row ? 'That is one of the first PINs anybody would try. Choose one that isn’t a single digit or a row like 123456.' : null
}
