import { describe, expect, it, vi } from 'vitest'
import { sweepTrials } from '../backtest/fixtures.ts'
import { createEngine, EngineCancelled, poolSize, shareSize, sweepShareSize, type EngineWorker } from './engine.ts'
import type { CandleColumns, DeviceScenarios, EngineRequest, ScenarioResult } from './types.ts'
import type { WorkerCall, WorkerReply } from './worker.ts'

/**
 * The engine's worker pool, with fake workers that answer as the bot's engine does: one result per scenario of the
 * share they were given. The real engine is the bot's code, tested there and end to end.
 */

const request: EngineRequest = { strategy: 'sample', symbol: 'XAUUSD', interval: '1h', scenarios: { method: 'Bootstrap', seed: 42 } }
const candles: CandleColumns = { time: new Float64Array(3), open: new Float64Array(3), high: new Float64Array(3), low: new Float64Array(3), close: new Float64Array(3), volume: new Float64Array(3) }

const result = (scenario: number): ScenarioResult => ({ scenario, finalBalance: 1000 + scenario, returnPercent: 0, maxDrawdownPercent: 0, trades: 1, winRate: 0, points: [1000] })

type Simulate = Extract<WorkerCall, { kind: 'simulate' }>

class FakeWorker implements EngineWorker {
  onmessage: ((event: MessageEvent<WorkerReply>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  terminated = false
  calls: Simulate[] = []

  constructor(private readonly answer: (call: Simulate) => object | null) {}

  postMessage(call: WorkerCall) {
    if (call.kind !== 'simulate') return
    this.calls.push(call)
    const reply = this.answer(call)
    // A real worker answers later, never in the same turn.
    if (reply) setTimeout(() => this.onmessage?.({ data: { id: call.id, value: JSON.stringify(reply) } } as MessageEvent<WorkerReply>), 1)
  }

  terminate() {
    this.terminated = true
  }
}

const scenarios = (call: Simulate): DeviceScenarios => ({
  ok: true, engine: '2.2.0', method: 'Bootstrap', seed: 42, meanBlockLength: 36, drift: null, volatility: null, computedMs: 5,
  results: Array.from({ length: call.count }, (_, i) => result(call.first + i)).reverse(),
  prices: call.first < 20 ? [{ scenario: call.first, closes: [1, 2] }] : [],
})

function pool(workers: number, answer: (call: Simulate) => object | null = scenarios) {
  const started: FakeWorker[] = []
  const engine = createEngine({ base: 'https://app.test/engine/', workers, spawn: () => started[started.push(new FakeWorker(answer)) - 1]! })
  return { engine, started }
}

describe('a Monte Carlo on this device', () => {
  it('shares the scenarios out to the workers, and answers them in scenario order', async () => {
    const { engine, started } = pool(3)

    const answer = await engine.simulate(request, candles, 20)

    expect(answer.ok && answer.results.map((r) => r.scenario)).toEqual(Array.from({ length: 20 }, (_, i) => i))
    expect(started).toHaveLength(3)
    expect(started.every((worker) => worker.calls.length > 0)).toBe(true)
  })

  it('gives every share the same request, so every worker makes its scenarios with the same seed', async () => {
    const { engine, started } = pool(3)

    await engine.simulate(request, candles, 20)

    const asked = new Set(started.flatMap((worker) => worker.calls.map((call) => call.request)))
    expect([...asked]).toEqual([JSON.stringify(request)])
  })

  it('says how many scenarios are done after each share', async () => {
    const { engine } = pool(2)
    const progress: number[] = []

    await engine.simulate(request, candles, 30, { onProgress: (done) => progress.push(done) })

    expect(progress.at(-1)).toBe(30)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    expect(progress.length).toBeGreaterThan(2)
  })

  it('starts no more workers than there are scenarios', async () => {
    const { engine, started } = pool(6)

    await engine.simulate(request, candles, 2)

    expect(started).toHaveLength(2)
  })

  it('answers the engine’s message for a request it refuses', async () => {
    const { engine } = pool(2, (call) => ({ ok: false, engine: '2.2.0', error: { message: `refused ${call.first}` } }))

    const answer = await engine.simulate(request, candles, 10)

    expect(answer.ok).toBe(false)
  })

  it('stops every worker when cancelled', async () => {
    const { engine, started } = pool(3, () => null)
    const controller = new AbortController()

    const running = engine.simulate(request, candles, 20, { signal: controller.signal })
    controller.abort()

    await expect(running).rejects.toBeInstanceOf(EngineCancelled)
    expect(started.every((worker) => worker.terminated)).toBe(true)
  })

  it('runs in one worker per spare core, at most 6, fewer where memory is short', () => {
    expect(poolSize({ cores: 10 })).toBe(6)
    expect(poolSize({ cores: 4 })).toBe(3)
    expect(poolSize({ cores: 1 })).toBe(1)
    expect(poolSize({ cores: 8, memoryGb: 4 })).toBe(2)
    expect(poolSize({ cores: 8, memoryGb: 8 })).toBe(5)
    expect(poolSize({ cores: 6, touch: true })).toBe(3)
  })

  it('makes shares small enough to report progress often, and at most 25 scenarios', () => {
    expect([shareSize(200, 6), shareSize(1000, 6), shareSize(3, 6)]).toEqual([7, 25, 1])
  })
})

/** A worker that records every call and answers each kind as the bot's engine would. */
class RecordingWorker implements EngineWorker {
  onmessage: ((event: MessageEvent<WorkerReply>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  terminated = false
  kinds: WorkerCall['kind'][] = []

  constructor(private readonly loadAnswer: object) {}

  postMessage(call: WorkerCall) {
    this.kinds.push(call.kind)
    const value = call.kind === 'load' ? this.loadAnswer : { ok: true, engine: '2.4.0' }
    setTimeout(() => this.onmessage?.({ data: { id: call.id, value: JSON.stringify(value) } } as MessageEvent<WorkerReply>), 1)
  }

  terminate() {
    this.terminated = true
  }
}

describe('the strategy pack in the engine', () => {
  const pack = { sha256: 'a'.repeat(64), bytes: new Uint8Array([77, 90, 1]) }
  const loadedOk = { ok: true, engine: '2.4.0', strategies: ['sample'] }

  function recording(loadAnswer: object = loadedOk) {
    const started: RecordingWorker[] = []
    const engine = createEngine({ base: 'https://app.test/engine/', workers: 2, spawn: () => started[started.push(new RecordingWorker(loadAnswer)) - 1]! })
    return { engine, started }
  }

  it('reaches each worker once, before its first backtest', async () => {
    const { engine, started } = recording()
    engine.setStrategies(pack)

    await engine.backtest(request, candles)
    await engine.backtest(request, candles)
    await engine.summarize({ initialBalance: 1000, real: result(0), results: [] })

    expect(started[0]!.kinds).toEqual(['load', 'backtest', 'backtest', 'summarize'])
  })

  it('is not sent without one: the engine answers that no strategies are loaded', async () => {
    const { engine, started } = recording()

    await engine.backtest(request, candles)

    expect(started[0]!.kinds).toEqual(['backtest'])
  })

  it('refused by the engine, fails the backtest with the engine’s reason', async () => {
    const { engine } = recording({ ok: false, engine: '2.4.0', error: { message: 'The strategy pack is version 2.5.0 and this engine is 2.4.0; they must be the same. Update the app.' } })
    engine.setStrategies(pack)

    await expect(engine.backtest(request, candles)).rejects.toThrow('Update the app.')
  })

  it('changed or taken away, stops the workers that hold the old one', async () => {
    const { engine, started } = recording()
    engine.setStrategies(pack)
    await engine.backtest(request, candles)

    engine.setStrategies(pack)
    expect(started[0]!.terminated).toBe(false)
    engine.setStrategies(null)
    expect(started[0]!.terminated).toBe(true)

    await engine.backtest(request, candles)
    expect(started[1]!.kinds).toEqual(['backtest'])
  })
})

describe('a backtest in another currency (engine 2.8.0)', () => {
  it('sends the conversion’s candles with every share of a Monte Carlo, and none without one', async () => {
    const converted = pool(2)
    const plain = pool(2)
    const conversion = { time: [1, 2], close: [1.08, 1.1] }

    await converted.engine.simulate(request, candles, 4, { conversion })
    await plain.engine.simulate(request, candles, 4)

    const sent = (started: FakeWorker[]) => started.flatMap((worker) => worker.calls.map((call) => call.conversion))
    expect(sent(converted.started).every((columns) => columns === conversion)).toBe(true)
    expect(sent(plain.started).every((columns) => columns.time.length === 0 && columns.close.length === 0)).toBe(true)
  })

  it('plans the conversion without waiting for the strategy pack', async () => {
    const started: RecordingWorker[] = []
    const engine = createEngine({ base: 'https://app.test/engine/', workers: 1, spawn: () => started[started.push(new RecordingWorker({ ok: true })) - 1]! })
    engine.setStrategies({ sha256: 'b'.repeat(64), bytes: new Uint8Array([1]) })

    await engine.planConversion({ symbol: 'XAUUSD', currency: 'EUR', markets: ['EURUSD'] })

    expect(started[0]!.kinds).toEqual(['planConversion'])
  })
})

describe('several backtests at once (engine 2.9.0)', () => {
  it('spreads the legs over the workers and answers them in the legs’ order', async () => {
    const started: RecordingWorker[] = []
    const engine = createEngine({ base: 'https://app.test/engine/', workers: 2, spawn: () => started[started.push(new RecordingWorker({ ok: true })) - 1]! })
    const done: number[] = []

    const answers = await engine.backtestAll([{ request, candles }, { request: { ...request, symbol: 'EURUSD' }, candles }, { request, candles }], { onProgress: (count) => done.push(count) })

    expect(answers).toHaveLength(3)
    expect(started).toHaveLength(2)
    expect(started.flatMap((worker) => worker.kinds)).toEqual(['backtest', 'backtest', 'backtest'])
    expect(done).toEqual([1, 2, 3])
  })

  it('adds the legs up without waiting for the strategy pack', async () => {
    const started: RecordingWorker[] = []
    const engine = createEngine({ base: 'https://app.test/engine/', workers: 1, spawn: () => started[started.push(new RecordingWorker({ ok: true })) - 1]! })
    engine.setStrategies({ sha256: 'c'.repeat(64), bytes: new Uint8Array([1]) })

    await engine.combine({ currency: 'EUR', riskFree: 0, legs: [] })

    expect(started[0]!.kinds).toEqual(['combine'])
  })
})

describe('a parameter sweep (engine 2.10.0)', () => {
  const sweepRequest = { base: request, vary: [{ name: 'length', values: [10, 20, 30] }] }
  /** A trial whose returns are two days: 0, then its number. */
  const trial = (index: number) => ({ index, parameters: {}, ruleSet: 0, steps: [index], returns: btoa(String.fromCharCode(...new Uint8Array(new Float32Array([0, index]).buffer))) })

  it('shares the trials out a few at a time and puts them back in order, with the days of the first share', async () => {
    const asked: { first: number; count: number }[] = []
    const started: EngineWorker[] = []
    const engine = createEngine({
      base: 'https://app.test/engine/',
      workers: 2,
      spawn: () => {
        const worker: EngineWorker = {
          onmessage: null,
          onerror: null,
          terminate() {},
          postMessage(call: WorkerCall) {
            if (call.kind !== 'sweep') return
            asked.push({ first: call.first, count: call.count })
            const value = { ok: true, engine: '2.10.0', first: call.first, count: call.count, days: call.first === 0 ? ['2025-01-06'] : null, daysPerYear: 261, holdOutStart: 1,
              trials: Array.from({ length: call.count }, (_, i) => trial(call.first + i)).reverse(), problems: [], computedMs: 3 }
            setTimeout(() => worker.onmessage?.({ data: { id: call.id, value: JSON.stringify(value) } } as MessageEvent<WorkerReply>), 1)
          },
        }
        started.push(worker)
        return worker
      },
    })
    const progress: number[] = []

    const answer = await engine.sweep(sweepRequest, candles, 24, { onProgress: (done) => progress.push(done) })

    expect(answer.ok && answer.trials.map((t) => t.index)).toEqual(Array.from({ length: 24 }, (_, i) => i))
    expect(answer.ok && answer.days).toEqual(['2025-01-06'])
    // Every trial's returns, in one block at its number's place, and no longer on the trials.
    expect(answer.ok && Array.from(new Float32Array(answer.returns.buffer))).toEqual(Array.from({ length: 24 }, (_, i) => [0, i]).flat())
    expect(answer.ok && answer.trials.some((t) => 'returns' in t)).toBe(false)
    expect(asked.every((share) => share.count === 3)).toBe(true)
    expect(progress.at(-1)).toBe(24)
    expect(started).toHaveLength(2)
  })

  it('says after the first share that the device has no room for so many trials, not at the end', async () => {
    let asked = 0
    const engine = createEngine({
      base: 'https://app.test/engine/',
      workers: 1,
      spawn: () => {
        const worker: EngineWorker = {
          onmessage: null,
          onerror: null,
          terminate() {},
          postMessage(call: WorkerCall) {
            asked++
            const value = { ok: true, engine: '2.14.0', first: 0, count: 10, days: ['2025-01-06', '2025-01-07'], daysPerYear: 261, holdOutStart: 1, trials: [trial(0)], problems: [], computedMs: 3 }
            setTimeout(() => worker.onmessage?.({ data: { id: call.id, value: JSON.stringify(value) } } as MessageEvent<WorkerReply>), 1)
          },
        }
        return worker
      },
    })
    const Real = globalThis.Uint8Array
    // What a browser does when it has not got so much memory.
    vi.stubGlobal('Uint8Array', class extends Real { constructor(size: number) { if (size > 1_000_000) throw new RangeError('Array buffer allocation failed'); super(size) } })
    try {
      const answer = await engine.sweep(sweepRequest, candles, 200_000)
      expect(answer.ok ? '' : answer.error.message).toMatch(/^This device has no room for the daily returns of 200,000 trials \(1\.5 MB\)\./)
      expect(asked).toBe(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('sizes its shares from one to ten trials', () => {
    expect([sweepShareSize(1, 6), sweepShareSize(30, 6), sweepShareSize(1000, 6)]).toEqual([1, 1, 10])
  })

  it('sums the sweep up without waiting for the strategy pack', async () => {
    const started: RecordingWorker[] = []
    const engine = createEngine({ base: 'https://app.test/engine/', workers: 1, spawn: () => started[started.push(new RecordingWorker({ ok: true })) - 1]! })
    engine.setStrategies({ sha256: 'd'.repeat(64), bytes: new Uint8Array([1]) })

    await engine.summarizeSweep({ sweep: sweepRequest, axes: [], markets: [] }, [])

    expect(started[0]!.kinds).toEqual(['summarizeSweep'])
  })

  it('sends the summary only what it reads of a trial, and hands the returns over beside it', async () => {
    const sent: { call: WorkerCall; transfer: Transferable[] | undefined }[] = []
    const engine = createEngine({
      base: 'https://app.test/engine/',
      workers: 1,
      spawn: () => {
        const worker: EngineWorker = {
          onmessage: null,
          onerror: null,
          terminate() {},
          postMessage(call: WorkerCall, transfer?: Transferable[]) {
            sent.push({ call, transfer })
            setTimeout(() => worker.onmessage?.({ data: { id: call.id, value: '{"ok":true}' } } as MessageEvent<WorkerReply>), 1)
          },
        }
        return worker
      },
    })
    const returns = new Uint8Array(new Float32Array([0, 0.5]).buffer)

    await engine.summarizeSweep({ sweep: sweepRequest, axes: [], markets: [{ label: 'XAUUSD 1h', days: ['2025-01-06', '2025-01-07'], daysPerYear: 261, trials: sweepTrials().slice(0, 1) }] }, [returns])

    const { call, transfer } = sent[0]!
    if (call.kind !== 'summarizeSweep') throw new Error(call.kind)
    const figures = { sharpe: 0.2, sortino: 0.24, calmar: 0.2, alphaT: 0.4 }
    expect(JSON.parse(call.request).markets[0].trials).toEqual([
      { index: 0, ruleSet: 0, steps: [0, 0, 0], inSample: figures, outOfSample: { sharpe: 0.1, sortino: 0.12, calmar: 0.1, alphaT: 0.2 }, longestHoldingDays: 2, eligible: true },
    ])
    expect(call.returns).toEqual([returns])
    expect(transfer).toEqual([returns.buffer])
  })
})

describe('a combined Monte Carlo (engine 2.11.0)', () => {
  const combinedRequest = { currency: 'EUR', riskFree: 0, legs: [], markets: [{ symbol: 'XAUUSD', interval: '1h', count: 3 }], scenarios: { method: 'Bootstrap' as const, seed: 1 } }

  it('shares the scenarios out a few at a time, in order, with the real history of the first share', async () => {
    const asked: { first: number; count: number }[] = []
    const engine = createEngine({
      base: 'https://app.test/engine/',
      workers: 2,
      spawn: () => {
        const worker: EngineWorker = {
          onmessage: null,
          onerror: null,
          terminate() {},
          postMessage(call: WorkerCall) {
            if (call.kind !== 'simulateCombined') return
            asked.push({ first: call.first, count: call.count })
            const value = {
              ok: true, engine: '2.11.0', method: 'Bootstrap', seed: 1, meanBlockDays: 5, correlations: null, notes: [], pointTimes: [],
              real: call.first === 0 ? result(-1) : null, results: Array.from({ length: call.count }, (_, i) => result(call.first + i)).reverse(), computedMs: 2,
            }
            setTimeout(() => worker.onmessage?.({ data: { id: call.id, value: JSON.stringify(value) } } as MessageEvent<WorkerReply>), 1)
          },
        }
        return worker
      },
    })
    const progress: number[] = []

    const answer = await engine.simulateCombined(combinedRequest, candles, 24, { onProgress: (done) => progress.push(done) })

    expect(answer.ok && answer.results.map((r) => r.scenario)).toEqual(Array.from({ length: 24 }, (_, i) => i))
    expect(answer.ok && answer.real?.scenario).toBe(-1)
    expect(asked.every((share) => share.count === 3)).toBe(true)
    expect(progress.at(-1)).toBe(24)
  })

  it('answers the engine’s message for a wrong request, and hands out no more shares', async () => {
    const asked: number[] = []
    const failure = { ok: false, engine: '2.11.0', error: { message: 'ETHUSDT 1h is not in the bundle: add its candles to \'markets\'.' } }
    const engine = createEngine({
      base: 'https://app.test/engine/',
      workers: 1,
      spawn: () => {
        const worker: EngineWorker = {
          onmessage: null,
          onerror: null,
          terminate() {},
          postMessage(call: WorkerCall) {
            if (call.kind !== 'simulateCombined') return
            asked.push(call.first)
            setTimeout(() => worker.onmessage?.({ data: { id: call.id, value: JSON.stringify(failure) } } as MessageEvent<WorkerReply>), 1)
          },
        }
        return worker
      },
    })

    const answer = await engine.simulateCombined(combinedRequest, candles, 30)

    expect(answer).toEqual(failure)
    expect(asked).toEqual([0])
  })
})
