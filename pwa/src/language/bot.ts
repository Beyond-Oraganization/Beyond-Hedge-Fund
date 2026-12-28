/**
 * What the bot says, in another language. The bot always speaks English; its finished sentence is found in the list of its patterns
 * (bot-sentences.json, `npm run sentences`), the values are taken out and filled into the translation. What is not known for certain
 * stays English, the whole text. For showing only: what the app decides, it decides by `error.code`.
 */

/** What a gap may hold: a number (its format), anything (null: a name, a broker's words), or the bot's own words, each a pattern of its own. */
type Gap = string | null | { format?: string; closed?: boolean; words: Pattern[] }
/** "A budget of {0} {1} is more than …{4}". `closed`: nothing but those words (or nothing at all) can stand in a gap. */
export type Pattern = { pattern: string; gaps: Gap[]; reader?: 'client' | 'staff' | 'backtest' }
type Compiled = { pattern: string; order: number[]; letters: number; length: number; regex: RegExp; words: Compiled[][]; closed: boolean[] }
type Hit = { is: Compiled; values: Record<number, string>; stop?: string }
/** How the language writes a number and counts; the app's own (translator.ts, format.ts). */
type Ways = { number: (value: number, digits: number, grouped: boolean) => string; plural: (value: number) => string }

/** A number as the bot writes it: thousands in threes with commas, or none at all, and no zero in front. Anything else ("0,5") is not touched. */
const NUMBER = '[+-]?(?:[1-9]\\d{0,2}(?:,\\d{3})+|0|[1-9]\\d*)(?:\\.\\d+)?'
const AMOUNT = new RegExp(`^(${NUMBER})(%| [A-Z]{3,5})?$`)
/** "(Parameter 'login')", which .NET adds to some errors. */
const PARAMETER = / \(Parameter '\w+'\)$/
/** Where a sentence may end: a mark, a space, and something a sentence can start with. */
const END = /[.!?:]\s+(?=["'\p{Lu}\d✓✗⚠])/gu
const COUNTED = /\{(\d+), plural, ((?:\w+ \{[^{}]*\}\s*)+)\}/g
const FORM = /(\w+) \{([^{}]*)\}/g

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** "Stop {0}?" → ["Stop ", "0", "?"]: words at even places, gaps at odd ones. Doubled braces are text. */
const parts = (pattern: string) => pattern.replaceAll('{{', '\u0001').replaceAll('}}', '\u0002').split(/\{(\d+)\}/).map((part) => part.replaceAll('\u0001', '{').replaceAll('\u0002', '}'))
const wordsOf = (gap: Gap | undefined) => (gap && typeof gap === 'object' ? gap.words : [])
const isNumber = (gap: Gap | undefined) => /[0#]/.test((typeof gap === 'string' ? gap : gap?.format) ?? '')

/** A gap as a regular expression without groups of its own: the bot's words first, the longest first, then anything. */
function inGap(gap: Gap | undefined): string {
  const any = isNumber(gap) ? NUMBER : '.*?', words = wordsOf(gap)
  return words.length ? [...words.map((word) => source(word, false)).sort((a, b) => b.length - a.length), gap && typeof gap === 'object' && gap.closed ? '' : any].join('|') : any
}
const source = ({ pattern, gaps }: Pattern, catching: boolean): string => parts(pattern).map((part, i) => (i % 2 === 0 ? literal(part) : `(${catching ? '' : '?:'}${inGap(gaps[Number(part)])})`)).join('')

function compile(p: Pattern): Compiled {
  const pieces = parts(p.pattern), own = pieces.filter((_, i) => i % 2 === 0).join('')
  return { pattern: p.pattern, order: pieces.filter((_, i) => i % 2 === 1).map(Number), letters: (own.match(/\p{L}/gu) ?? []).length, length: own.length, regex: new RegExp(`^${source(p, true)}$`, 's'), words: p.gaps.map((gap) => wordsOf(gap).map(compile)), closed: p.gaps.map((gap) => Boolean(gap && typeof gap === 'object' && gap.closed)) }
}

/** The letters a pattern explains of a text it fits: its own, and those of the bot's words where nothing else can stand. */
const explained = (p: Compiled, values: string[]): number =>
  p.letters + p.order.reduce((sum, gap, i) => sum + (p.closed[gap] ? (best(p.words[gap]!, values[i] ?? '')?.is.letters ?? 0) : 0), 0)

/** The pattern that explains the most letters, then the longest. Two equally good ones are no answer. */
function best(of: Compiled[], text: string): Hit | null {
  let found: Compiled | null = null, most = 0, values: string[] = [], twins = false
  for (const p of of) {
    // Only a pattern with such words can explain more than its own letters.
    if (found && !p.closed.includes(true) && (p.letters < most || (p.letters === most && p.length < found.length))) continue
    const match = p.regex.exec(text)
    if (!match) continue
    const letters = explained(p, match.slice(1))
    if (found && (letters < most || (letters === most && p.length < found.length))) continue
    twins = found !== null && letters === most && p.length === found.length
    found = p
    most = letters
    values = match.slice(1)
  }
  return !found || twins ? null : { is: found, values: Object.fromEntries(found.order.map((gap, i) => [gap, values[i] ?? ''])) }
}

/** `words`: the patterns' translations, those of the gaps' words too. A pattern without one leaves its whole text in English. */
export function reader(list: readonly Pattern[], words: Readonly<Record<string, string>>, { number, plural }: Ways) {
  // A pattern with gaps needs eight letters of its own: "{0} of {1}" would fit anything.
  const patterns = list.map(compile).filter((p) => p.order.length === 0 || p.letters >= 8)
  const memory = new Map<string, Hit | null>()

  /** A whole sentence. Some get their full stop only where they are put together, so it is tried without one too. */
  function sentence(text: string): Hit | null {
    if (!memory.has(text)) {
      const hit = best(patterns, text) ?? (/[^.]\.$/.test(text) ? best(patterns, text.slice(0, -1)) : null)
      memory.set(text, hit && { ...hit, stop: hit.is.regex.test(text) ? '' : '.' })
    }
    return memory.get(text) ?? null
  }

  /** The way to cut a text into sentences that explains the most letters; null when a part stays unknown. */
  function cut(text: string): Hit[] | null {
    const ends = [...[...text.matchAll(END)].map((mark) => mark.index + 1), text.length]
    const way = new Map<number, { letters: number; hits: Hit[] }>([[text.length, { letters: 0, hits: [] }]])
    for (const start of [...ends.slice(0, -1), 0].sort((a, b) => b - a)) {
      const from = text.slice(start).search(/\S/) + start
      for (const end of ends) {
        const rest = end > start ? way.get(end) : undefined
        const hit = rest ? sentence(text.slice(from, end)) : null
        if (rest && hit && hit.is.letters + rest.letters > (way.get(start)?.letters ?? -1)) way.set(start, { letters: hit.is.letters + rest.letters, hits: [hit, ...rest.hits] })
      }
    }
    return way.get(0)?.hits ?? null
  }

  /** What a gap held. Undefined when the bot's own words stand there and have no translation. */
  function value(text: string, own: Compiled[]): string | undefined {
    const said = own.length ? best(own, text) : null
    if (said) return fill(said)
    const [, amount, unit = ''] = AMOUNT.exec(text) ?? []
    if (amount !== undefined) {
      const digits = amount.split('.')[1]?.length ?? 0, grouped = amount.includes(',')
      // A whole number without thousands marks may be an id or a year, so it stays as it is. A plus sign is the bot's own.
      return grouped || digits ? `${amount.startsWith('+') ? '+' : ''}${number(Number(amount.replaceAll(',', '')), digits, grouped)}${unit}` : text
    }
    // A sentence inside another one has often lost its full stop.
    return translated(text) ?? (/[^.!?]$/.test(text) ? translated(`${text}.`)?.replace(/\.$/, '') : undefined) ?? text
  }
  const counted = (translation: string, values: Record<number, string>) => translation.replace(COUNTED, (_, gap: string, forms: string) => {
    const of = Object.fromEntries([...forms.matchAll(FORM)].map((form) => [form[1]!, form[2]!]))
    return (of[plural(Number(values[Number(gap)]!.replaceAll(',', '')))] ?? of.other ?? '').replaceAll('#', `{${gap}}`)
  })
  function fill(hit: Hit): string | undefined {
    // "1:{0}" has nothing to translate.
    const translation = words[hit.is.pattern] ?? (/\p{L}{2,}/u.test(hit.is.pattern.replace(/\{\d+\}/g, ' ')) ? undefined : hit.is.pattern)
    if (translation === undefined) return undefined
    const values = Object.fromEntries(Object.entries(hit.values).map(([gap, text]) => [gap, value(text, hit.is.words[Number(gap)] ?? [])]))
    if (Object.values(values).includes(undefined)) return undefined
    return parts(counted(translation, hit.values)).map((part, i) => (i % 2 ? (values[part] ?? '') : part)).join('') + (hit.stop ?? '')
  }
  function told(hits: Hit[] | null): string | null {
    const said = hits?.map(fill)
    return !said || said.includes(undefined) ? null : said.join(' ')
  }

  /** The text in the other language, or null when a part of it is unknown or not translated. */
  function translated(text: string): string | null {
    const mark = /^[✓✗⚠] /.exec(text)?.[0] ?? '', plain = text.slice(mark.length).replace(PARAMETER, '')
    const whole = mark ? cut(text) : null
    if (whole) return told(whole)
    const said = told(cut(plain))
    return said === null ? null : mark + said
  }

  return { say: (text: string) => translated(text) ?? text, translated, cut: (text: string) => cut(text)?.map((hit) => hit.is.pattern) ?? null }
}
