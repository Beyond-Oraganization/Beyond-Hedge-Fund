/**
 * A pattern: dots of a 3 × 3 grid, joined in order. They are numbered as they are read, 1 to 9, row by row, so "14789" is an L.
 * The bot keeps it like a PIN (Fund/DeviceKeys.cs in Beyond-Bot-Bybit).
 */
export const FEWEST_DOTS = 5
export const DOTS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

const column = (dot: string) => (Number(dot) - 1) % 3
const row = (dot: string) => Math.floor((Number(dot) - 1) / 3)

/** The dot half-way between two, when there is one: 1 and 3 have 2 between them, 1 and 6 have none. */
function between(from: string, to: string): string | null {
  const across = column(from) + column(to)
  const down = row(from) + row(to)
  return across % 2 || down % 2 ? null : String((down / 2) * 3 + across / 2 + 1)
}

/**
 * The pattern with `dot` joined to its end. A dot it crosses on the way comes in first unless it is in already, as on Android: so
 * a pattern drawn too fast to touch every dot, one drawn slowly, and one tapped dot by dot are all the same pattern.
 */
export function join(pattern: string, dot: string): string {
  if (pattern.includes(dot)) return pattern
  const crossed = pattern ? between(pattern.at(-1)!, dot) : null
  return pattern + (crossed && !pattern.includes(crossed) ? crossed : '') + dot
}

/** The dot at a place on the pad (0 to 1 across and down), or null between them. */
export function dotAt(x: number, y: number): string | null {
  if (x < 0 || y < 0 || x >= 1 || y >= 1) return null
  const [c, r] = [Math.floor(x * 3), Math.floor(y * 3)]
  // Near its middle only, so a line from corner to corner does not pick up the dots beside it.
  return Math.hypot(x * 3 - c - 0.5, y * 3 - r - 0.5) <= 0.36 ? DOTS[r * 3 + c]! : null
}

/** Where a dot is on the pad (0 to 1 across and down). */
export const placeOf = (dot: string) => ({ x: (column(dot) + 0.5) / 3, y: (row(dot) + 0.5) / 3 })
