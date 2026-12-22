import { createDemo, type Demo, type SavedDemo } from '../../mock-bot/demo.mjs'
import { useConnections, type DemoStep } from '../state/connections.ts'
import { db } from '../state/db.ts'

/**
 * The demo's world (docs/adr/0013 in Beyond-Bot-Bybit): the simulated bot, for one visitor, on this device. api/client.ts hands it the
 * commands of a demo's connection instead of sending them anywhere. It is kept on the device, so what they started is there tomorrow.
 */
const at = (id: string) => `demo:world:${id}`
const worlds = new Map<string, Promise<Demo>>()
const visitOf = (id: string) => useConnections.getState().connections.find((connection) => connection.id === id)

/** Keeps it on the device, unless it was left meanwhile. */
const keep = async (id: string, world: Demo) => {
  if (visitOf(id)?.demo) await db.set(at(id), world.save())
}

// It ends with its connection, whichever way that goes: the visitor left, or signed in as a person.
useConnections.subscribe(({ connections }) => {
  for (const [id, world] of worlds)
    if (!connections.some((connection) => connection.id === id)) {
      worlds.delete(id)
      void world.then((demo) => demo.stop()).catch(() => {})
    }
})

function worldOf(id: string): Promise<Demo> {
  let world = worlds.get(id)
  if (!world) {
    world = open(id)
    worlds.set(id, world)
    // A world that could not be opened is tried again at the next command.
    world.catch(() => worlds.delete(id))
  }
  return world
}

async function open(id: string): Promise<Demo> {
  const connection = visitOf(id)
  if (!connection?.demo) throw new Error('This demo is over.')
  const { seed, skipped } = connection.demo
  const world = createDemo({ name: connection.name, seed, saved: (await db.get<SavedDemo>(at(id))) ?? null, now: Date.now() + skipped })
  await world.prepare(Date.now() + skipped)
  await keep(id, world)
  return world
}

// Hours pass while the app is open, too: what they brought is kept when the visitor leaves.
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') for (const [id, world] of worlds) void world.then((demo) => keep(id, demo)).catch(() => {})
  })

/** What a command answers in the demo: its HTTP status and body, as the bot would send them; null when it was cancelled. */
export async function answerInDemo(id: string, args: string[], options: { account?: string | null; signal?: AbortSignal }) {
  // Left meanwhile: whoever asks this late is not waiting any more.
  if (!visitOf(id)?.demo) return null
  const world = await worldOf(id)
  const answer = await world.answer(args, options)
  if (args[0] === 'trading' || args[0] === 'orders') await keep(id, world)
  const step = stepDone(args)
  if (step && (answer?.body as { ok?: boolean } | undefined)?.ok) await tried(id, step)
  return answer
}

/** What the visitor just did of the things the demo suggests (OnHome.tsx). */
const stepDone = (args: string[]): DemoStep | null =>
  args[0] === 'trading' && args[1] === 'start' ? 'start' : args[0] === 'statement' && args.includes('--month') ? 'statement' : null

async function tried(id: string, step: DemoStep) {
  const done = visitOf(id)?.demo?.tried
  if (done && !done.includes(step)) await useConnections.getState().updateDemo(id, { tried: [...done, step] })
}

/** Lets days pass; how many it was (it goes on to Monday when they end at a weekend). */
export async function skipDays(id: string, days: number): Promise<number> {
  const world = await worldOf(id)
  const passed = await world.skip(days)
  await keep(id, world)
  const demo = visitOf(id)?.demo
  if (demo) await useConnections.getState().updateDemo(id, { skipped: demo.skipped + passed * 86_400_000 })
  if (days >= 7) await tried(id, 'skip')
  return passed
}
