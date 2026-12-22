import { expect, type Locator, type Page } from '@playwright/test'

export const BOT = 'http://127.0.0.1:4400'
export const KEY = 'mock-bot-key-0123456789abcdef0123456789abcdef'

/**
 * A fresh mock bot: its startup account demo trades XAUUSD 1h with one open position. Like the real bot, a device
 * reaches demo only after signing in to it (demo / demo-password).
 */
export async function resetBot(options: Record<string, string> = {}) {
  const query = new URLSearchParams({ addDelayMs: '2500', ...options })
  await fetch(`${BOT}/__mock/reset?${query}`, { method: 'POST' })
}

/** Records Content-Security-Policy violations, to assert there are none. */
export async function watchCsp(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = []
    ;(window as unknown as { __csp: string[] }).__csp = seen
    document.addEventListener('securitypolicyviolation', (event) => seen.push(`${event.violatedDirective}: ${event.blockedURI}`))
  })
}
export const cspViolations = (page: Page) => page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])

/** Connects the app to the mock bot through the Connect wizard (key kept with the device key, no passphrase). */
export async function connect(page: Page, { key = KEY, url = BOT } = {}) {
  await page.goto('#/connect')
  const skip = page.getByRole('button', { name: 'Continue in the browser' })
  if (await skip.isVisible().catch(() => false)) await skip.click()
  await page.getByLabel('Address').fill(url)
  await page.getByLabel('API key').fill(key)
  await page.getByLabel('Name (optional)').fill('Mock bot')
  await page.getByLabel('Remember me on this device').check()
  await page.getByRole('button', { name: 'Check and connect' }).click()
}

/** Signs this device in to a trading account on the Trading accounts screen. */
export async function signIn(page: Page, login = 'demo', password = 'demo-password') {
  await page.goto('#/account')
  await page.getByLabel('Login', { exact: true }).fill(login)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: `Trading as ${login}.` }).or(page.getByText('Equity', { exact: true })).first()).toBeVisible()
}

/** Connected to the mock bot and signed in to its demo account. */
export async function connected(page: Page) {
  await connect(page)
  await expect(page.getByRole('link', { name: 'Add a trading account' }).first()).toBeVisible()
  await signIn(page)
}

/** The first visible match: tables are drawn twice (a table, and cards on a phone), one of them hidden. */
export const shown = (locator: Locator) => locator.filter({ visible: true }).first()

/** Signs a person of the fund in: their password, then a code (the mock takes any but 000000, each of them once). */
export async function signInAs(page: Page, login: string, code = '123456') {
  await page.getByLabel('Server').fill(BOT)
  await page.getByLabel('Login').fill(login)
  await page.getByLabel('Password', { exact: true }).fill('demo-password')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('6-digit code', { exact: true }).fill(code)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

/** Passes over the offer of a faster way in, which the owner gets after every full sign-in on a device without one. */
export const notNow = (page: Page) => page.getByRole('button', { name: 'Not now' }).click()

/**
 * A fingerprint reader for the page, of the kind built into a phone or a laptop. It accepts the finger at once, until `accepts(false)`.
 */
export async function fingerprintReader(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
  return {
    accepts: (finger: boolean) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: finger }),
    passkeys: async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials,
  }
}

/** The settings as this device has them saved (src/state/settings.ts), so a test starts the app again only once they are. */
export const savedSettings = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown>((done, failed) => {
        const opening = indexedDB.open('beyond-bot')
        opening.onerror = () => failed(opening.error)
        opening.onsuccess = () => {
          const reading = opening.result.transaction('kv').objectStore('kv').get('settings')
          reading.onerror = () => failed(reading.error)
          reading.onsuccess = () => {
            opening.result.close()
            done(reading.result ?? null)
          }
        }
      }),
  )

/** Where the built app tells the fund of its visitors (.env.production); in the tests, the mock bot. */
const FUND_SERVER = 'https://89-168-29-172.sslip.io'

/** Leads what the app says to the fund's own server to the mock bot. Returns the commands it was sent, as they come. */
export async function fundIsTheMock(page: Page) {
  const told: string[][] = []
  await page.route(`${FUND_SERVER}/**`, async (route) => {
    const request = route.request()
    if (request.method() === 'POST') told.push((request.postDataJSON() as { args: string[] }).args)
    await route.fulfill({ response: await route.fetch({ url: `${BOT}/` }) })
  })
  return told
}

/** Opens the demo as somebody new does: from the sign-in screen, with a name and an e-mail. */
export async function startDemo(page: Page, { name = 'Anna Visitor', email = 'anna@example.com' } = {}) {
  await page.goto('#/signin')
  await page.getByRole('link', { name: 'Try the demo' }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Start the demo' }).click()
  await page.getByRole('heading', { name: 'Three things to try' }).waitFor()
}

/** Somebody tries the demo on a device of their own, as far as the fund hears of it. */
export async function tryDemo(name: string, email: string, { asks = false } = {}) {
  const say = async (...args: string[]) => (await (await fetch(BOT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ args: ['visitors', ...args, '--json'] }) })).json()) as { ok: boolean; json: { token: string } }
  const joined = await say('join', `--name=${name}`, `--email=${email}`)
  expect(joined.ok).toBe(true)
  if (asks) await say('ask', `--token=${joined.json.token}`)
}

/** Something the mock bot does on request only, such as ending every sign-in as twelve unused hours would. */
export const mockBot = (what: string) => fetch(`${BOT}/__mock/${what}`, { method: 'POST' })

/**
 * What does not fit on the screen as it is drawn now: whatever reaches past the right edge of the page (which cuts it off, so
 * nobody can scroll to it), and key figures running into the next one. Content in a frame that scrolls or clips by itself fits.
 */
export const layoutFaults = (page: Page) =>
  page.evaluate(() => {
    const name = (el: Element) => `${el.tagName.toLowerCase()}${[...el.classList].map((c) => `.${c}`).join('')} “${(el.textContent ?? '').trim().slice(0, 30)}”`
    const framed = (el: Element, root: Element) => {
      for (let parent = el.parentElement; parent && parent !== root; parent = parent.parentElement) if (getComputedStyle(parent).overflowX !== 'visible') return true
      return false
    }
    const faults: { name: string; by: number }[] = []
    for (const root of document.querySelectorAll('.hdr, .k-demo-band, #main')) {
      const edge = root.getBoundingClientRect().right
      for (const el of root.querySelectorAll('*')) {
        const { right, width, height } = el.getBoundingClientRect()
        // Text for screen readers only is a pixel wide; a screen being left is in the page without a size.
        if (width >= 2 && height >= 2 && right > edge + 1 && !framed(el, root)) faults.push({ name: name(el), by: Math.round(right - edge) })
      }
    }
    const sticksOut = faults.sort((a, b) => b.by - a.by).slice(0, 3).map((fault) => `${fault.name} sticks out ${fault.by} px`)
    const overlaps = [...document.querySelectorAll('#main .figure .value')].filter((value) => value.scrollWidth > value.parentElement!.clientWidth + 1).map((value) => `${name(value)} runs into the next figure`)
    return [...sticksOut, ...overlaps]
  })
