#!/usr/bin/env node
// What the app says, read from its code, and the words files beside it. The guards (src/language/loose.node.test.ts) use the
// functions; run it for the table a second reader checks, and to take their changes back:
//
//   npm run words -- uk                  writes a table: English, translation, the file it is said in
//   npm run words -- uk words-uk.tsv     reads the translations of that table back into the words files
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

export const src = fileURLToPath(new URL('../src/', import.meta.url))
const language = join(src, 'language')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))

/** Files and folders whose every readable text is said through t or rich. */
export const { finished, except } = json(join(language, 'finished.json'))

const isSource = (name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts')
const under = (path) => (/\.tsx?$/.test(path) ? [path] : readdirSync(path, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? under(join(path, e.name)) : isSource(e.name) ? [join(path, e.name)] : [])))
/** Every finished file, as a path below src/. */
export const finishedFiles = () => finished.flatMap((entry) => under(join(src, entry))).map((file) => relative(src, file)).filter((file) => !except.includes(file))

const parse = (file) => ts.createSourceFile(file, readFileSync(join(src, file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)

const sealed = (text) => text.replaceAll('{', '{{').replaceAll('}', '}}')
/** The key of a sentence, as translator.ts makes it from the parts of a tagged template. */
const keyOf = (strings, mark) => strings.map(sealed).reduce((key, part, i) => `${key}{${i - 1}}${part}`) + (mark ? ` (${mark})` : '')

/** t`…`, t.as('mark')`…`, rich(…)`…`: the mark, or null when the tag is none of them. */
function tagOf(tag) {
  if (ts.isIdentifier(tag)) return tag.text === 't' || tag.text === 'rich' ? { mark: undefined } : null
  if (!ts.isCallExpression(tag)) return null
  if (ts.isIdentifier(tag.expression)) return tag.expression.text === 'rich' ? { mark: undefined } : null
  if (ts.isPropertyAccessExpression(tag.expression) && tag.expression.name.text === 'as') {
    const [mark] = tag.arguments
    return mark && ts.isStringLiteralLike(mark) ? { mark: mark.text } : null
  }
  return null
}

/** Every sentence a file says: its key, and the line it is on. */
export function sentencesIn(file) {
  const source = parse(file)
  const found = []
  const look = (node) => {
    if (ts.isTaggedTemplateExpression(node)) {
      const tag = tagOf(node.tag)
      if (tag) {
        const template = node.template
        const strings = ts.isNoSubstitutionTemplateLiteral(template) ? [template.text] : [template.head.text, ...template.templateSpans.map((span) => span.literal.text)]
        found.push({ key: keyOf(strings, tag.mark), line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 })
      }
    }
    ts.forEachChild(node, look)
  }
  look(source)
  return found
}

/** Words that are the same in every language, or are read by programs. */
const SAME = /^(Beyond Bot( …)?|Beyond Hedge Fund|Beyond|cTrader|Bybit|Kraken|Chrome|Edge|Safari|Firefox|Samsung Internet|Mac|Face ID|Touch ID|Windows Hello|English|Українська|Polski|Deutsch|UTC|PDF|PIN|API|USD|EUR|OK)$/
/** Written for programs: an address, a switch of the bot, a storage key, a header, a cipher, a locale, a line that is signed. */
const PROGRAMS = /^(\/|--|https?:\/\/|[\w-]+:|X-[\w-]+$|Content-Type$|AES-GCM$|[a-z]{2}-[A-Z]{2}$|beyond-[\w-]+\s)/
/** A time written for programs, such as "…T00:00:00Z". */
const TIME = /^…?T\d\d:\d\d/
const readable = (text) =>
  !TIME.test(text) &&
  /\p{L}{2,}/u.test(text) &&
  (/\p{L}{2,}[\s,.:;!?’'–-]+\S*\p{L}{2,}/u.test(text) || /^\p{Lu}\p{Ll}+[.?!…]?$/u.test(text.trim())) &&
  !/^[a-z0-9_./:#?=&%@+*,;|\\[\]{}()<>$^~`'"!\s-]+$/.test(text) &&
  !PROGRAMS.test(text) &&
  !SAME.test(text.trim())

/** Texts of a file that somebody would read and that go through no translator. */
export function looseTexts(file) {
  const source = parse(file)
  const kept = new Set(source.text.split('\n').flatMap((line, i) => (/\/\/ stays English/.test(line) ? [i] : [])))
  const found = []
  const look = (node) => {
    // Said in a language already, a type, an import (of either kind), or a comparison with a value.
    if (ts.isTaggedTemplateExpression(node) && tagOf(node.tag)) return ts.isTemplateExpression(node.template) ? node.template.templateSpans.forEach((span) => look(span.expression)) : undefined
    if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isCaseClause(node)) return
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return
    if (ts.isBinaryExpression(node) && /^[!=]==?$/.test(node.operatorToken.getText())) return
    const text = ts.isJsxText(node) || ts.isStringLiteralLike(node) ? node.text : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((span) => `…${span.literal.text}`).join('') : null
    // A line that says so in a comment holds words for programs or the bot, which stay English.
    if (text !== null && readable(text) && !kept.has(source.getLineAndCharacterOfPosition(node.getStart()).line)) found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}  ${text.trim().replace(/\s+/g, ' ').slice(0, 80)}`)
    ts.forEachChild(node, look)
  }
  look(source)
  return found
}

/** The modules a file imports for their values, as paths below src/. */
export function importsOf(file) {
  const source = readFileSync(join(src, file), 'utf8')
  return [...source.matchAll(/^(?:import|export) (?!type )[^;]*?from '(\.[^']+)'/gms)]
    .map((m) => relative(src, resolve(src, dirname(file), m[1])))
    .filter((name) => existsSync(join(src, name)) && isSource(name))
}

export const LANGUAGES = ['uk', 'pl', 'de']
/** The files a language's words lie in: the first ones, and every part. */
export const wordFiles = (code) => [join(language, `${code}.first.json`), ...readdirSync(join(language, 'words')).filter((name) => name.endsWith(`.${code}.json`)).sort().map((name) => join(language, 'words', name))]
/** A language's words, as the app joins them. */
export const wordsOf = (code) => Object.assign({}, ...wordFiles(code).map(json))

/** Where each sentence of the finished files is said first. */
export function saidIn() {
  const where = new Map()
  for (const file of finishedFiles()) for (const { key } of sentencesIn(file)) if (!where.has(key)) where.set(key, file)
  return where
}

const cell = (text) => text.replaceAll('\\', '\\\\').replaceAll('\t', '\\t').replaceAll('\n', '\\n')
const uncell = (text) => text.replace(/\\([\\tn])/g, (_, c) => ({ '\\': '\\', t: '\t', n: '\n' })[c])

function writeTable(code) {
  const words = wordsOf(code)
  const rows = [...saidIn()].map(([key, file]) => [file, key, words[key] ?? ''].map(cell).join('\t'))
  const path = join(tmpdir(), `words-${code}.tsv`)
  writeFileSync(path, ['file\tEnglish\ttranslation', ...rows, ''].join('\n'))
  console.log(`${rows.length} sentences in ${path}`)
}

function readTable(code, path) {
  const changed = new Map(readFileSync(path, 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map((line) => line.split('\t').map(uncell)).map(([, key, translation]) => [key, translation]))
  let count = 0
  for (const file of wordFiles(code)) {
    const words = json(file)
    for (const key of Object.keys(words)) {
      const next = changed.get(key)
      if (next && next !== words[key]) {
        words[key] = next
        count++
      }
    }
    writeFileSync(file, `${JSON.stringify(words, null, 2)}\n`)
  }
  console.log(`${count} translations changed.`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [code, table] = process.argv.slice(2)
  if (!LANGUAGES.includes(code)) {
    console.error(`Which language? npm run words -- ${LANGUAGES.join('|')} [table to read back]`)
    process.exit(2)
  }
  if (table) readTable(code, table)
  else writeTable(code)
}
