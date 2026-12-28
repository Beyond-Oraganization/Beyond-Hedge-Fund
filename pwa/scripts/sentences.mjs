#!/usr/bin/env node
// Writes src/language/bot-sentences.json: the sentences of the bot (its sentences.json) that an app anybody can read may
// hold, and those of the demo's simulated bot. It stops, and writes nothing, at a folder of the bot nobody has decided about
// and when a strategy's name shows up.
//
//   BEYONDBOT_REPO=~/Documents/Programming/Beyond-Bot-Bybit npm run sentences
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/** The bot's folders whose sentences people can meet. */
const IN = /^(Fund|Trading|Accounts|Backtesting|TraderLink|StrategyLink|Core|Market|Trader\/(Sessions|Orders|Accounts|Api)|Infrastructure\/(Brokers|Accounts)|Cli\/Commands)\/|^Api\/(CommandRunner|ApiConnections|DotNetPasskeys|OutputRecorder)|^Cli\/(ErrorReporter|Prompts|TypeRegistrar)|^Cli\/Rendering\/(SizingViews|TradingViews|AccountViews|SymbolViews)/
/** Those that never leave the bot; NEVER wins over IN. */
const NEVER = /^(Strategies|Tui|Hosting|Contracts|Native|Session|Trader\/Hosting|Infrastructure\/Persistence)\/|^Program\.cs$|^Api\/(ApiKey|ApiSecrets|CommandApi|DecisionApi|ErrorCodes|SenderApi)|^Cli\/(CommandLine|OneShot|Shell|StartupAccounts|Rendering\/(BacktestViews|CandleExport|Format|SessionView)|Commands\/(Serve|Run)Command)|^Accounts\/PasswordFile|^Trader\/Accounts\/RecoveryVault|^Fund\/(Signals\/SignalTexts|Telegram\/(TelegramTexts|Messages|ChatNumbers)|Alerts\/(AlertTexts|OutsideCheck))|^StrategyLink\/StrategyProcesses/
/** A sentence that speaks of the server or of how it is looked after (its copies, keys and logs), wherever it is said. */
export const SERVER = /nightly|database has no copy|copies of the database|newest copy|copy of the keys|stored secret|log file|service['’]s log|README|\{\{[A-Z]|BybitBroker|Deploy a newer|runbook|BEYONDBOT_|BeyondBot\.[A-Z]|beyondbot-|\/(etc|var|opt|home)\/|systemd|systemctl|certificate|socket|\.sock\b|MySQL|\.env\b|people\.key|recovery key|LoadCredential|appsettings|journalctl/i

/** A sentence of a terminal (its colour marks, the commands that start the bot there): the app never shows one. */
const TERMINAL = /\[\/\]|beyondbot (run|shell|ui)\b/

/** Who can meet a sentence, by where the bot says it. Rather too many for clients than one too few: it decides which translations must be there. */
const readerOf = (file) =>
  /^StrategyLink\//.test(file) ? 'staff'
    : /^(Fund|Trading|Accounts|TraderLink|Trader|Infrastructure|Api)\/|^Core\/(Sizing|Trading|Domain)\/|^Cli\/(ErrorReporter|Rendering\/SizingViews|Commands\/(Trading|People|Keys|Fund|Menu|Statement|Activity|Portfolio|Published)\w*\.cs)/.test(file) ? 'client'
    : /^(Core|Backtesting)\/|^Cli\/Commands\/(Backtest|Strateg|Indicator|Sweep)/.test(file) ? 'backtest' : 'staff'
const RANK = { client: 0, staff: 1, backtest: 2 }
const LETTERS = /\p{L}{2,}/u
/** Two words with something between them; not a command ("trading start <SETUP>"). */
const isSentence = (p) => /\s/.test(p) && /[A-Za-z]{2,}[^A-Za-z]+[A-Za-z]{2,}/.test(p) && !/^[a-z][a-z-]*( [a-z<[][^ ]*)*$/.test(p)

/** A gap: null for a name or anything else, the number's format, or the words the bot itself may put there; `closed` when nothing else can stand there. */
function gapOf(gap) {
  if (gap === null || typeof gap === 'string') return gap
  const { format = null, words = [], closed } = gap
  const said = words.filter((word) => closed || LETTERS.test(word.pattern.replace(/\{\d+\}/g, ' ')))
  if (!said.length) return format
  return { ...(format && { format }), ...(closed && { closed }), words: said.filter((word) => !SERVER.test(word.pattern)).map((word) => ({ pattern: word.pattern, gaps: word.gaps.map(gapOf) })) }
}

/** A sentence and every one its gaps can hold. */
const within = (p) => [p.pattern, ...p.gaps.flatMap((gap) => (gap && typeof gap === 'object' ? gap.words.flatMap(within) : []))]

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Which of `secrets` stand in `text` as words of their own. */
export const namesIn = (text, secrets) => secrets.filter((name) => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, 'iu').test(text))

/** The sentences of one file of the simulated bot, found by TypeScript's own parser; a value in one is a gap of any kind. */
export function mockSentences(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const found = []
  const sealed = (text) => text.replaceAll('{', '{{').replaceAll('}', '}}')
  const look = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      const parts = ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)] : [node.text]
      const pattern = parts.map(sealed).reduce((all, part, i) => `${all}{${i - 1}}${part}`)
      const sentence = /[A-Za-z]{3,}[^A-Za-z{]+[A-Za-z{]/.test(pattern) && /[.?!:]$|^[A-Z✓].* .* /.test(pattern) && !/^[a-z-]+( |$)/.test(pattern) && !pattern.includes('\n')
      if (sentence && !SERVER.test(pattern)) found.push({ pattern, gaps: parts.slice(1).map(() => null), reader: 'client' })
    }
    ts.forEachChild(node, look)
  }
  look(tree)
  return found
}

/**
 * The list for the app, from the bot's sentences and the simulated bot's. `secrets`: the strategies' names, none of which may
 * be in it.
 */
/** What never goes into the list, whoever says it: a strategy's rule, and a line with no word to translate (only names). */
const RULE = /--rule\b|\bon cross (up|down) (above|below)\b/
const unfit = (pattern) => RULE.test(pattern) || !/(?<![A-Za-z])[A-Z]?[a-z]+(?![A-Za-z])/.test(pattern.replace(/\{+[^{}]*\}+/g, ' '))

export function filterSentences(all, { secrets, mock }) {
  const whole = all.filter((p) => !p.piece && isSentence(p.pattern))
  // Every folder is decided. A new one stops the script instead of dropping its sentences in silence.
  const undecided = [...new Set(whole.map((p) => p.file).filter((file) => !IN.test(file) && !NEVER.test(file)))]
  if (undecided.length) throw new Error(`On neither list, IN or NEVER: ${undecided.join(', ')}`)
  const allowed = whole.filter((p) => IN.test(p.file) && !NEVER.test(p.file))
  const found = new Map()
  for (const p of allowed.filter((p) => !SERVER.test(p.pattern) && !TERMINAL.test(p.pattern))) {
    const reader = readerOf(p.file), before = found.get(p.pattern)
    if (!before || RANK[reader] < RANK[before.reader]) found.set(p.pattern, { pattern: p.pattern, gaps: p.gaps.map(gapOf), reader })
  }
  for (const p of mock) if (!found.has(p.pattern)) found.set(p.pattern, p)
  const list = [...found.values()].filter((p) => !unfit(p.pattern)).sort((a, b) => (a.pattern < b.pattern ? -1 : 1))
  const leaks = list.filter((p) => within(p).some((text) => namesIn(text, secrets).length))
  if (leaks.length) throw new Error(`A strategy's name shows up in ${leaks.length} sentence(s); nothing was written:\n${leaks.map((p) => `   ${p.pattern.slice(0, 160)}`).join('\n')}`)
  return { list, server: new Set(allowed.filter((p) => SERVER.test(p.pattern)).map((p) => p.pattern)).size }
}

function main() {
  const repo = (process.env.BEYONDBOT_REPO ?? join(homedir(), 'Documents', 'Programming', 'Beyond-Bot-Bybit')).replace(/^~(?=\/)/, homedir())
  const sentences = join(repo, 'sentences.json'), names = join(repo, 'scripts', 'secret-names.sh')
  if (!existsSync(sentences) || !existsSync(names)) {
    console.error(`No bot repository with sentences.json and scripts/secret-names.sh at ${repo}. Set BEYONDBOT_REPO to it.`)
    process.exit(2)
  }
  const listed = spawnSync('bash', [names], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  if (listed.status !== 0) process.exit(listed.status ?? 1)
  const secrets = listed.stdout.split('\n').filter(Boolean)
  // With no names to look for, every list would pass.
  if (!secrets.length) {
    console.error('The bot’s scripts/secret-names.sh named nothing; nothing was written.')
    process.exit(1)
  }

  const mockFolder = fileURLToPath(new URL('../mock-bot/', import.meta.url))
  const mock = readdirSync(mockFolder).filter((name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs') && name !== 'server.mjs').sort().flatMap((name) => mockSentences(name, readFileSync(join(mockFolder, name), 'utf8')))
  const { list, server } = filterSentences(JSON.parse(readFileSync(sentences, 'utf8')), { secrets, mock })

  // Nothing of the fund's in any file of the language folder, the translations included.
  const language = fileURLToPath(new URL('../src/language/', import.meta.url))
  const leaking = readdirSync(language, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'bot-sentences.json')
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => namesIn(readFileSync(path, 'utf8'), secrets).length)
  if (leaking.length) {
    console.error(`A strategy's name stands in ${leaking.join(', ')}; nothing was written.`)
    process.exit(1)
  }

  writeFileSync(join(language, 'bot-sentences.json'), `${JSON.stringify(list, null, 1)}\n`)
  const readers = Object.entries(Object.groupBy(list, (p) => p.reader)).map(([reader, of]) => `${reader} ${of.length}`).join(', ')
  console.log(`${list.length} sentences for the app (${readers}), ${server} left out because they speak of the server, ${secrets.length} strategy names looked for.`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
