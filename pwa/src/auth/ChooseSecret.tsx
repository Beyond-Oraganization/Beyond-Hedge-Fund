import { useState } from 'react'
import { Banner, Button } from '../shared/ui/index.ts'
import { SecretPad } from './SecretPad.tsx'
import { tooEasy, type SecretKind } from './secrets.ts'
import { say, t } from '../language/index.ts'

const asksFor = (kind: SecretKind, again: boolean) => {
  if (kind === 'pin') return again ? t`Type it once more` : t`Choose a PIN of 6 digits`
  return again ? t`Draw it once more` : t`Draw a pattern of 5 dots or more, or tap them`
}

/** Choosing a PIN or a pattern: given twice, so a slip does not lock its owner out. `refused`: what the bot said against it. */
export function ChooseSecret({ kind, busy, refused, onChosen, onBack }: { kind: SecretKind; busy: boolean; refused: string | null; onChosen: (secret: string) => void; onBack: () => void }) {
  const [first, setFirst] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  function take(secret: string) {
    if (first === null) {
      const no = tooEasy(kind, secret)
      setProblem(no)
      if (!no) setFirst(secret)
      return
    }
    setFirst(null)
    if (secret !== first) return setProblem(kind === 'pin' ? t`The two PINs differ. Choose it again.` : t`The two patterns differ. Choose it again.`)
    setProblem(null)
    onChosen(secret)
  }

  const said = problem ?? refused
  const asks = asksFor(kind, first !== null)
  return (
    <div className="k-stack" style={{ gap: 12 }}>
      {said && first === null ? <Banner tone="error" title={say(said)} /> : null}
      <p className="k-label" role="status">
        {asks}
      </p>
      {kind === 'pattern' && first === null ? <p className="k-hint">{t`A PIN is harder to guess, and a pattern is easier to see over your shoulder.`}</p> : null}
      <SecretPad kind={kind} key={first === null ? 'first' : 'again'} label={asks} busy={busy} onDone={take} />
      <div className="k-row" style={{ justifyContent: 'center' }}>
        <Button variant="quiet" disabled={busy} onClick={onBack}>
          {t`Another way`}
        </Button>
      </div>
    </div>
  )
}
