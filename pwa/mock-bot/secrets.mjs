// Options whose values are never shown, logged or kept, as in the real bot (Api/CommandRunner.cs) and the app (src/api/refusal.ts).
// A new one goes into all three lists.
export const SECRET_OPTIONS = [
  '--password',
  '--new-password',
  '--credential',
  '--code',
  '--pin',
  '--passkey',
  '--signature',
  '--public-key',
  '--token',
]
