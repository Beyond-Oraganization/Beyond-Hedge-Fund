import { useEffect, useEffectEvent, useState } from 'react'
import { PIN_DIGITS } from './secrets.ts'
import { t } from '../language/index.ts'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

/**
 * A pad to type a PIN on, with the fingers or the keyboard; the sixth digit sends it. Not an input field: a password manager would
 * keep what is typed there, and a phone would cover the pad with its own keyboard. The digits are gone once sent.
 */
export function PinPad({ label, busy = false, onDone }: { label: string; busy?: boolean; onDone: (pin: string) => void }) {
  const [digits, setDigits] = useState('')
  const press = (digit: string) => {
    if (busy) return
    const typed = digits + digit
    setDigits(typed.length < PIN_DIGITS ? typed : '')
    if (typed.length === PIN_DIGITS) onDone(typed)
  }
  const back = () => setDigits(digits.slice(0, -1))

  const typedOnKeyboard = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat || target?.closest('input, textarea, select, dialog')) return
    if (/^\d$/.test(event.key)) press(event.key)
    else if (event.key === 'Backspace') back()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => typedOnKeyboard(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  // While the bot looks at it the row stays full, although the digits are forgotten already.
  const filled = busy ? PIN_DIGITS : digits.length
  return (
    <div className="k-secret-pad" role="group" aria-label={label}>
      <div className="k-dots" aria-hidden="true">
        {Array.from({ length: PIN_DIGITS }, (_, i) => (
          <span key={i} className={i < filled ? 'on' : undefined} />
        ))}
      </div>
      <p className="vh" role="status">
        {busy ? t`Checking` : t`${digits.length} of ${PIN_DIGITS} digits`}
      </p>
      <div className="k-pad">
        {KEYS.map((digit) => (
          <button key={digit} type="button" disabled={busy} onClick={() => press(digit)}>
            {digit}
          </button>
        ))}
        <span />
        <button type="button" disabled={busy} onClick={() => press('0')}>
          0
        </button>
        <button type="button" className="k-pad-word" disabled={busy || !digits} onClick={back}>
          {t`Delete`}
        </button>
      </div>
    </div>
  )
}
