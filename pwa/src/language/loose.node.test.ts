// @vitest-environment node
// The guards of the four languages: what is finished says everything through the translator, and every language can say it.
// The list of finished files and folders is finished.json.
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { finishedFiles, importsOf, LANGUAGES, looseTexts, saidIn, sentencesIn, wordFiles, wordsOf } from '../../scripts/words.mjs'
import english from './en.json'

/**
 * Files with texts of their own that a finished file imports, and why that is no English in between. Each new line needs its
 * reason; a file that becomes finished leaves this list.
 */
const SHOWN_LATER: Record<string, string> = {
  'api/refusal.ts': 'refuses only what is typed into the console, which stays English; drawn, it goes through say()',
  'data/candles.ts': 'Settings only lists and deletes stored candles; the sentences are said while loading them',
  'engine/pack.ts': 'used to delete what is stored, not to show it',
  'features/portfolio/portfolio.ts': 'two sentences about a broken answer, translated with the portfolio pages',
  'features/statements/StatementsCard.tsx': 'shown on the own page, translated with the statements',
}

const SRC = join(import.meta.dirname, '..')
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>
const gaps = (sentence: string) => [...new Set([...sentence.replaceAll('{{', '').replaceAll('}}', '').matchAll(/\{(\d+)[,}]/g)].map((found) => found[1]!))].sort()
const tags = (sentence: string) => [...sentence.matchAll(/<(\w+)>.*?<\/\1>/gs)].map((found) => found[1]!).sort()
const COUNTED = /\{\d+, plural, ((?:\w+ \{[^{}]*\}\s*)+)\}/g
/** The forms each counted word of a sentence lacks for a language. */
const lacking = (sentence: string, language: string) =>
  [...sentence.matchAll(COUNTED)].flatMap(([, forms]) => new Intl.PluralRules(language).resolvedOptions().pluralCategories.filter((form) => !new RegExp(`(^|\\s|\\})${form} \\{`).test(forms!)))

const files = finishedFiles()

/**
 * What can be drawn before the second words file has arrived: the program's own start, and Welcome back, which a locked
 * device shows at once. Nothing draws them again when the other words come, so theirs are all in the first file.
 */
const drawnAtOnce = () => {
  const found = new Set(['main.tsx', 'auth/WelcomeBack.tsx'])
  for (const file of found) for (const used of importsOf(file)) found.add(used)
  return files.filter((file) => found.has(file))
}

it.each(files)('%s: every text a person reads goes through t or rich', (file) => expect(looseTexts(file)).toEqual([]))

it('no finished file shows the text of an unfinished one', () => {
  const done = new Set(files)
  const late = new Set(files.flatMap(importsOf).filter((used) => !done.has(used) && looseTexts(used).length))
  expect([...late].sort()).toEqual(Object.keys(SHOWN_LATER).sort())
})

describe.each(LANGUAGES)('%s', (language) => {
  const words = wordsOf(language)

  it('says every sentence of the finished files', () => {
    expect([...saidIn()].filter(([key]) => !words[key]).map(([key, file]) => `${file}: ${key}`)).toEqual([])
  })

  it('fills the same gaps and keeps the same tags as the English', () => {
    const wrong = Object.entries(words).filter(([key, said]) => gaps(said).join() !== gaps(key).join() || tags(said).join() !== tags(key).join())
    expect(wrong).toEqual([])
  })

  it('has every form of a counted word', () => {
    expect(Object.values(words).filter((said) => lacking(said, language).length)).toEqual([])
  })

  it('has each sentence in one file only', () => {
    const where = new Map<string, string[]>()
    for (const file of wordFiles(language)) for (const key of Object.keys(read(file))) where.set(key, [...(where.get(key) ?? []), basename(file)])
    expect([...where].filter(([, of]) => of.length > 1)).toEqual([])
  })

  it('has what is drawn at once in the first file', () => {
    const first = read(wordFiles(language)[0]!)
    expect(drawnAtOnce().flatMap((file) => sentencesIn(file).filter(({ key }) => !first[key]).map(({ key }) => `${file}: ${key}`))).toEqual([])
  })

  it('keeps the first file small: at most 300 sentences', () => {
    expect(Object.keys(read(wordFiles(language)[0]!)).length).toBeLessThanOrEqual(300)
  })
})

it('counts in English with both forms', () => {
  expect(Object.values(english as Record<string, string>).filter((said) => lacking(said, 'en').length)).toEqual([])
})

/** The characters a woff2 file has a shape for: its `cmap` table, which the format keeps as it is. */
function lettersOf(path: string): (code: number) => boolean {
  const file = readFileSync(path)
  let at = 48
  const length = () => {
    let value = 0
    for (let byte = 0x80; byte & 0x80; at++) {
      byte = file[at]!
      value = value * 128 + (byte & 0x7f)
    }
    return value
  }
  let [start, cmap] = [0, -1]
  for (let table = file.readUInt16BE(12); table > 0; table--) {
    const flags = file[at++]!
    const tag = flags & 0x3f
    if (tag === 0x3f) at += 4
    let stored = length()
    const version = flags >> 6
    // `glyf` (10) and `loca` (11) are rewritten unless their version says 3; any other table only when its version isn't 0.
    if (tag === 10 || tag === 11 ? version !== 3 : version !== 0) stored = length()
    if (tag === 0) cmap = start
    start += stored
  }
  const data = brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)))
  const word = (from: number) => data.readUInt16BE(cmap + from)
  const subtables = Array.from({ length: word(2) }, (_, i) => data.readUInt32BE(cmap + 8 + i * 8))
  const basic = subtables.find((from) => word(from) === 4)!
  const segments = word(basic + 6) / 2
  return (code) => {
    for (let i = 0; i < segments; i++) {
      const end = basic + 14 + i * 2
      const first = end + segments * 2 + 2
      if (code < word(first) || code > word(end)) continue
      const delta = word(first + segments * 2)
      const offsetAt = first + segments * 4
      const offset = word(offsetAt)
      return (offset ? word(offsetAt + offset + (code - word(first)) * 2) : (code + delta) & 0xffff) !== 0
    }
    return false
  }
}

const inRanges = (code: number, ranges: string) =>
  ranges.split(',').some((range) => {
    const [from, to = from] = range.trim().slice(2).split('-')
    return code >= parseInt(from!, 16) && code <= parseInt(to!, 16)
  })

describe('the fonts', () => {
  const css = readFileSync(join(SRC, 'styles/fonts.css'), 'utf8')
  const tokens = readFileSync(join(SRC, 'styles/tokens.css'), 'utf8')
  const faces = [...css.matchAll(/@font-face\{[^}]*font-family:'([^']+)'[^}]*font-weight:([\d ]+);[^}]*url\(([^)]+)\)[^}]*unicode-range:([^}]+)\}/g)].map(
    ([, family, weight, url, ranges]) => ({ family: family!, weight: weight!, ranges: ranges!, has: lettersOf(join(SRC, 'styles', url!)) }),
  )

  it.each(['--f-d', '--f-t', '--f-r'])('have the letters of all four languages: %s', (stack) => {
    const names = [...new RegExp(`${stack}:([^;]+);`).exec(tokens)![1]!.matchAll(/'([^']+)'/g)].map(([, name]) => name!)
    const used = faces.filter((face) => names.includes(face.family))
    for (const weight of new Set(used.filter((face) => face.family === names[0]).map((face) => face.weight))) {
      const missing = [...'ґєіїąłżäß'].filter((letter) => {
        const code = letter.codePointAt(0)!
        return !used.some((face) => face.weight === weight && inRanges(code, face.ranges) && face.has(code))
      })
      expect(missing, `${names[0]} ${weight}`).toEqual([])
    }
  })
})
