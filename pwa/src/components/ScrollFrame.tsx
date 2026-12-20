import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from './ui.tsx'

/**
 * The frame of a table, which scrolls inside it when it is too wide or too long. While it does, Tab stops at the frame and the
 * arrow keys scroll it: a table without buttons has nothing else the keyboard could reach. A table that fits is no stop.
 */
export function ScrollFrame({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = useState(false)
  useEffect(() => {
    const element = frame.current
    if (!element || typeof ResizeObserver === 'undefined') return
    // A pixel more is the browser's rounding, not something to scroll to.
    const observer = new ResizeObserver(() => setScrolls(element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1))
    // The window can make the frame narrower, and new rows the table longer.
    for (const watched of [element, ...element.children]) observer.observe(watched)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={frame} className={cx('tbl-wrap', className)} {...(scrolls ? { role: 'group', 'aria-label': label, tabIndex: 0 } : {})}>
      {children}
    </div>
  )
}
