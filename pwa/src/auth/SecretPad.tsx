import { PatternPad } from './PatternPad.tsx'
import { PinPad } from './PinPad.tsx'
import type { SecretKind } from './secrets.ts'

/** The pad a person's PIN or pattern is given on. */
export function SecretPad({ kind, ...pad }: { kind: SecretKind; label: string; busy?: boolean; onDone: (secret: string) => void }) {
  return kind === 'pin' ? <PinPad {...pad} /> : <PatternPad {...pad} />
}
