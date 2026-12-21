import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { cspViolations, layoutFaults, mockBot, notNow, resetBot, shown, signInAs, watchCsp } from './helpers.ts'

/**
 * Coming back with a PIN, on a browser without a fingerprint reader. The key behind it is the browser's own, and the mock bot
 * checks what it signed (mock-bot/keys.mjs), as the bot does.
 */
test.beforeEach(async ({ page }) => {
  await resetBot()
  await watchCsp(page)
})

test.afterEach(async ({ page }) => {
  expect(await cspViolations(page)).toEqual([])
})

const pad = (page: Page) => page.getByRole('group', { name: 'Your PIN' })
const overview = (page: Page) => page.getByRole('heading', { level: 1, name: 'Overview' })
async function tap(page: Page, pin: string) {
  for (const digit of pin) await page.getByRole('button', { name: digit, exact: true }).click()
}

/** Olga signs in with her password and code, and chooses a PIN when the app offers it. */
async function setUp(page: Page, pin = '294817') {
  await page.goto('#/signin')
  await signInAs(page, 'olga')
  await expect(page.getByText('open the app with a PIN or a pattern instead of your password and code')).toBeVisible()
  await page.getByRole('button', { name: 'Use a PIN' }).click()
  await tap(page, pin)
  await expect(page.getByText('Type it once more')).toBeVisible()
  await tap(page, pin)
  await expect(overview(page)).toBeVisible()
}

test('chooses a PIN after signing in, and comes back with it after the sign-in ended and the app was closed', async ({ page }) => {
  await setUp(page, '012943')
  await mockBot('end-sign-ins')
  await page.reload()
  await expect(pad(page)).toBeVisible()
  await expect(overview(page)).toBeHidden()
  await tap(page, '012943')

  await expect(overview(page)).toBeVisible()
  // Typed on a keyboard, without a click anywhere first.
  await page.getByRole('button', { name: 'Lock the app' }).click()
  await expect(pad(page)).toBeVisible()
  await page.keyboard.type('012943')
  await expect(overview(page)).toBeVisible()
  await page.goto('#/me')
  await expect(shown(page.getByRole('region', { name: 'Ways to sign in' }).getByText('PIN', { exact: true }))).toBeVisible()
})

test('five wrong PINs leave the password, and the app offers a PIN again after it', async ({ page }) => {
  await setUp(page)
  await page.getByRole('button', { name: 'Lock the app' }).click()
  for (const said of ['4 tries left', '3 tries left', '2 tries left', '1 try left', 'so it is removed']) {
    await expect(pad(page).getByRole('button', { name: '9', exact: true })).toBeEnabled()
    await page.keyboard.type('999999')
    await expect(page.getByText(said)).toBeVisible()
  }
  await expect(pad(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Use your password' }).click()
  await expect(page.getByLabel('Login')).toHaveValue('olga')
  await signInAs(page, 'olga', '314159')
  await expect(page.getByRole('button', { name: 'Use a PIN' })).toBeVisible()
  await notNow(page)
  await expect(overview(page)).toBeVisible()
})

test('offline, the pad gives way to a word about it, and comes back with the connection', async ({ page, context }) => {
  await setUp(page)
  await page.getByRole('button', { name: 'Lock the app' }).click()
  await expect(pad(page)).toBeVisible()
  await context.setOffline(true)
  await expect(page.getByText('You are offline')).toBeVisible()
  await expect(pad(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Use your password' })).toBeVisible()
  await context.setOffline(false)
  await tap(page, '294817')
  await expect(overview(page)).toBeVisible()
})

test('signing out everywhere takes the PIN away', async ({ page }) => {
  await setUp(page)
  await page.goto('#/me')
  await page.getByRole('button', { name: 'Sign out everywhere' }).click()
  await expect(page).toHaveURL(/#\/signin\?login=olga/)
  const keys = await page.evaluate(
    () =>
      new Promise<string[]>((done) => {
        const opening = indexedDB.open('beyond-bot')
        opening.onsuccess = () => {
          const reading = opening.result.transaction('kv').objectStore('kv').getAllKeys()
          reading.onsuccess = () => done(reading.result.map(String).filter((key) => key.startsWith('pin-key:')))
        }
      }),
  )
  expect(keys).toEqual([])
})

test('a pattern drawn in one fast stroke is the one tapped dot by dot', async ({ page }) => {
  await page.goto('#/signin')
  await signInAs(page, 'olga')
  await page.getByRole('button', { name: 'Use a pattern' }).click()
  const dot = (n: number) => page.getByRole('button', { name: new RegExp(`^Dot ${n},`) })
  const middle = async (n: number) => {
    const { x, y, width, height } = (await dot(n).boundingBox())!
    return [x + width / 2, y + height / 2] as const
  }
  /** One stroke through these corners, reported to the page at the corners only, as a fast finger is. */
  const draw = async (...corners: number[]) => {
    await dot(5).scrollIntoViewIfNeeded()
    const [first, ...others] = await Promise.all(corners.map(middle))
    await page.mouse.move(...first!)
    await page.mouse.down()
    for (const corner of others) await page.mouse.move(...corner)
    await page.mouse.up()
  }
  const scrolled = await page.evaluate(() => scrollY)
  await draw(1, 3)
  await expect(page.getByText('Join at least 5 dots.')).toBeVisible()
  await draw(1, 3, 9)
  await expect(page.getByText('Draw it once more')).toBeVisible()
  await draw(1, 3, 9)
  await expect(overview(page)).toBeVisible()
  expect(scrolled).toBe(await page.evaluate(() => scrollY))

  await page.getByRole('button', { name: 'Lock the app' }).click()
  for (const n of [1, 2, 3, 6, 9]) await dot(n).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(overview(page)).toBeVisible()
  await page.getByRole('button', { name: 'Lock the app' }).click()
  await draw(1, 3, 9)
  await expect(overview(page)).toBeVisible()
})

for (const theme of ['classic', 'light'] as const) {
  test(`the PIN’s screens fit every width and pass axe (${theme} theme)`, async ({ page, isMobile }) => {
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
    await page.goto('#/signin')
    await signInAs(page, 'olga')
    await expect(page.getByRole('button', { name: 'Use a PIN' })).toBeEnabled()
    await check('the offer')
    await page.getByRole('button', { name: 'Use a PIN' }).click()
    await tap(page, '111111')
    await expect(page.getByText(/one of the first PINs anybody would try/)).toBeVisible()
    await check('choosing a PIN')
    await page.getByRole('button', { name: 'Another way' }).click()
    await page.getByRole('button', { name: 'Use a pattern' }).click()
    await page.getByRole('button', { name: /^Dot 1,/ }).click()
    await page.getByRole('button', { name: /^Dot 9,/ }).click()
    await check('choosing a pattern')
    await page.getByRole('button', { name: 'Another way' }).click()
    await page.getByRole('button', { name: 'Use a PIN' }).click()
    await tap(page, '294817')
    await tap(page, '294817')
    await expect(overview(page)).toBeVisible()
    await page.getByRole('button', { name: 'Lock the app' }).click()
    await tap(page, '294')
    await check('Welcome back')
  })
}
