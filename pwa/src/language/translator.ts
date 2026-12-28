import { createElement, Fragment, type ReactNode } from 'react'

export type Language = 'en' | 'uk' | 'pl' | 'de'
/** Patterns ("Stop {0}?") and how one language says them. The English file holds counted sentences only. */
export type Words = Readonly<Record<string, string>>
/** What may stand in a gap: a name, or a number (written as the language does, and counted by it). */
type Value = string | number

const sealed = (text: string) => text.replaceAll('{', '{{').replaceAll('}', '}}')
const keyOf = (strings: readonly string[], mark?: string) => strings.map(sealed).reduce((key, part, i) => `${key}{${i - 1}}${part}`) + (mark ? ` (${mark})` : '')
/** "Stop {0}?" → ["Stop ", "0", "?"]: words at even places, gaps at odd ones. Doubled braces are text. */
const pieces = (pattern: string) => pattern.replaceAll('{{', '\u0001').replaceAll('}}', '\u0002').split(/\{(\d+)\}/).map((piece) => piece.replaceAll('\u0001', '{').replaceAll('\u0002', '}'))
const COUNTED = /\{(\d+), plural, ((?:\w+ \{[^{}]*\}\s*)+)\}/g
const FORM = /(\w+) \{([^{}]*)\}/g

/** One language's way of saying the app's sentences. A sentence without a translation is said in English, and `onMissing` hears of it. */
export function translator(language: Language, words: Words, onMissing?: (key: string) => void) {
  const rules = new Intl.PluralRules(language)
  const write = (value: Value) => (typeof value === 'number' ? value.toLocaleString(language, { maximumFractionDigits: 8 }) : value)
  /** The language's sentence for a key, its counted words chosen; the mark of a word with two meanings is never shown. */
  const sentence = (key: string, values: readonly unknown[], mark?: string) => {
    const found = words[key]
    if (found === undefined && language !== 'en') onMissing?.(key)
    const own = found ?? (mark ? key.slice(0, -` (${mark})`.length) : key)
    return own.replace(COUNTED, (_, gap: string, forms: string) => {
      const of = Object.fromEntries([...forms.matchAll(FORM)].map((m) => [m[1]!, m[2]!]))
      return (of[rules.select(Number(values[Number(gap)]))] ?? of.other ?? '').replaceAll('#', `{${gap}}`)
    })
  }
  const say = (mark?: string) => (strings: TemplateStringsArray, ...values: Value[]): string =>
    pieces(sentence(keyOf(strings, mark), values, mark)).map((piece, i) => (i % 2 ? write(values[Number(piece)]!) : piece)).join('')

  /**
   * A sentence with elements in it: rich({ link: (text) => <Link to="/demo">{text}</Link> })`New here? <link>Try the demo</link>`.
   * `<b>` needs no telling. Only the tags given here become elements; anything else in a translation stays text.
   */
  const rich = (tags: Record<string, (text: ReactNode) => ReactNode> = {}) => (strings: TemplateStringsArray, ...values: ReactNode[]): ReactNode => {
    const known: typeof tags = { b: (text) => createElement('strong', null, text), ...tags }
    const fill = (text: string) => createElement(Fragment, null, ...pieces(text).map((piece, i) => (i % 2 ? (typeof values[Number(piece)] === 'number' ? write(values[Number(piece)] as number) : values[Number(piece)]) : piece)))
    const parts = sentence(keyOf(strings), values).split(/<(\w+)>(.*?)<\/\1>/s)
    return createElement(Fragment, null, ...parts.map((part, i) => (i % 3 === 0 ? fill(part) : i % 3 === 1 ? null : (known[parts[i - 1]!] ?? ((text: ReactNode) => text))(fill(part)))))
  }
  return { language, t: Object.assign(say(), { as: say }), rich }
}
