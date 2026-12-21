import { describe, expect, it } from 'vitest'
import { deviceKind, deviceName, opener, type Device } from './words.ts'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0'
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'

const device = (agent: string, patch: Partial<Device> = {}): Device => ({ agent, touchPoints: 0, width: 1440, height: 900, ...patch })

describe('this device in its owner’s words', () => {
  it.each([
    ['an iPhone without a home button', device(IPHONE, { touchPoints: 5, width: 393, height: 852 }), 'Face ID', 'iPhone'],
    ['the same held sideways', device(IPHONE, { touchPoints: 5, width: 852, height: 393 }), 'Face ID', 'iPhone'],
    ['an iPhone SE', device(IPHONE, { touchPoints: 5, width: 375, height: 667 }), 'Touch ID', 'iPhone'],
    ['an iPad, which says it is a Mac', device(MAC, { touchPoints: 5, width: 820, height: 1180 }), 'Face ID or Touch ID', 'iPad'],
    ['a Mac', device(MAC), 'Touch ID', 'Mac'],
    ['an Android phone', device(ANDROID, { touchPoints: 5 }), 'fingerprint or face', 'Android phone'],
    ['an Android tablet', device(ANDROID.replace(' Mobile', ''), { touchPoints: 5 }), 'fingerprint or face', 'Android tablet'],
    ['a Windows PC with a touch screen', device(WINDOWS, { touchPoints: 10 }), 'Windows Hello', 'Windows PC'],
    ['anything else', device(LINUX), 'this device’s lock', 'Computer'],
  ])('%s', (_, given, opens, kind) => {
    expect([opener(given), deviceKind(given)]).toEqual([opens, kind])
  })

  it('names the browser and the system for the list of signed-in devices', () => {
    expect([IPHONE, ANDROID, MAC, WINDOWS, LINUX].map((agent) => deviceName(agent))).toEqual(['Safari on iOS', 'Chrome on Android', 'Safari on macOS', 'Edge on Windows', 'Firefox on Linux'])
  })
})
