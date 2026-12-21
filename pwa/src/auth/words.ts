/** This device in the words its owner uses: what opens it, and what it is called in a list of devices. */
export type Device = { agent: string; touchPoints: number; width: number; height: number }

const here = (): Device => ({ agent: navigator.userAgent, touchPoints: navigator.maxTouchPoints ?? 0, width: screen.width, height: screen.height })

// An iPad says it is a Mac; no Mac has a touch screen.
const isPad = ({ agent, touchPoints }: Device) => /iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)

/** What opens a passkey here: "Face ID", "Touch ID", "fingerprint or face", "Windows Hello". */
export function opener(device: Device = here()): string {
  const { agent, width, height } = device
  if (isPad(device)) return 'Face ID or Touch ID'
  // An iPhone with a home button has a 16:9 screen and a fingerprint reader; one without is taller, and has Face ID.
  if (/iPhone/.test(agent)) return Math.max(width, height) / Math.max(1, Math.min(width, height)) > 2 ? 'Face ID' : 'Touch ID'
  if (/Android/.test(agent)) return 'fingerprint or face'
  if (/Macintosh/.test(agent)) return 'Touch ID'
  if (/Windows/.test(agent)) return 'Windows Hello'
  return 'this device’s lock'
}

/** What to call this device's key: "iPhone", "Windows PC". */
export function deviceKind(device: Device = here()): string {
  if (isPad(device)) return 'iPad'
  if (/iPhone/.test(device.agent)) return 'iPhone'
  if (/Android/.test(device.agent)) return /Mobile/.test(device.agent) ? 'Android phone' : 'Android tablet'
  if (/Macintosh/.test(device.agent)) return 'Mac'
  if (/Windows/.test(device.agent)) return 'Windows PC'
  return 'Computer'
}

/** What this device is, for the person's list of signed-in devices: "Chrome on macOS". */
export function deviceName(agent: string = navigator.userAgent): string {
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'A browser'
  const system = /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Mac OS X/.test(agent) ? 'macOS' : /Windows/.test(agent) ? 'Windows' : /Linux/.test(agent) ? 'Linux' : 'a device'
  return `${browser} on ${system}`
}
