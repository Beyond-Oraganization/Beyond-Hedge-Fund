import type { ReactNode } from 'react'
import { create } from 'zustand'
import { reader, type Pattern } from './bot.ts'
import english from './en.json' with { type: 'json' }
import { translator, type Language, type Words } from './translator.ts'

export type { Language } from './translator.ts'

type File<T = Words> = () => Promise<{ default: T }>
/**
 * Two files a language: `first` holds what a first visit shows (signing in, the frame, errors), at most 300 sentences; the
 * rest, joined from its parts (words.ts), follows.
 */
const FILES: Record<Exclude<Language, 'en'>, { first: File; rest: File }> = {
  uk: { first: () => import('./uk.first.json'), rest: () => import('./uk.ts') },
  pl: { first: () => import('./pl.first.json'), rest: () => import('./pl.ts') },
  de: { first: () => import('./de.first.json'), rest: () => import('./de.ts') },
}
/** The bot's sentences (`npm run sentences`), for `say`. English needs none. */
const SENTENCES = (() => import('./bot-sentences.json')) as unknown as File<Pattern[]>
/** How long anything waits for words: a first page without them is then drawn in English, a later one with what is there. */
const LONGEST_WAIT = 3000
/**
 * How long the other words wait for a page to want them. The first screen needs none of them: asked for beside it, they
 * make it appear later, the more so the larger they grow.
 */
const UNWANTED_WORDS_WAIT = 1000
/** Sentences somebody met without a translation: a test opens every page and expects none. */
export const missing = new Set<string>()

/** A file's content, or null when it cannot be loaded. */
const load = <T>(file: File<T>): Promise<T | null> => file().then((loaded) => loaded.default, () => null)
const inTime = <T>(loading: Promise<T>): Promise<T | null> => Promise.race([loading, new Promise<null>((done) => setTimeout(done, LONGEST_WAIT, null))])

/** One language: the app's own sentences (translator.ts) and the bot's (bot.ts). Without the list, the bot's stay as they came. */
function speaks(language: Language, words: Words, sentences: Pattern[] | null) {
  const rules = new Intl.PluralRules(language)
  const number = (value: number, digits: number, grouped: boolean) =>
    value.toLocaleString(language, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: grouped ? 'auto' : false })
  const say = sentences ? reader(sentences, words, { number, plural: (value) => rules.select(value) }).say : (text: string) => text
  return { ...translator(language, words, (key) => missing.add(key)), say }
}
const inEnglish = speaks('en', english, null)

let current = inEnglish
let rest: Promise<unknown> = Promise.resolve()
/** Asks for the other words now, where they are still held back. */
let fetchRest = () => {}
/** How often a language was asked for: a later choice wins over an earlier one that took longer to load. */
let asked = 0

type Gaps = (string | number)[]
/** Says a sentence in the language in use: t`Stop ${name}?`. Only inside functions: the language can change while the app runs. */
export const t = Object.assign((strings: TemplateStringsArray, ...values: Gaps) => current.t(strings, ...values), {
  /** For a word with two meanings: t.as('button')`Sign in`. */
  as: (mark: string) => (strings: TemplateStringsArray, ...values: Gaps) => current.t.as(mark)(strings, ...values),
})
/** A sentence with elements in it (translator.ts). */
export const rich =
  (...tags: Parameters<typeof current.rich>) =>
  (strings: TemplateStringsArray, ...values: ReactNode[]): ReactNode =>
    current.rich(...tags)(strings, ...values)

/**
 * What the bot said, in the language in use: say(failure.message). Where it is drawn, never where it is kept. In English,
 * and where the list does not know it, it stays as it came.
 */
export const say = (text: string) => current.say(text)

/** The language in use. App.tsx has it as its key, so a change draws the app again; the page is never reloaded for it. */
export const useLanguage = create<{ language: Language }>(() => ({ language: 'en' }))
const speak = (next: typeof current) => {
  current = next
  document.documentElement.lang = next.language
  useLanguage.setState({ language: next.language })
}

/** At start-up (main.tsx): the first words, then the page; the others when a page wants them, or a moment later. */
export async function startIn(language: Language) {
  const mine = ++asked
  const first = language === 'en' ? null : await inTime(load(FILES[language].first))
  if (mine !== asked) return
  if (language === 'en' || !first) return speak(inEnglish)
  speak(speaks(language, first, null))
  // However late they come, they are used: by whatever is drawn from then on.
  const wanted = new Promise<void>((now) => {
    fetchRest = now
    setTimeout(now, UNWANTED_WORDS_WAIT)
  })
  rest = wanted
    .then(() => Promise.all([load(FILES[language].rest), load(SENTENCES)]))
    .then(([more, sentences]) => {
      if (more && mine === asked) current = speaks(language, { ...first, ...more }, sentences)
    })
}
/** The words still on their way, asked for now and waited for only so long. */
export const allWords = () => {
  fetchRest()
  return inTime(rest)
}
/** For a page that loads on demand, so that none is drawn half in English: lazy(withWords(() => import('…'))). */
export const withWords =
  <T>(page: () => Promise<T>) =>
  () =>
    Promise.all([page(), allWords()]).then(([loaded]) => loaded)

/** A language with all its words, or null when they cannot be loaded. */
async function all(language: Language): Promise<typeof current | null> {
  if (language === 'en') return inEnglish
  const [first, more, sentences] = await Promise.all([load(FILES[language].first), load(FILES[language].rest), load(SENTENCES)])
  return first && more ? speaks(language, { ...first, ...more }, sentences) : null
}
/** Another language's translator, for what somebody else will read. English when its words cannot be loaded. */
export const speaking = async (language: Language) => (await all(language)) ?? inEnglish
/**
 * While the app runs: all the words first, then everything is drawn again. Nobody is signed out. False, and nothing changes,
 * when the words cannot be loaded or a later choice was made meanwhile.
 */
export async function changeLanguage(to: Language): Promise<boolean> {
  const mine = ++asked
  const next = await all(to)
  if (mine !== asked || !next) return false
  rest = Promise.resolve()
  speak(next)
  return true
}
