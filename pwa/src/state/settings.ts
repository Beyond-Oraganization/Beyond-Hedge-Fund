import { create } from 'zustand'
import { db } from './db.ts'

/** Minutes away before a person's app locks, or `never`: only signing out ends it. */
export type PersonLock = number | 'never'

export type Settings = {
  /** How often the session is read while the app is visible. */
  refreshSeconds: number
  /** System notifications for trades and errors while the app runs (toasts are always on). */
  notifications: boolean
  /** Passphrase keys are forgotten after the app has been in the background this long. */
  autoLockMinutes: number
  /** The same for a person with a fast way back (auth/lock.ts); null before they chose, when it goes by their role. */
  personLock: PersonLock | null
  /** Logins that asked not to be offered a fast way in on this device again. */
  noFastWay: string[]
  /** Which closed-by-default panels were left open (the Backtest page's figure tables), by name. */
  openPanels: Record<string, boolean>
  /** Candles shown on a market's chart. */
  candles: number
}

export const DEFAULT_SETTINGS: Settings = { refreshSeconds: 5, notifications: false, autoLockMinutes: 15, personLock: null, noFastWay: [], openPanels: {}, candles: 200 }

export const useSettings = create<Settings & { load: () => Promise<void>; change: (patch: Partial<Settings>) => Promise<void> }>((set, get) => ({
  ...DEFAULT_SETTINGS,
  async load() {
    set({ ...DEFAULT_SETTINGS, ...((await db.get<Partial<Settings>>('settings')) ?? {}) })
  },
  async change(patch) {
    set(patch)
    const { refreshSeconds, notifications, autoLockMinutes, personLock, noFastWay, openPanels, candles } = get()
    await db.set('settings', { refreshSeconds, notifications, autoLockMinutes, personLock, noFastWay, openPanels, candles })
  },
}))
