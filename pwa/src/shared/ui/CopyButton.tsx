import { useState, type ReactNode } from 'react'
import { Button } from './Button.tsx'
import { t } from '../../language/index.ts'

/**
 * Copies a text and says so on the button. A browser may refuse (no permission, a page without https): then it says to copy by hand,
 * and shows the text, unless the screen does already (`shown`).
 */
export function CopyButton({ text, shown = false, children }: { text: string; shown?: boolean; children: ReactNode }) {
  const [state, setState] = useState<'copied' | 'refused' | null>(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('refused')
    }
  }
  return (
    <>
      <Button icon={state === 'copied' ? 'check' : 'copy'} onClick={() => void copy()}>
        {state === 'copied' ? t`Copied` : children}
      </Button>
      {state === 'refused' ? (
        <div className="k-copy-refused" role="alert">
          <p className="k-field-error">{t`This browser did not allow copying. Select the text and copy it by hand.`}</p>
          {shown ? null : <p className="k-secret">{text}</p>}
        </div>
      ) : null}
    </>
  )
}
