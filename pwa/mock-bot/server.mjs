#!/usr/bin/env node
// The mock bot's HTTP side: the same contract as the real `beyondbot serve` (Api/CommandApi.cs, CommandRunner.cs).
// POST / with a Bearer key (401 otherwise), a body of at most 4,096 bytes (413), a command line or {"command"} or
// {"args"}; 400 for refused commands; one command at a time; CORS only for the listed origins (preflight without a
// key); a client that disconnects cancels its own command. Bot connections (Api/ApiConnections.cs): a request
// without X-BeyondBot-Connection reaches no account; the login that creates a connection answers with its token in
// `connection`; an unknown token, or an X-BeyondBot-Account the connection does not hold, is 403. People (people.mjs):
// signin needs no key; a person's token (bbp_…) is a bearer too, runs what their role may (403 otherwise), and acts on a
// connection of their own holding the accounts they reach. Portfolios (portfolio.mjs): `portfolio` and `activity`. Clients (clients.mjs): `clients …` and `fund accounts|manage|unmanage`. Data sources (data-sources.mjs): `data-source …`. The audit log (audit.mjs): each change, refused ones too.
//
//   node mock-bot/server.mjs [--port 8443] [--speed 60] [--signed-out] [--ordering-bug] [--add-delay 3500]
//   MOCK_BOT_KEY (default below), MOCK_BOT_ORIGINS ("*" = any localhost origin, or a comma list)
//
// Test control (no key, only with --control): POST /__mock/reset, /__mock/advance?ms=3600000, /__mock/config
import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createFund, describe, normalizeArgs, openToAnyone, refusal, refusedAnswer, splitLine } from './core.mjs'
import { createPeople } from './people.mjs'

export { describe, refusal }
export const DEFAULT_KEY = 'mock-bot-key-0123456789abcdef0123456789abcdef'
const MAX_BODY = 4096

/**
 * `strategies bundle --json` (Fund/StrategyBundle.cs): the made-up sample pack (sample-pack/, published with the engine by
 * npm run engine), as the real bot hands out its own: base64 in pieces of at most 4,000 characters, its size and SHA-256.
 */
function strategyBundle() {
  const pack = readFileSync(new URL('./sample-pack/BeyondBot.Strategies.dll', import.meta.url))
  const { version } = JSON.parse(readFileSync(new URL('../public/engine/version.json', import.meta.url), 'utf8'))
  const base64 = pack.toString('base64')
  const pieces = base64.match(/.{1,4000}/g)
  return { version, sha256: createHash('sha256').update(pack).digest('hex'), strategies: ['sample'], bytes: pack.length, pack: pieces }
}

export function startServer({ port = 8443, key = DEFAULT_KEY, origins = '*', control = false, log = false, botOptions = {} } = {}) {
  const newFund = (options) => createFund({ botOptions: options, newPeople: () => createPeople({ origins: (origin) => allowed(origin) }), newToken: () => randomBytes(32).toString('base64url'), bundle: strategyBundle })
  const allowed = (origin) => {
    if (!origin) return false
    if (origins === '*') return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    return origins.split(',').map((o) => o.trim()).includes(origin)
  }
  let fund = newFund(botOptions)

  const server = http.createServer((req, res) => {
    const origin = req.headers.origin
    if (allowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
    }
    const url = new URL(req.url, 'http://mock')

    if (control && url.pathname.startsWith('/__mock/')) {
      res.setHeader('Content-Type', 'application/json')
      if (url.pathname === '/__mock/reset') {
        fund.stop()
        const given = Object.fromEntries(url.searchParams)
        const flag = (name) => (name in given ? given[name] === '1' || given[name] === 'true' : botOptions[name])
        const number = (name) => (name in given ? Number(given[name]) : botOptions[name])
        fund = newFund({
          ...botOptions,
          signedIn: flag('signedIn') ?? true,
          trading: flag('trading') ?? true,
          orderingBug: flag('orderingBug') ?? false,
          databaseDown: flag('databaseDown') ?? false,
          addDelayMs: number('addDelayMs'),
          speed: number('speed'),
          seed: number('seed'),
        })
      } else if (url.pathname === '/__mock/end-sign-ins') fund.people.endSignIns()
      else if (url.pathname === '/__mock/age-sign-ins') fund.people.ageSignIns(Number(url.searchParams.get('ms') ?? 3600000))
      else if (url.pathname === '/__mock/advance') fund.bot.advance(Number(url.searchParams.get('ms') ?? 3600000))
      else if (url.pathname === '/__mock/config') {
        if (url.searchParams.has('orderingBug')) fund.bot.state.orderingBug = url.searchParams.get('orderingBug') === '1'
        if (url.searchParams.has('databaseDown')) fund.bot.state.databaseDown = url.searchParams.get('databaseDown') === '1'
      }
      return res.end(JSON.stringify({ ok: true, now: new Date(fund.bot.now()).toISOString() }))
    }

    if (req.method === 'OPTIONS') {
      // A browser's preflight carries no key; only allowed origins get CORS headers.
      if (allowed(origin)) {
        res.setHeader('Access-Control-Allow-Methods', 'POST')
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-BeyondBot-Connection, X-BeyondBot-Account')
      }
      res.statusCode = 204
      return res.end()
    }

    // Who asks: the API key, a person's token, or nobody (who may only sign in, checked with the command).
    const auth = String(req.headers.authorization ?? '').trim()
    const bearer = /^Bearer /i.test(auth) ? auth.slice(7).trim() : null
    const signedIn = bearer && bearer !== key ? fund.people.authenticate(bearer) : null
    const caller = bearer === key ? { kind: 'apiKey' } : signedIn ? { kind: 'person', ...signedIn } : !auth ? { kind: 'anonymous' } : null
    const unauthorized = () => {
      res.statusCode = 401
      res.setHeader('WWW-Authenticate', 'Bearer')
      return res.end()
    }
    if (!caller) return unauthorized()
    if (req.method !== 'POST' || url.pathname !== '/') {
      // Without a key, only a sign-in gets past the door, and that is a POST.
      if (caller.kind === 'anonymous') return unauthorized()
      res.statusCode = 405
      return res.end()
    }

    const chunks = []
    let size = 0
    let tooLarge = false
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) tooLarge = true
      else chunks.push(chunk)
    })
    req.on('end', async () => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      if (tooLarge) {
        res.statusCode = 413
        return res.end()
      }
      const body = Buffer.concat(chunks).toString('utf8')
      let args
      if (/application\/json/i.test(req.headers['content-type'] ?? '')) {
        try {
          const value = JSON.parse(body)
          if (Array.isArray(value.args) && value.command == null && value.args.every((a) => typeof a === 'string')) args = value.args
          else if (typeof value.command === 'string' && value.args == null) args = splitLine(value.command)
          else throw new Error('give either "command" (a string) or "args" (an array of strings).')
        } catch (error) {
          res.statusCode = 400
          return res.end(JSON.stringify(refusedAnswer('', { message: `The body is not a command: ${error.message}`, hint: 'Send {"command": "market list"} or {"args": ["market", "list"]}.' })))
        }
      } else args = splitLine(body)
      args = normalizeArgs(args)
      if (caller.kind === 'anonymous' && !openToAnyone(args)) return unauthorized()
      const no = refusal(args)
      if (no) {
        res.statusCode = 400
        return res.end(JSON.stringify(refusedAnswer(describe(args), no)))
      }

      const controller = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) controller.abort()
      })
      const header = (name) => String(req.headers[name] ?? '').trim() || null
      const done = await fund.answer(args, { caller, connection: header('x-beyondbot-connection'), account: header('x-beyondbot-account'), signal: controller.signal })
      if (!done || res.writableEnded) return
      if (log) console.log(`API: ${done.body.command} → exit code ${done.body.exitCode} in ${done.body.elapsedMs} ms`)
      res.statusCode = done.status
      res.end(JSON.stringify(done.body))
    })
  })

  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, key, bot: () => fund.bot, close: () => new Promise((done) => { fund.stop(); server.close(done) }) })),
  )
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2)
  const value = (name, fallback) => {
    const i = argv.indexOf(name)
    return i >= 0 ? argv[i + 1] : fallback
  }
  const running = await startServer({
    port: Number(value('--port', process.env.MOCK_BOT_PORT ?? 8443)),
    key: process.env.MOCK_BOT_KEY ?? DEFAULT_KEY,
    origins: process.env.MOCK_BOT_ORIGINS ?? '*',
    control: argv.includes('--control'),
    log: !argv.includes('--quiet'),
    botOptions: {
      speed: Number(value('--speed', process.env.MOCK_BOT_SPEED ?? 1)),
      signedIn: !argv.includes('--signed-out'),
      orderingBug: argv.includes('--ordering-bug'),
      addDelayMs: Number(value('--add-delay', 3500)),
      start: value('--now', null) ? Date.parse(value('--now', null)) : undefined,
    },
  })
  console.log(`Mock Beyond Bot on http://127.0.0.1:${running.port}/  key: ${running.key}`)
}
