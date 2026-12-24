import type { CSSProperties, InputHTMLAttributes } from 'react'
import { flushSync } from 'react-dom'
import { amountWords } from '../words.ts'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type' | 'value' | 'onChange'> & {
  id: string
  value: string
  onChange: (typed: string) => void
  /** What the app made of it ("= 1,000.50 EUR"), or its question; null for nothing to say. */
  understood: string | null
  /** Keeps the line's place while something is typed that says nothing yet ("1 0" of "1 000"), so what is below stays put. */
  steady?: boolean
  /** What is wrong with it, shown by the field around this one. A question said there is not said twice. */
  error?: string | null
  /** The ids of that error and of the field's hint, for `aria-describedby`. */
  describedBy?: string
  /** On a page of the kit (`k-` styles). */
  kit?: boolean
}

/** Under the field like a hint, but not as quiet as one: it is what the app will act on. */
const SAID: CSSProperties = { color: 'inherit', fontWeight: 600 }
/** The place of one line of it, with a gap above. */
const ONE_LINE: CSSProperties = { boxSizing: 'border-box', paddingTop: 6, minHeight: 'calc(1.5em + 6px)' }

/**
 * A number typed as text, with what the app understood under it. People write "1000,50", "1.000,50" and "1,000.50" for the same
 * amount, so whoever types one sees how it was read before anything is sent. Not `type="number"`: browsers differ in what they
 * make of a comma there, and hand over nothing when they give up.
 */
export function ReadInput({ id, value, onChange, understood, steady = false, error, describedBy, kit = false, className = kit ? 'k-input' : 'mono', ...input }: Props) {
  const said = understood === error ? null : understood
  const holdsPlace = said != null || (steady && value.trim() !== '' && !error)
  return (
    <div>
      <input
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        style={kit && error ? { borderColor: 'var(--loss-5)' } : undefined}
        {...input}
        id={id}
        className={className}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[said && `${id}-read`, describedBy].filter(Boolean).join(' ') || undefined}
      />
      {/* There before it says anything, so a screen reader hears it change. */}
      <div className={kit ? 'k-hint' : 'hint'} aria-live="polite" style={holdsPlace ? { ...SAID, ...ONE_LINE } : SAID}>
        {said ? <p id={`${id}-read`}>{said}</p> : null}
      </div>
    </div>
  )
}

/** An amount of money as people type it, with the amount it understood in its currency, or what is unclear about it. */
export const AmountInput = ({ currency, ...props }: Omit<Props, 'understood' | 'steady'> & { currency?: string }) => (
  <ReadInput {...props} steady understood={amountWords(props.value, currency)} />
)

/**
 * After a refusal: `reveal` shows what is wrong, then the first wrong field gets the focus. That brings it into view on a long
 * form, and a screen reader says why (`aria-describedby`). Nothing happens where nothing is wrong.
 */
export function showMistakes(within: Element | null, reveal: () => void) {
  flushSync(reveal)
  within?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
}
