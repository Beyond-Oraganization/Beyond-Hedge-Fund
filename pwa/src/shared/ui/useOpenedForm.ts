import { useEffect, useRef } from 'react'

/**
 * For a form that opens away from the button that opened it, below a table and mostly off the screen: brings it into view and
 * starts in its first field, so pressing Edit visibly does something. `place` goes on the form's surface, `first` on that field.
 */
export function useOpenedForm() {
  const place = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true
    place.current?.scrollIntoView?.({ block: 'center', behavior: still ? 'auto' : 'smooth' })
    first.current?.focus({ preventScroll: true })
  }, [])
  return { place, first }
}
