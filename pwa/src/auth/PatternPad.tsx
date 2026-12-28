import { useRef, useState, type PointerEvent } from 'react'
import { Button } from '../shared/ui/index.ts'
import { DOTS, dotAt, FEWEST_DOTS, join, placeOf } from './pattern.ts'
import { t } from '../language/index.ts'

const places = () => [t`top left`, t`top middle`, t`top right`, t`middle left`, t`middle`, t`middle right`, t`bottom left`, t`bottom middle`, t`bottom right`]

/**
 * A pattern to draw across nine dots, which sends itself when the finger lifts; or to tap dot by dot, also with a keyboard or a
 * screen reader, and send with Done. Gone once sent, like a PIN.
 */
export function PatternPad({ label, busy = false, onDone }: { label: string; busy?: boolean; onDone: (pattern: string) => void }) {
  const [pattern, setPattern] = useState('')
  const [tooShort, setTooShort] = useState(false)
  // The stroke being drawn: where the finger was last, the pattern so far, and whether it has moved on from its first dot.
  const stroke = useRef<{ x: number; y: number; pattern: string; drawn: boolean } | null>(null)

  const show = (next: string) => {
    setPattern(next)
    setTooShort(false)
  }
  const send = (drawn: string) => {
    setPattern('')
    if (drawn.length >= FEWEST_DOTS) onDone(drawn)
    else setTooShort(true)
  }

  const place = (event: PointerEvent<HTMLElement>) => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - left) / width, y: (event.clientY - top) / height }
  }
  function down(event: PointerEvent<HTMLElement>) {
    if (busy || !event.isPrimary || event.button !== 0) return
    const at = place(event)
    const dot = dotAt(at.x, at.y)
    const next = dot ? join(pattern, dot) : pattern
    event.currentTarget.setPointerCapture(event.pointerId)
    stroke.current = { ...at, pattern: next, drawn: false }
    show(next)
  }
  function move(event: PointerEvent<HTMLElement>) {
    const now = stroke.current
    if (!now) return
    const to = place(event)
    // A fast finger is reported at a few places only: look along the way between them.
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - now.x, to.y - now.y) / 0.04))
    let next = now.pattern
    for (let step = 1; step <= steps; step++) {
      const dot = dotAt(now.x + ((to.x - now.x) * step) / steps, now.y + ((to.y - now.y) * step) / steps)
      if (dot) next = join(next, dot)
    }
    stroke.current = { ...to, pattern: next, drawn: now.drawn || next !== now.pattern }
    if (next !== now.pattern) show(next)
  }
  function up() {
    const now = stroke.current
    stroke.current = null
    if (now?.drawn) send(now.pattern)
  }
  /** A call, or the system's own gesture: what was drawn so far was not meant as the whole. */
  function interrupted() {
    if (stroke.current) show('')
    stroke.current = null
  }

  return (
    <div className="k-secret-pad" role="group" aria-label={label}>
      <div className="k-pattern" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={interrupted}>
        <svg viewBox="0 0 3 3" aria-hidden="true">
          <polyline points={[...pattern].map((dot) => `${placeOf(dot).x * 3},${placeOf(dot).y * 3}`).join(' ')} />
        </svg>
        {DOTS.map((dot, i) => (
          // A finger's tap was taken by the pad already, and joining a dot twice changes nothing; a key press arrives only here.
          <button key={dot} type="button" disabled={busy} aria-label={t`Dot ${dot}, ${places()[i]!}`} aria-pressed={pattern.includes(dot)} onClick={() => show(join(pattern, dot))} />
        ))}
      </div>
      <p className={tooShort ? 'k-field-error' : 'vh'} role="status">
        {busy ? t`Checking` : tooShort ? t`Join at least ${FEWEST_DOTS} dots.` : t`${pattern.length} dots joined`}
      </p>
      <div className="k-row" style={{ justifyContent: 'center' }}>
        <Button disabled={busy || pattern.length < FEWEST_DOTS} onClick={() => send(pattern)}>
          {t`Done`}
        </Button>
        <Button variant="quiet" disabled={busy || !pattern} onClick={() => show('')}>
          {t`Start again`}
        </Button>
      </div>
    </div>
  )
}
