import { lazy, Suspense } from 'react'
import { useBot } from '../api/bot.ts'
import { Sheet } from '../components/Sheet.tsx'
import { Skeleton } from '../components/ui.tsx'
import { useUi } from '../state/ui.ts'
import { t } from '../language/index.ts'

const CommandRunner = lazy(() => import('../components/CommandRunner.tsx').then((module) => ({ default: module.CommandRunner })))

/** The TUI's ":" command bar: a sheet over any screen, opened with ":" (when not typing). */
export function CommandPalette() {
  const ui = useUi()
  const { ready } = useBot()
  return (
    <Sheet open={ui.paletteOpen && ready} onClose={() => ui.set({ paletteOpen: false })} title={t`Run a command`} wide>
      <Suspense fallback={<Skeleton />}>
        <CommandRunner autoFocus limit={5} />
      </Suspense>
    </Sheet>
  )
}
