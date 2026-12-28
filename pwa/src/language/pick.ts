import { isLanguage, OFFERED, offeredTo } from './offered.ts'
import type { Language } from './translator.ts'

const KEPT = 'beyond-bot:language'

/** The language chosen on this device, if one was. */
export function kept(): Language | null {
  try {
    const language = localStorage.getItem(KEPT)
    return isLanguage(language) ? language : null
  } catch {
    return null
  }
}

export function keep(language: Language): void {
  try {
    localStorage.setItem(KEPT, language)
  } catch {
    /* A browser that keeps nothing starts over next time. */
  }
}

/** Back to the device's own language: nothing is chosen on it. */
export function forget(): void {
  try {
    localStorage.removeItem(KEPT)
  } catch {
    /* A browser that keeps nothing has nothing to forget. */
  }
}

/** "?language=uk", before the "#" or after it (the app's pages are behind one). */
const askedIn = ({ search, hash }: Pick<Location, 'search' | 'hash'>) => {
  const query = new URLSearchParams(search).get('language') ?? new URLSearchParams(hash.split('?')[1] ?? '').get('language')
  return isLanguage(query) ? query : null
}

/**
 * The language to start in: the one asked for in the address (this tab only), then the one kept on this device, then the
 * device's own if everyone is offered it, then English.
 */
export function pick(address: Pick<Location, 'search' | 'hash'> = window.location, device: readonly string[] = navigator.languages): Language {
  const own = () => device.map((tag) => tag.slice(0, 2).toLowerCase()).find((code): code is Language => isLanguage(code) && OFFERED[code] === 'everyone')
  return askedIn(address) ?? kept() ?? own() ?? 'en'
}

/**
 * At a full sign-in, the language to speak from now on: the person's. Where the fund does not know one yet, the one on screen
 * stays if the person is offered it, otherwise English. The fund is told (`tell`) only what is a choice: somebody who is
 * offered a single language has none recorded, so that their device decides on the day another is offered to them.
 */
export function atSignIn(theirs: string | null | undefined, onScreen: Language, role: 'owner' | 'staff' | 'client'): { language: Language; tell: boolean } {
  if (isLanguage(theirs)) return { language: theirs, tell: false }
  const offered = offeredTo(role, 'en')
  if (!offered.includes(onScreen)) return { language: 'en', tell: false }
  return { language: onScreen, tell: offered.length > 1 }
}
