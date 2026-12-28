import { useLanguage } from './index.ts'

/** The only place that names a locale. English dates stay British ("5 Dec"), as they always were. */
const locale = () => { const { language } = useLanguage.getState(); return language === 'en' ? 'en-GB' : language }
const written = (options: Intl.DateTimeFormatOptions) => (at: string | number) => new Date(at).toLocaleDateString(locale(), { timeZone: 'UTC', ...options })

/** "5 Dec", "5. Dez.": alone in a table or beside a chart. In Ukrainian and German it ends in a full stop, so never inside a sentence. */
export const day = written({ day: 'numeric', month: 'short' })
/** "5 December", "5 грудня": inside a sentence. */
export const dayInSentence = written({ day: 'numeric', month: 'long' })
/** "Sat 5 Dec" */
export const weekday = written({ weekday: 'short', day: 'numeric', month: 'short' })
/** "December 2026" */
export const month = written({ month: 'long', year: 'numeric' })
