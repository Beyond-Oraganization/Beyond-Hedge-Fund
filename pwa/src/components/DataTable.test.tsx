import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DataTable } from './DataTable.tsx'

/** jsdom lays nothing out: the frame is 300 px wide, its content as wide as a test says, measured once as it appears. */
function laidOut(contentWidth: number) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly changed: () => void
      constructor(changed: () => void) {
        this.changed = changed
      }
      observe = () => this.changed()
      disconnect = () => {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(contentWidth)
}

const positions = () => render(<DataTable caption="Open positions" rows={[{ symbol: 'XAUUSD' }]} rowKey={(row) => row.symbol} columns={[{ key: 'symbol', header: 'Symbol', render: (row) => row.symbol }]} />)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a table without buttons', () => {
  it('that is wider than its frame is reached with Tab, so the arrow keys can scroll it', async () => {
    laidOut(1057)
    positions()

    await userEvent.tab()

    expect(screen.getByRole('group', { name: 'Open positions' })).toHaveFocus()
  })

  it('that fits is no stop on the way', async () => {
    laidOut(300)
    positions()

    await userEvent.tab()

    expect(document.body).toHaveFocus()
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
  })
})
