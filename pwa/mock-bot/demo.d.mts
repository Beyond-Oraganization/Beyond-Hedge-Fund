export type Demo = {
  visitor: { login: string; name: string }
  now(): number
  /** Brings a new or a saved demo up to `time`, trading every hour in between. */
  prepare(time?: number): Promise<void>
  /** A command, as the bot would answer it; null when `signal` ended it. */
  answer(args: string[], options?: { account?: string | null; signal?: AbortSignal }): Promise<{ status: number; body: unknown } | null>
  /** Lets days pass, on to Monday when they end at a weekend; how many it was. */
  skip(days: number): Promise<number>
  save(): SavedDemo
  stop(): void
}
export type SavedDemo = { version: number; bot: unknown }

export const DEMO_VERSION: number
export function createDemo(options: { name: string; seed: number; now?: number; saved?: SavedDemo | null; ticking?: boolean }): Demo
