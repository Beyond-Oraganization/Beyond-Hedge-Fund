import { expect, test, type Page } from '@playwright/test'
import { sectionsFor, type Role } from '../src/app/nav.ts'
import { BOT, connect, KEY, layoutFaults, notNow, resetBot, shown, signInAs } from './helpers.ts'

/**
 * Nothing on any page reaches past the edge of the screen, from a small phone to a wide window, for each role. The page cuts off
 * what does, so without this a wide table pushes a whole page out unnoticed ("View as client" did, only while a position was open).
 */
const WIDTHS = [1440, 1280, 1024, 768, 375, 320]
const STATEMENT = '2026-10'
/** Pages no menu lists: they open from another page. */
const OPENED_FROM_OTHERS = ['/markets/XAUUSD/1h', '/backtest/combined', '/backtest/sweep', '/clients/1', '/clients/1/view', `/clients/1/statements/${STATEMENT}`]
/** The pages with an account's positions: the widest table of the app, and the one that has to be there to prove anything. */
const WITH_POSITIONS = ['/', '/clients/1/view', '/my-account']

/** Links carol a Bybit account beside her cTrader one, as the owner's scripts do with the API key. */
async function secondAccount() {
  const args = ['fund', 'add-account', '--broker', 'Bybit', '--credential', 'API_KEY=k', '--credential', 'API_SECRET=s', '--client', '1', '--json']
  const answer = await fetch(BOT, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ args }) })
  expect(((await answer.json()) as { ok: boolean }).ok).toBe(true)
}

const PEOPLE: { login: string; role: Role; others: string[]; title: string; before?: () => Promise<void>; positions?: string[] }[] = [
  { login: 'olga', role: 'owner', others: [...OPENED_FROM_OTHERS, '/connect', '/signin'], title: 'owner' },
  { login: 'sam', role: 'staff', others: OPENED_FROM_OTHERS, title: 'staff' },
  { login: 'carol', role: 'client', others: [`/me/statements/${STATEMENT}`], title: 'client' },
  // Every account's strategies, its name and a choice of account on most of a client's pages.
  { login: 'carol', role: 'client', others: ['/my-strategies?account=c1-bybit-1', '/my-account?account=demo'], title: 'client with two accounts', before: secondAccount, positions: ['/my-account?account=demo'] },
]

/** Opens a page and waits until it shows what it read, not the bars that stand in for it. */
async function open(page: Page, path: string, positions = WITH_POSITIONS) {
  await page.goto(`#${path}`)
  // The screen being left can stay in the page, hidden, while the next one loads: wait for a visible heading.
  await page.locator('main h1').filter({ visible: true }).first().waitFor()
  await expect(page.locator('main .skeleton').filter({ visible: true })).toHaveCount(0)
  if (positions.includes(path)) await expect(shown(page.getByText('XAUUSD', { exact: true }))).toBeVisible()
}

/** The header with every button it can have: Install shows where the app can be installed, as iPhones and Android always offer. */
async function offerInstall(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt')))
  await expect(page.getByRole('button', { name: 'Install', exact: true })).toBeVisible()
}

async function fitsAtEveryWidth(page: Page, path: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    // Charts follow the new width a moment later.
    await expect.soft.poll(() => layoutFaults(page), { message: `${path} at ${width} px`, timeout: 3_000 }).toEqual([])
  }
}

test.beforeEach(async ({ isMobile }) => {
  test.skip(isMobile, 'These set their own widths: once is enough.')
  await resetBot()
})

for (const { login, role, others, title, before, positions } of PEOPLE) {
  test(`${title}: every page fits the screen, from a small phone to a wide window`, async ({ page }) => {
    test.setTimeout(240_000)
    await before?.()
    await page.goto('#/signin')
    await signInAs(page, login)
    if (role === 'owner') await notNow(page)
    await expect(page).toHaveURL(role === 'client' ? /#\/home$/ : /#\/overview$/)
    await offerInstall(page)

    const pages = [...sectionsFor(role, { person: true }).flatMap((section) => section.items.map((item) => item.to)), ...others]
    for (const path of pages) {
      await open(page, path, positions)
      await fitsAtEveryWidth(page, path)
    }
  })
}

test('connected with the API key: the header fits with every button it can have', async ({ page }) => {
  await connect(page)
  await expect(page.getByRole('link', { name: 'Add a trading account' }).first()).toBeVisible()
  await offerInstall(page)
  await open(page, '/connections')
  await fitsAtEveryWidth(page, '/connections')
})

test('a command without a space in it stays inside the screen where the app lists what it asked', async ({ page }) => {
  await connect(page)
  await expect(page.getByRole('link', { name: 'Add a trading account' }).first()).toBeVisible()
  await page.goto('#/console')
  await page.getByRole('combobox', { name: 'Command' }).fill('keys options --app=https://beyond-oraganization.github.io/a-long-address-without-a-single-space')
  await page.getByRole('combobox', { name: 'Command' }).press('Enter')
  await expect(page.getByText(/keys are for people/).first()).toBeVisible()
  await open(page, '/system')
  await expect(shown(page.getByText(/a-long-address-without-a-single-space/))).toBeVisible()
  await fitsAtEveryWidth(page, '/system')
})
