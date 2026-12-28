import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { cspViolations, layoutFaults, resetBot, signInAs, watchCsp } from './helpers.ts'

/** The choice of language: who is offered it, that a change keeps the sign-in, and that it follows the person. */
type Other = 'uk' | 'pl' | 'de'
const json = (path: string) => JSON.parse(readFileSync(new URL(`../src/language/${path}`, import.meta.url), 'utf8')) as Record<string, string>
const WORDS = Object.fromEntries((['uk', 'pl', 'de'] as const).map((code) => [code, { ...json(`${code}.first.json`), ...json(`words/app.${code}.json`) }])) as Record<Other, Record<string, string>>
/** A sentence of the app as the screen says it, found by its English. */
const said = (language: Other | 'en', english: string) => (language === 'en' ? english : (WORDS[language][english] ?? english))

const choice = (page: Page) => page.locator('select').filter({ has: page.locator('option[lang="uk"]') })
const title = (page: Page, name: string) => page.locator('main h1').filter({ visible: true, hasText: name })
/** A link of the menu: the sidebar's on a wide window, the bottom bar's on a phone. */
const menu = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true }).filter({ visible: true }).first()

test.beforeEach(async ({ page }) => {
  await resetBot({ addDelayMs: '200' })
  await watchCsp(page)
})

test.afterEach(async ({ page }) => {
  expect(await cspViolations(page)).toEqual([])
})

async function signInSam(page: Page, code?: string) {
  await page.goto('#/signin')
  await signInAs(page, 'sam', code)
  await expect(page).toHaveURL(/#\/overview$/)
}

test('before a sign-in there is no choice yet, and the address can ask for a language', async ({ page }) => {
  await page.goto('#/signin')
  await expect(title(page, 'Sign in')).toBeVisible()
  await expect(choice(page)).toHaveCount(0)

  await page.goto('?language=uk#/signin')
  await expect(title(page, said('uk', 'Sign in'))).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'uk')
  await expect(page.getByLabel(said('uk', 'Password'), { exact: true })).toBeVisible()
})

test('staff change the language and stay signed in; signing out and in keeps it', async ({ page }) => {
  // Not remembered: the sign-in lives in this page only, so a change that loaded the page again would end it.
  await page.goto('#/signin')
  await page.getByLabel('Remember me on this device').uncheck()
  await signInAs(page, 'sam')
  await expect(page).toHaveURL(/#\/overview$/)
  for (const language of ['uk', 'de', 'pl'] as const) {
    await page.goto('#/settings')
    await choice(page).selectOption(language)
    await expect(title(page, said(language, 'Settings.'))).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    await page.goto('#/overview')
    await expect(menu(page, said(language, 'Overview'))).toBeVisible()
  }

  await page.goto('#/me')
  await page.getByRole('button', { name: said('pl', 'Sign out'), exact: true }).click()
  await expect(title(page, said('pl', 'Sign in'))).toBeVisible()
  await page.reload()
  await expect(title(page, said('pl', 'Sign in'))).toBeVisible()
})

test('the language belongs to the person: a new device speaks it after the sign-in', async ({ page, browser, baseURL }) => {
  await signInSam(page)
  await page.goto('#/settings')
  await choice(page).selectOption('de')
  await expect(title(page, said('de', 'Settings.'))).toBeVisible()

  const context = await browser.newContext({ baseURL })
  const other = await context.newPage()
  await other.goto('#/signin')
  await expect(title(other, 'Sign in')).toBeVisible()
  await signInAs(other, 'sam', '654321')
  await expect(menu(other, said('de', 'Overview'))).toBeVisible()
  await context.close()
})

test('a client is offered no other language yet', async ({ page }) => {
  await page.goto('#/signin')
  await signInAs(page, 'carol')
  await expect(page).toHaveURL(/#\/home$/)
  for (const path of ['settings', 'me']) {
    await page.goto(`#/${path}`)
    await expect(page.locator('main h1').filter({ visible: true }).first()).toBeVisible()
    await expect(choice(page)).toHaveCount(0)
  }
})

test('the frame and the finished pages fit a small phone in every language', async ({ page, isMobile }) => {
  test.skip(isMobile, 'This sets its own width: once is enough.')
  test.setTimeout(180_000)
  await signInSam(page)
  for (const language of ['de', 'uk', 'pl'] as const) {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('#/settings')
    await choice(page).selectOption(language)
    await expect(title(page, said(language, 'Settings.'))).toBeVisible()
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 })
      for (const path of ['settings', 'install', 'no-such-page', 'overview']) {
        await page.goto(`#/${path}`)
        await expect(page.locator('main h1').filter({ visible: true }).first()).toBeVisible()
        await expect.soft.poll(() => layoutFaults(page), { message: `${language} /${path} at ${width} px`, timeout: 3_000 }).toEqual([])
      }
    }
    // The bottom bar, as narrow as phones come: each of its words stays inside its own button.
    const spilling = await page.locator('.bnav a').evaluateAll((tabs) => tabs.filter((tab) => [...tab.querySelectorAll('*')].some((part) => part.getBoundingClientRect().width > tab.getBoundingClientRect().width + 1)).map((tab) => tab.textContent))
    expect(spilling, `the bottom bar in ${language}`).toEqual([])
  }
})
