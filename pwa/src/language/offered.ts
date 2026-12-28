import type { Language } from './translator.ts'

/**
 * Whom each language is offered to. A new one is for staff first, until it has been read through from a client's side;
 * then it is changed to everyone here. The sign-in page and the demo offer what everyone gets.
 */
export const OFFERED: Readonly<Record<Language, 'staff' | 'everyone'>> = { en: 'everyone', uk: 'staff', pl: 'staff', de: 'staff' }
export const LANGUAGES = Object.keys(OFFERED) as Language[]
export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && Object.hasOwn(OFFERED, value)

/**
 * The languages to choose from. `role` is the signed-in person's: null before a sign-in, and the owner's with an API key,
 * where there is no person. `current`, the one on screen, is always among them, so that it can be seen.
 */
export const offeredTo = (role: 'owner' | 'staff' | 'client' | null, current: Language): Language[] =>
  LANGUAGES.filter((language) => language === current || OFFERED[language] === 'everyone' || role === 'owner' || role === 'staff')
