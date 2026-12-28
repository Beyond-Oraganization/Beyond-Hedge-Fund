import { useId } from 'react'
import { chooseLanguage } from '../../auth/language.ts'
import { LANGUAGES, offeredTo } from '../../language/offered.ts'
import { t, useLanguage, type Language } from '../../language/index.ts'
import { useActive, type PersonRole } from '../../state/connections.ts'

/** Each language under its own name, so that it is found by somebody who cannot read the one on screen. */
const NAMES: Record<Language, string> = { en: 'English', uk: 'Українська', pl: 'Polski', de: 'Deutsch' }

/**
 * The choice of language, for who is signed in here (`before`: the sign-in page and the demo, where nobody is). It is drawn
 * only where there is something to choose.
 */
export function LanguageSwitch({ before = false }: { before?: boolean }) {
  const id = useId()
  const current = useLanguage((state) => state.language)
  const { connection } = useActive()
  // Without a person, the connection is the owner's, with the API key.
  const role: PersonRole | null = before ? null : (connection?.person?.role ?? (connection ? 'owner' : null))
  const offered = offeredTo(role, current)
  if (offered.length < 2) return null
  return (
    <div className="k-field">
      <label htmlFor={id}>{t`Language`}</label>
      <select id={id} className="k-input k-input-small" value={current} onChange={(event) => void chooseLanguage(event.target.value as Language)}>
        {LANGUAGES.filter((language) => offered.includes(language)).map((language) => (
          <option key={language} value={language} lang={language}>
            {NAMES[language]}
          </option>
        ))}
      </select>
    </div>
  )
}
