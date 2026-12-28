import { t } from '../language/index.ts'

/** This device in the words its owner uses: what opens it, and what it is called in a list of devices. */
export type Device = { agent: string; touchPoints: number; width: number; height: number }

const here = (): Device => ({ agent: navigator.userAgent, touchPoints: navigator.maxTouchPoints ?? 0, width: screen.width, height: screen.height })

// An iPad says it is a Mac; no Mac has a touch screen.
const isPad = ({ agent, touchPoints }: Device) => /iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)

/** What opens a passkey here: "Face ID", "Touch ID", "fingerprint or face", "Windows Hello". */
export function opener(device: Device = here()): string {
  const { agent, width, height } = device
  if (isPad(device)) return t`Face ID or Touch ID`
  // An iPhone with a home button has a 16:9 screen and a fingerprint reader; one without is taller, and has Face ID.
  if (/iPhone/.test(agent)) return Math.max(width, height) / Math.max(1, Math.min(width, height)) > 2 ? 'Face ID' : 'Touch ID'
  if (/Android/.test(agent)) return t`fingerprint or face`
  if (/Macintosh/.test(agent)) return 'Touch ID'
  if (/Windows/.test(agent)) return 'Windows Hello'
  return t`this device’s lock`
}

/** What to call this device's key: "iPhone", "Windows PC". */
export function deviceKind(device: Device = here()): string {
  if (isPad(device)) return 'iPad'
  if (/iPhone/.test(device.agent)) return 'iPhone'
  if (/Android/.test(device.agent)) return /Mobile/.test(device.agent) ? 'Android phone' : 'Android tablet' // stays English: the bot keeps it as the key's name
  if (/Macintosh/.test(device.agent)) return 'Mac'
  if (/Windows/.test(device.agent)) return 'Windows PC' // stays English
  return 'Computer' // stays English
}

/** A key's name as this language says it: the ones `deviceKind` gave are translated, any other is shown as it came. */
export function shownKind(name: string): string {
  const own: Record<string, string> = { 'Android phone': t`Android phone`, 'Android tablet': t`Android tablet`, Computer: t`Computer` } // stays English: the keys
  return Object.hasOwn(own, name) ? own[name]! : name
}

/** What this device is, for the person's list of signed-in devices: "Chrome on macOS". */
export function deviceName(agent: string = navigator.userAgent): string {
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'A browser' // stays English: the bot keeps it
  const system = /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Mac OS X/.test(agent) ? 'macOS' : /Windows/.test(agent) ? 'Windows' : /Linux/.test(agent) ? 'Linux' : 'a device' // stays English
  return `${browser} on ${system}` // stays English
}
