import { describe, expect, it } from 'vitest'
import list from './bot-sentences.json'
import { reader, type Pattern } from './bot.ts'

const patterns = list as unknown as Pattern[]
const within = (p: Pattern): string[] => [p.pattern, ...p.gaps.flatMap((gap) => (gap && typeof gap === 'object' ? gap.words.flatMap(within) : []))]
const keys = [...new Set(patterns.flatMap(within))]
const english = { number: (value: number, digits: number, grouped: boolean) => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: grouped }), plural: () => 'other' }

describe('every sentence of the list', () => {
  const same = reader(patterns, Object.fromEntries(keys.map((key) => [key, key])), english)
  // Another language: the bot's own letters become Greek capitals; names and numbers do not. What stays small was forgotten.
  const GREEK = 'ΑΒΨΔΕΦΓΗΙΞΚΛΜΝΟΠΘΡΣΤΥΩΣΧΥΖ'
  const greek = (text: string) => text.split(/(\{\d+\})/).map((part, i) => (i % 2 ? part : part.replace(/[A-Za-z]/g, (letter) => GREEK[letter.toLowerCase().charCodeAt(0) - 97]!))).join('')
  const other = reader(patterns, Object.fromEntries(keys.map((key) => [key, greek(key)])), english)
  const NAMES = ['Олена', 'C4-7', '7', 'ACCT-A', 'EURPLN 1H', "O'NEIL", '2026-12-23 09:00'], NUMBERS = ['1,234.50', '0', '-12.5', '1,000,000', '3']

  /** A sentence of the pattern: every word its gaps can hold in turn, awkward names and numbers in the others. */
  const made = (p: Pattern, turn: number, depth = 0): string => p.pattern.replaceAll('{{', '\u0001').replaceAll('}}', '\u0002').replace(/\{(\d+)\}/g, (_, n: string) => {
    const gap = p.gaps[Number(n)] ?? null, at = turn + Number(n)
    if (gap && typeof gap === 'object' && depth < 4) {
      const choices = [...gap.words, gap.closed ? '' : null], pick = choices[at % choices.length]!
      if (pick !== null) return pick === '' ? '' : made(pick as Pattern, turn + 1, depth + 1)
    }
    return /[0#]/.test((typeof gap === 'string' ? gap : gap?.format) ?? '') ? NUMBERS[at % NUMBERS.length]! : NAMES[at % NAMES.length]!
  }).replaceAll('\u0001', '{').replaceAll('\u0002', '}')

  /** Pieces and terminal texts the app never shows alone. Each new entry needs a reason. */
  const NOT_ALONE = new RegExp([
    /^ |\[\/\]|\[bold\]|^\{0\} of |^Position sizing: \{0\}\. $|^Added \{0\} |^No market on this device turns|^Place a market|is managed: the trading process|^Budget of a session|^The newest candle was only previewed|^\{0\}\. The smallest sizing/,
    // The test puts a date where only a currency stands, and then cannot tell it from the "budget" or "balance" after it.
    /is more than the \{1\} \{2\} \{3\}, so one stop|room for \{4\} at once|the smallest order is \{1\}\{2\}, worth/,
    // Names of a command's own options, which stay as they are; a prefix and an end that are never said by themselves.
    /may start: \{1\}\.$|^Unexpected error: $|^\{0\} was smaller than the broker takes$/,
    // What the test makes up, not the sentences, which the test below reads as the bot says them. The first has a date where only a
    // currency stands, before "balance" or "budget". The other two begin with a gap for the bot's words: the test puts nothing there,
    // or a name where only "balance" or "budget" stands.
    /^A position with this stop ties up|^\{0\} With this start |^\{0\} No position will ever open/,
    // The same with a gap for who was told of many signals: the bot never says the sentence without it.
    /^\{0\} All of them go out/,
  ].map((part) => part.source).join('|'))

  it('comes back letter for letter in English, and whole in another language', () => {
    const wrong: string[] = []
    for (const p of patterns) {
      if (NOT_ALONE.test(p.pattern) || (p.gaps.length > 0 && (p.pattern.replace(/\{\d+\}/g, '').match(/\p{L}/gu) ?? []).length < 8)) continue
      for (let turn = 0; turn < (p.gaps.length ? 12 : 1); turn++) {
        const text = made(p, turn), said = other.translated(text)
        if (same.translated(text) !== text) { wrong.push(`${text}\n  → ${same.translated(text) ?? 'not recognised'}`); break }
        if (said === null || /[a-z]{3,}/.test(said)) { wrong.push(`${text}\n  half translated → ${said ?? '–'}`); break }
      }
    }
    expect(wrong).toEqual([])
  }, 30_000) // Twelve turns of every sentence: seconds on a busy machine.

  it.each([
    'A position with this stop ties up 62% of the 10,000.00 USD balance as margin (1:30 here) and is worth 18.6× it.',
    'A position with this stop ties up 62% of the 10,000.00 USD budget as margin (1:30 here) and is worth 18.6× it.',
    "Bybit keeps one leverage per symbol: 'gold' trades XAUUSDT at 1:5. Stop it, or start this one at --leverage 5. With this start Bybit holds 1:10 for both.",
    "Bybit keeps one leverage per symbol: 'gold' trades XAUUSDT at 1:5. Stop it, or start this one at --leverage 5. With this start Bybit holds 1:10 for both, and 'gold' still sizes its positions at 1:5.",
    "The session's money is used up: 0.00 EUR (budget 100.00, results -100.00). No position will ever open with this budget and this size.",
  ])('reads whole, as the bot says it: %s', (text) => {
    expect(same.translated(text)).toBe(text)
    expect(other.translated(text)).not.toMatch(/balance|budget|ties up|With this start|No position|per symbol|opens no|used up/)
  })

  // Not read whole yet: the reader cuts at "XAUUSD: the smallest order is …" and takes everything before it for a name, so the
  // first words stay English. These say what it does today: each turns red once the sentence is read, and then belongs above.
  const belowSmallest =
    'fixed:40 makes a XAUUSD position of 0.01 (40.00 EUR), below the smallest order. XAUUSD: the smallest order is 1, worth 4,000.00 EUR at 4000. Choose --sizing fixed:4000.'
  for (const after of ['While the position is below the smallest order, a signal sends nothing: the broker would not take it.', 'No position will ever open with this budget and this size.'])
    it(`does not yet read whole: …below the smallest order… ${after}`, () => {
      expect(other.translated(`${belowSmallest} ${after}`)).toMatch(/makes a/)
    })
})

describe('in Ukrainian', () => {
  const uk = reader(patterns, {
    'A budget of {0} {1} is more than your largest here, {2} {3}{4}.': 'Бюджет {0} {1} більший за дозволений вам тут: {2} {3}{4}.',
    ' ({0}% of the {1} {2} balance{3})': ' ({0} % від балансу {1} {2}{3})',
    'This account has {0} session(s), the most you may run at once ({1}); stop one first.': 'На цьому рахунку вже {0, plural, one {# стратегія} few {# стратегії} many {# стратегій} other {# стратегії}}, більше одночасно не можна ({1}). Спершу зупиніть одну.',
  }, { number: (value, digits) => value.toLocaleString('uk', { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace(/\u00a0/g, ' '), plural: (value) => new Intl.PluralRules('uk').select(value) })

  it('counts the bot’s own words in a gap, so a sentence that holds another is read whole', () => {
    const held = '{0}. Every opening asks again, and opens nothing without an answer.'
    const nested = reader(
      [{ pattern: held, gaps: [null] }, { pattern: 'The size could not be checked: {0}', gaps: [{ closed: true, words: [{ pattern: held, gaps: [null] }] }] }, { pattern: '{0} could not be checked: {1}', gaps: [null, null] }],
      { [held]: '{0}. Кожне відкриття питає знову й без відповіді не відкриває нічого.', 'The size could not be checked: {0}': 'Розмір не вдалося перевірити: {0}', '{0} could not be checked: {1}': '{0} не вдалося перевірити: {1}' },
      { number: String, plural: () => 'other' },
    )
    expect(nested.say('The size could not be checked: C4-7. Every opening asks again, and opens nothing without an answer.')).toBe('Розмір не вдалося перевірити: C4-7. Кожне відкриття питає знову й без відповіді не відкриває нічого.')
  })

  it('writes amounts and counts as the language does', () => {
    expect(uk.say('A budget of 1,000.50 EUR is more than your largest here, 800.00 EUR (40% of the 2,000.00 EUR balance).')).toBe('Бюджет 1 000,50 EUR більший за дозволений вам тут: 800,00 EUR (40 % від балансу 2 000,00 EUR).')
    expect(uk.say('This account has 21 session(s), the most you may run at once (21); stop one first.')).toBe('На цьому рахунку вже 21 стратегія, більше одночасно не можна (21). Спершу зупиніть одну.')
  })
  it('leaves what it does not know, or cannot say whole, in English', () => {
    for (const text of ['Cash is trash.', 'No session called \'x\' trades for y.', 'This account has 2 session(s), the most you may run at once (2); stop one first. Cash is trash.']) expect(uk.say(text)).toBe(text)
  })
})
