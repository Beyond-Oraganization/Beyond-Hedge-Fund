import { useEffect, useState } from 'react'
import { canKeepKey } from './deviceKey.ts'
import { canKeepPasskey } from './passkey.ts'

/** What this device can open the app with. */
export type Ways = { passkey: boolean; secret: boolean }

export const waysHere = async (): Promise<Ways> => ({ passkey: await canKeepPasskey(), secret: canKeepKey() })

/** The same for a screen; null until the device has answered. */
export function useWaysHere(): Ways | null {
  const [ways, setWays] = useState<Ways | null>(null)
  useEffect(() => void waysHere().then(setWays), [])
  return ways
}
