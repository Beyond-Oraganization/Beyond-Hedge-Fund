import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { BOT, cspViolations, fingerprintReader, layoutFaults, mockBot, resetBot, savedSettings, shown, signInAs, watchCsp } from './helpers.ts'

/**
 * Coming back with a fingerprint, in a real browser with a simulated reader, against the mock bot's people (mock-bot/keys.mjs).
 * The bot's own tests check the signatures.
 */
test.beforeEach(async ({ page }) => {
  await resetBot()
  await watchCsp(page)
})

test.afterEach(async ({ page }) => {
  expect(await cspViolations(page)).toEqual([])
})

const fastButton = (page: Page) => page.getByRole('button', { name: /^Use (?!your |a )/ })
const welcome = (page: Page) => page.getByRole('heading', { name: 'Welcome back, Olga' })
const overview = (page: Page) => page.getByRole('heading', { level: 1, name: 'Overview' })

/** Olga signs in with her password and code, and sets this device up when the app offers it. */
async function setUp(page: Page) {
  const reader = await fingerprintReader(page)
  await page.goto('#/signin')
  await signInAs(page, 'olga')
  await expect(page.getByRole('heading', { name: 'Sign in faster next time' })).toBeVisible()
  await fastButton(page).click()
  await expect(overview(page)).toBeVisible()
  return reader
}

test('sets up a fingerprint after signing in, and comes back with one press when the sign-in has ended', async ({ page }) => {
  const reader = await setUp(page)
  expect(await reader.passkeys()).toHaveLength(1)

  await mockBot('end-sign-ins')
  await page.reload()
  await expect(welcome(page)).toBeVisible()
  await expect(overview(page)).toBeHidden()
  await fastButton(page).click()

  await expect(overview(page)).toBeVisible()
  await expect(page.getByText('Your sign-in has ended.')).toHaveCount(0)
  await expect(page.getByText('The bot cannot be reached')).toHaveCount(0)
  // The owner sees who has one.
  await page.goto('#/people')
  await expect(shown(page.getByText('Signed in on 1 device, 1 fast way in'))).toBeVisible()
})

test('Lock the app locks at once, and what was typed is still there afterwards', async ({ page }) => {
  await setUp(page)
  await page.goto('#/people')
  await page.getByLabel('Login', { exact: true }).fill('new.client')
  await page.getByRole('button', { name: 'Lock the app' }).click()

  await expect(welcome(page)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Login', { exact: true })).toBeHidden()
  // With the keyboard alone: the first stop in the locked screen is its one button.
  await page.keyboard.press('Tab')
  await expect(fastButton(page)).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(page.getByLabel('Login', { exact: true })).toHaveValue('new.client')
})

test('a sweep goes on while the app is locked', async ({ page }) => {
  await setUp(page)
  await page.goto('#/backtest/sweep')
  await page.getByRole('checkbox', { name: /^Vary length/ }).check()
  await page.getByRole('radio', { name: 'A list', checked: false }).check()
  await page.getByLabel('length: values').fill(Array.from({ length: 60 }, (_, i) => 10 + i).join(', '))
  await page.getByLabel('At least this many trades').fill('0')
  await page.getByRole('checkbox', { name: /profits must outweigh its losses/ }).uncheck()
  await page.getByRole('button', { name: 'Run the sweep' }).click()
  // Its candles are read from the bot first; the trials after that are this device's own work.
  await expect(page.getByText(/^\d+ of 60 trials on/).first()).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Lock the app' }).click()
  await expect(welcome(page)).toBeVisible()
  // Behind the locked screen, so hidden: the verdict arrives all the same.
  await expect(page.getByRole('heading', { name: 'sample on XAUUSD 1h: 60 trials', includeHidden: true })).toBeAttached({ timeout: 30_000 })

  await expect(welcome(page)).toBeVisible()
  await fastButton(page).click()
  await expect(page.getByRole('heading', { name: 'sample on XAUUSD 1h: 60 trials' })).toBeVisible()
})

test('a finger that is not accepted leaves another try and the password', async ({ page }) => {
  const reader = await setUp(page)
  await page.getByRole('button', { name: 'Lock the app' }).click()
  await reader.accepts(false)
  await fastButton(page).click()
  await expect(page.getByText('That didn’t work. Try again, or use your password.')).toBeVisible()

  await page.getByRole('button', { name: 'Use your password' }).click()
  await expect(page.getByLabel('Login')).toHaveValue('olga')
  await signInAs(page, 'olga', '314159')
  await expect(overview(page)).toBeVisible()
  // The fast way is still there: nothing is offered again, and the next time it works.
  await reader.accepts(true)
  await page.getByRole('button', { name: 'Lock the app' }).click()
  await fastButton(page).click()
  await expect(overview(page)).toBeVisible()
})

test('left for longer than its time, the app opens locked, also after it was closed', async ({ page }) => {
  await setUp(page)
  await page.goto('#/me')
  // Written to the device a few milliseconds after the press, which a test can outrun: wait for it, then start the app again.
  await page.getByRole('radio', { name: '15 min' }).check()
  await expect.poll(() => savedSettings(page)).toMatchObject({ personLock: 15 })
  await page.reload()
  await expect(page.getByRole('radio', { name: '15 min' })).toBeChecked()

  // The page writes the moment itself as it closes; an older one takes its place before the app starts again.
  await page.addInitScript(() => {
    const minutes = sessionStorage.getItem('test-left-for')
    if (minutes) localStorage.setItem('beyond-bot:left-at', String(Date.now() - Number(minutes) * 60_000))
    sessionStorage.removeItem('test-left-for')
  })
  const reopenAfter = async (minutes: number) => {
    await page.evaluate((ago) => sessionStorage.setItem('test-left-for', String(ago)), minutes)
    await page.reload()
  }
  await reopenAfter(10)
  await expect(page.getByRole('heading', { level: 1, name: 'Your sign-in' })).toBeVisible()
  await reopenAfter(20)
  await expect(welcome(page)).toBeVisible()
  await fastButton(page).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your sign-in' })).toBeVisible()
})

test('removing this device signs it out; signing out everywhere keeps the passkey', async ({ page }) => {
  const reader = await setUp(page)
  await page.goto('#/me')
  const ways = page.getByRole('region', { name: 'Ways to sign in' })
  await expect(shown(ways.getByText('This device'))).toBeVisible()
  await shown(ways.getByRole('button', { name: /^Remove / })).click()
  await expect(shown(ways.getByText('You are signed out here, and need your password to come back.'))).toBeVisible()
  await shown(ways.getByRole('button', { name: 'Remove it' })).click()
  await expect(page).toHaveURL(/#\/signin\?login=olga/)

  // The passkey the device still holds is not the bot's any more: set up again, then sign out everywhere.
  await signInAs(page, 'olga', '271828')
  await fastButton(page).click()
  await expect(overview(page)).toBeVisible()
  await page.goto('#/me')
  await page.getByRole('button', { name: 'Sign out everywhere' }).click()
  await expect(page).toHaveURL(/#\/signin\?login=olga/)
  // One, not two: a device keeps one passkey for a person, and the second took the first one's place.
  expect(await reader.passkeys()).toHaveLength(1)
})

test('the login field offers the passkey this device has, without a login or a password', async ({ page }) => {
  await setUp(page)
  await page.goto('#/me')
  // The sign-in page asks the fund's own server, which the build names: here the mock bot answers for it.
  const asked: string[] = []
  await page.route('https://*.sslip.io/', async (route) => {
    const request = route.request()
    asked.push(request.postData() ?? '')
    const answer = await fetch(BOT, { method: 'POST', headers: { ...(await request.allHeaders()), 'content-type': 'application/json' }, body: request.postData() })
    await route.fulfill({ status: answer.status, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: await answer.text() })
  })
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()

  // The simulated reader takes the field's offer by itself; a person taps it.
  await expect(overview(page)).toBeVisible()
  expect(asked[0]).toContain('"--start"')
  await page.getByRole('button', { name: 'Lock the app' }).click()
  await expect(welcome(page)).toBeVisible()
})

for (const theme of ['classic', 'light'] as const) {
  test(`the new screens fit every width and pass axe (${theme} theme)`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'It sets its own widths: once is enough.')
    test.setTimeout(120_000)
    if (theme === 'light') await page.addInitScript(() => localStorage.setItem('beyondia-theme', 'light'))
    const check = async (name: string) => {
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
      expect(results.violations.map((v) => `${name}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([])
      for (const width of [1440, 1024, 768, 375, 320]) {
        await page.setViewportSize({ width, height: 900 })
        await expect.soft.poll(() => layoutFaults(page), { message: `${name} at ${width} px`, timeout: 3_000 }).toEqual([])
      }
    }
    await fingerprintReader(page)
    await page.goto('#/signin')
    await signInAs(page, 'olga')
    await expect(fastButton(page)).toBeEnabled()
    await check('the offer')
    await fastButton(page).click()
    await expect(overview(page)).toBeVisible()
    await page.goto('#/me')
    await expect(shown(page.getByText('This device', { exact: true }))).toBeVisible()
    await check('Ways to sign in')
    await page.getByRole('button', { name: 'Lock the app' }).click()
    await expect(fastButton(page)).toBeEnabled()
    await check('Welcome back')
  })
}
