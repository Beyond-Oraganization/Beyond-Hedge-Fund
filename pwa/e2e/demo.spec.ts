import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { BOT, cspViolations, fundIsTheMock, KEY, layoutFaults, resetBot, startDemo, watchCsp } from './helpers.ts'

/** The demo (src/demo), as somebody who is not a client meets it: it needs no server, and says what it is on every page. */
const PAGES = ['/home', '/my-strategies', '/activity', '/me', '/my-account', '/settings']

const asOwner = async (...args: string[]) => {
  const answer = await fetch(BOT, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ args: [...args, '--json'] }) })
  return ((await answer.json()) as { json: unknown }).json
}
const band = (page: Page) => page.getByRole('region', { name: 'Demo', exact: true })

test.beforeEach(() => resetBot())

test('somebody new starts a strategy, skips a week, reads a statement and asks to become a client', async ({ page }) => {
  await watchCsp(page)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const told = await fundIsTheMock(page)
  await startDemo(page)
  await expect(band(page)).toContainText('Made-up money and prices.')
  await expect(page.getByRole('figure').first()).toContainText('Marked: a deposit of 2,000.00 EUR')
  await expect.poll(() => told.map((args) => args[1])).toEqual(expect.arrayContaining(['join']))

  await page.getByRole('link', { name: 'Start a strategy' }).click()
  await page.getByRole('button', { name: 'Choose Bitcoin swings, bold' }).click()
  await page.getByRole('group', { name: 'Trade on' }).getByRole('radio', { name: 'Bybit · Demo' }).check()
  await page.getByLabel(/^Budget/).fill('1000')
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.getByText('It would start')).toBeVisible()
  await page.getByRole('button', { name: 'Start on Bybit · Demo' }).click()
  await expect(page.getByText(/^Bitcoin swings, bold is trading for you on Bybit · Demo with 1,000\.00 USDT\./)).toBeVisible()

  await band(page).getByRole('button', { name: 'Skip a week' }).click()
  await expect(band(page).getByRole('status')).toContainText(/It is \w+ \d+ \w+ now\./)
  const trading = page.getByRole('region', { name: 'Trading for you' })
  await expect(trading.getByText('Bitcoin swings, bold')).toBeVisible()
  await trading.getByRole('button', { name: /^Stop Bitcoin swings, bold/ }).click()
  await trading.getByRole('button', { name: 'Stop it' }).click()
  await expect(trading.getByText('Bitcoin swings, bold')).toHaveCount(0)

  await page.goto('#/me')
  await page.getByRole('main').getByRole('link', { name: /\d{4}$/ }).first().click()
  await expect(page.locator('.k-statement')).toContainText('Anna Visitor')
  // On paper too, nobody takes it for a real one.
  await page.emulateMedia({ media: 'print' })
  await expect(band(page)).toContainText('Demo. Made-up money and prices.')
  await expect(band(page).getByRole('button', { name: 'Leave' })).toBeHidden()
  await page.emulateMedia({ media: 'screen' })

  await page.goto('#/home')
  await expect(page.getByRole('heading', { name: 'You have seen the main things' })).toBeVisible()
  await page.getByRole('button', { name: 'Ask to become a client' }).click()
  await expect(page.getByText('You asked to become a client')).toBeVisible()
  await expect.poll(async () => ((await asOwner('visitors', 'list')) as { name: string; askedAt: string | null }[]).map((visitor) => [visitor.name, Boolean(visitor.askedAt)])).toEqual([['Anna Visitor', true]])
  expect(((await asOwner('fund', 'overview')) as { alerts: { kind: string; text: string }[] }).alerts).toContainEqual(expect.objectContaining({ kind: 'visitorAsked', text: 'Anna Visitor tried the demo and asks to become a client.' }))

  // Nothing of what they did in the demo left the device: the fund heard of the visit only.
  const since = told.findIndex((args) => args[0] === 'visitors')
  expect([...new Set(told.slice(since).map((args) => args[0]))]).toEqual(['visitors'])
  expect(errors).toEqual([])
  expect(await cspViolations(page)).toEqual([])
})

test('the demo needs no server, is there after a reload, and leaves nothing behind', async ({ page }) => {
  // Nothing answers: not the fund's server, nor any other.
  const asked: string[] = []
  page.on('request', (request) => void (request.url().startsWith('http://localhost') || request.url().startsWith('blob:') || request.url().startsWith('data:') || asked.push(request.url())))
  await startDemo(page)
  const value = page.getByText(/^[\d,]+\.\d\d EUR$/).first()
  const before = await value.textContent()
  await page.reload()
  await expect(value).toHaveText(before!)
  await expect(page).toHaveURL(/#\/home$/)

  await band(page).getByRole('button', { name: 'Leave' }).click()
  await expect(band(page)).toContainText('What you started here is forgotten.')
  await page.setViewportSize({ width: 320, height: 640 })
  await expect.poll(() => layoutFaults(page)).toEqual([])
  await band(page).getByRole('button', { name: 'Leave it' }).click()
  await expect(page).toHaveURL(/#\/signin$/)
  await expect(band(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('link', { name: 'Try the demo' })).toBeVisible()
  // The fund's own server was tried, and nobody else's.
  expect([...new Set(asked.map((url) => new URL(url).hostname))].filter((host) => host !== '89-168-29-172.sslip.io')).toEqual([])
})

test('every page of the demo fits the screen, passes axe and says it is one', async ({ page, isMobile }) => {
  test.setTimeout(150_000)
  await fundIsTheMock(page)
  await startDemo(page)
  // With the header's Install, which phones always offer.
  await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')))
  await expect(page.getByRole('button', { name: 'Install', exact: true })).toBeVisible()
  for (const path of PAGES) {
    await page.goto(`#${path}`)
    await page.locator('main h1').filter({ visible: true }).first().waitFor()
    await expect(page.locator('main .skeleton').filter({ visible: true })).toHaveCount(0)
    await expect(band(page)).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(page.getByRole('banner').getByText('Demo', { exact: true })).toBeInViewport()
    await page.evaluate(() => window.scrollTo(0, 0))
    for (const theme of ['classic', 'light']) {
      await page.evaluate((name) => document.documentElement.toggleAttribute('data-theme', name === 'light') && document.documentElement.setAttribute('data-theme', name), theme)
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
      expect.soft(results.violations.map((violation) => `${path} ${theme}: ${violation.id} ${violation.nodes[0]?.html}`)).toEqual([])
    }
    if (isMobile) continue
    for (const width of [1440, 1024, 768, 375, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.soft.poll(() => layoutFaults(page), { message: `${path} at ${width} px`, timeout: 3_000 }).toEqual([])
    }
  }
})
