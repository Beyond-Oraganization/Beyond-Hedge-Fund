import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { cspViolations, fundIsTheMock, layoutFaults, notNow, resetBot, signInAs, startDemo, tryDemo, watchCsp } from './helpers.ts'

/** The owner's Demo visitors page (src/features/visitors): who tried the demo, and making clients of them. */
const LONG = { name: 'Małgorzata Ślęzak-Wójcik', email: 'malgorzata.slezak-wojcik@a-rather-long-company-name.example.com' }

test.beforeEach(async ({ page }) => {
  await resetBot()
  await watchCsp(page)
})
test.afterEach(async ({ page }) => expect(await cspViolations(page)).toEqual([]))

async function ownerSignsIn(page: Page) {
  await page.goto('#/signin')
  await signInAs(page, 'olga')
  await notNow(page)
  await expect(page).toHaveURL(/#\/overview$/)
}

test('somebody tries the demo and asks, the owner makes them a client, and they sign in with what they were sent', async ({ page, browser }) => {
  const visitor = await (await browser.newContext()).newPage()
  await fundIsTheMock(visitor)
  await startDemo(visitor, { name: 'Łukasz Żak', email: 'lukasz@example.com' })
  await visitor.getByRole('button', { name: 'Ask to become a client' }).click()
  await expect(visitor.getByText('You asked to become a client')).toBeVisible()

  await ownerSignsIn(page)
  await expect(page.getByText('Łukasz Żak tried the demo and asks to become a client.')).toBeVisible()
  await page.getByRole('link', { name: 'Open Demo visitors' }).click()
  await page.getByRole('button', { name: 'Make client: Łukasz Żak' }).click()
  await expect(page.getByLabel('Login')).toHaveValue('lukasz.zak')
  await page.getByRole('button', { name: 'Make client', exact: true }).click()

  const handed = page.getByRole('group', { name: 'Łukasz Żak is a client now' })
  await expect(handed.getByRole('status')).toBeInViewport()
  const letter = await handed.locator('.k-letter').textContent()
  const password = (await handed.locator('.k-secret').textContent())!
  expect(letter).not.toContain(password)

  // On their own device: the link from the letter, then the password. The demo gives way to the real thing.
  await visitor.goto(letter!.match(/http\S+#\/signin\?login=\S+/)![0])
  await expect(visitor.getByLabel('Login')).toHaveValue('lukasz.zak')
  await visitor.getByLabel('Password', { exact: true }).fill(password)
  await visitor.getByRole('button', { name: 'Continue' }).click()
  await visitor.getByLabel('New password', { exact: true }).fill('my-own-password')
  await visitor.getByLabel('New password again').fill('my-own-password')
  await visitor.getByRole('button', { name: 'Continue' }).click()
  await visitor.getByLabel('6-digit code', { exact: true }).fill('123456')
  await visitor.getByRole('button', { name: 'Sign in' }).click()
  await expect(visitor).toHaveURL(/#\/home$/)
  await expect(visitor.getByRole('region', { name: 'Demo', exact: true })).toHaveCount(0)

  await page.getByRole('link', { name: 'Open their client page' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Łukasz Żak' })).toBeVisible()
  await expect(page.getByText('lukasz.zak').first()).toBeVisible()
  // Nobody asks any more, and the password is nowhere to be found.
  await page.goto('#/visitors')
  await expect(page.getByText('Became clients (1)')).toBeVisible()
  await expect(page.getByText(password)).toHaveCount(0)
  await page.goto('#/overview')
  // What is left to do for them, instead.
  await expect(page.getByText(/^Łukasz Żak.*account/)).toBeVisible()
  await expect(page.getByText(/asks to become a client/)).toHaveCount(0)
})

test('the page is the owner’s only', async ({ page }) => {
  await tryDemo('Anna Kowalska', 'anna@example.com', { asks: true })
  await page.goto('#/signin')
  await signInAs(page, 'sam')
  await expect(page).toHaveURL(/#\/overview$/)
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible()
  await expect(page.getByText('Anna Kowalska')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Demo visitors' })).toHaveCount(0)
  await page.goto('#/visitors')
  await expect(page.getByText(/Only the owner can run/)).toBeVisible()
  await expect(page.getByText('Anna Kowalska')).toHaveCount(0)
})

test('the list, an open line and what to send fit the screen and pass axe', async ({ page, isMobile }) => {
  test.setTimeout(120_000)
  await tryDemo('Maria Silva', 'maria@example.org')
  await tryDemo(LONG.name, LONG.email, { asks: true })
  await ownerSignsIn(page)
  await page.goto('#/visitors')

  const looks = async (what: string) => {
    for (const theme of ['classic', 'light']) {
      await page.evaluate((name) => document.documentElement.setAttribute('data-theme', name), theme)
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
      expect.soft(results.violations.map((violation) => `${what} ${theme}: ${violation.id} ${violation.nodes[0]?.html}`)).toEqual([])
    }
    if (isMobile) return expect.soft(await layoutFaults(page)).toEqual([])
    for (const width of [1440, 1280, 1024, 768, 375, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.soft.poll(() => layoutFaults(page), { message: `${what} at ${width} px`, timeout: 3_000 }).toEqual([])
    }
  }

  const lines = page.getByRole('list', { name: 'People trying the demo' }).getByRole('listitem')
  await expect(lines).toHaveCount(2)
  await expect(lines.first()).toContainText(LONG.name)
  // Compact: a closed line is no taller than three short lines of text, whatever they typed (a long name may take a fourth).
  if (isMobile) expect((await lines.nth(1).boundingBox())!.height).toBeLessThanOrEqual(90)
  await looks('the list')
  await page.getByRole('button', { name: `Make client: ${LONG.name}` }).click()
  await page.getByRole('button', { name: 'Remove from the list' }).click()
  await looks('an open line')
  await page.getByRole('button', { name: 'Keep' }).click()
  await page.getByRole('button', { name: 'Make client', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Copy the password' })).toBeVisible()
  await looks('what to send')
})
