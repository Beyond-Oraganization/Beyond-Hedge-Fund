import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { resetBot } from './helpers.ts'

/**
 * The language of brackets says every translated sentence as ⟦sentence⟧, so whatever a finished screen shows without
 * brackets was never put through the translator. It must never be part of the app, which is tested as it is published:
 * the test swaps the Ukrainian words while the page loads them. A service worker would answer first, so there is none.
 */
test.use({ serviceWorkers: 'block' })

const json = (path: string) => JSON.parse(readFileSync(new URL(`../src/language/${path}`, import.meta.url), 'utf8')) as Record<string, string>
const english = json('en.json')
const marked = (text: string) => text.split(/(\{\d+\}|<\/?\w+>)/).map((part, i) => (i % 2 === 0 && /\p{L}/u.test(part) ? `⟦${part}⟧` : part)).join('')
/** Every key the words have, said as ⟦key⟧. A key they lack stays English without brackets, so the test finds that too. */
const inBrackets = (words: Record<string, string>) =>
  Object.fromEntries(Object.keys(words).map((key) => [key, english[key] ? english[key].replace(/(\w+) \{([^{}]*)\}/g, (_, form: string, said: string) => `${form} {⟦${said}⟧}`) : marked(key)]))

async function speakBrackets(page: Page) {
  const bodies = { first: inBrackets(json('uk.first.json')), rest: inBrackets(json('words/app.uk.json')) }
  await page.route(/\/assets\/uk(\.first)?-[^/]+\.js$/, (route) => route.fulfill({ contentType: 'text/javascript', body: `export default ${JSON.stringify(route.request().url().includes('.first') ? bodies.first : bodies.rest)}` }))
}

/** What may stand without brackets: names, what programs and the bot say, and the words that are the same everywhere. */
const UNTRANSLATED = [
  'Beyond Bot', 'Beyond Hedge Fund', 'Beyond', 'Bot', 'tradingview.com', 'TradingView', 'Archivo Black', 'IBM Plex', 'PIN', 'API', 'UTC', 'English', 'Українська', 'Polski', 'Deutsch',
  'Sam Example', 'Olga Example', 'olga', 'sam', 'Chrome on Windows', 'demo', 'Mock bot', 'Chrome', 'Linux', 'Mac', 'Windows', 'Ctrl',
]
const DATA = /^(https?:\/\/\S+|\d+(\.\d+)+|[A-Z0-9]{6,}|[\w.+-]+@[\w.-]+)$/
const bare = (text: string) => {
  let left = text.replace(/⟦[^⟧]*⟧/g, ' ')
  for (const name of UNTRANSLATED) left = left.replaceAll(new RegExp(`(?<![\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'giu'), ' ')
  return left.split(/\s+/).filter((word) => !DATA.test(word)).join(' ')
}

/** Every text and every spoken label inside `within` that has two letters outside brackets. */
async function left(page: Page, within: string) {
  const texts = await page.locator(within).evaluateAll((roots) => {
    const out: string[] = []
    for (const root of roots) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const element = node.parentElement!
        if (element.closest('script,style,noscript,option,[data-said-by-bot]') || !element.getClientRects().length) continue
        out.push(node.nodeValue ?? '')
      }
      for (const element of [root, ...root.querySelectorAll('[aria-label],[placeholder],[title],[alt]')])
        for (const name of ['aria-label', 'placeholder', 'title', 'alt']) {
          const value = element.getAttribute(name)
          if (value && element.getClientRects().length) out.push(value)
        }
    }
    return out
  })
  return texts.filter((text) => /\p{L}{2,}/u.test(bare(text))).map((text) => text.trim())
}

/** The frame around every page: the header, the menus, and what is announced. */
const FRAME = '.hdr, .bnav, .side, .subnav'
const spoken = (page: Page) => expect(page.locator('main h1').filter({ visible: true }).first()).toContainText('⟦')

async function open(page: Page, path: string) {
  await page.goto(`#/${path}`)
  await expect(page.locator('main h1').filter({ visible: true }).first()).toBeVisible()
  await expect(page.locator('main .skeleton').filter({ visible: true })).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
  await resetBot({ addDelayMs: '100' })
  await speakBrackets(page)
  await page.addInitScript(() => localStorage.setItem('beyond-bot:language', 'uk'))
})

test('signing in says nothing in English', async ({ page }) => {
  await page.goto('#/signin')
  await spoken(page)
  expect(await left(page, 'body')).toEqual([])

  await page.getByLabel('⟦Server⟧').fill('http://127.0.0.1:4400')
  await page.getByLabel('⟦Login⟧').fill('olga')
  await page.getByLabel('⟦Password⟧', { exact: true }).fill('demo-password')
  await page.getByRole('button', { name: '⟦Continue⟧' }).click()
  await expect(page.getByLabel('⟦6-digit code⟧', { exact: true })).toBeVisible()
  expect(await left(page, 'body')).toEqual([])

  await page.getByLabel('⟦6-digit code⟧', { exact: true }).fill('123456')
  await page.getByRole('button', { name: '⟦Sign in⟧', exact: true }).click()
  await expect(page.getByRole('button', { name: '⟦Use a PIN⟧' })).toBeVisible()
  expect(await left(page, 'body')).toEqual([])
})

test('the frame, the settings, the own page and what is not found say nothing in English', async ({ page }) => {
  await page.goto('#/signin')
  await page.getByLabel('⟦Server⟧').fill('http://127.0.0.1:4400')
  await page.getByLabel('⟦Login⟧').fill('sam')
  await page.getByLabel('⟦Password⟧', { exact: true }).fill('demo-password')
  await page.getByRole('button', { name: '⟦Continue⟧' }).click()
  await page.getByLabel('⟦6-digit code⟧', { exact: true }).fill('123456')
  await page.getByRole('button', { name: '⟦Sign in⟧', exact: true }).click()
  await expect(page).toHaveURL(/#\/overview$/)

  await spoken(page).catch(() => {})
  expect(await left(page, FRAME)).toEqual([])
  for (const path of ['settings', 'install', 'no-such-page']) {
    await open(page, path)
    await spoken(page)
    expect({ path, left: await left(page, 'main') }).toEqual({ path, left: [] })
  }
  // The statements on the own page are translated with the statements.
  await open(page, 'me')
  await spoken(page)
  expect(await left(page, 'main .k-card:not(:has(a[href*="statements"]))')).toEqual([])
})

test('the demo starts with nothing in English', async ({ page }) => {
  await page.goto('#/signin')
  await page.getByRole('link', { name: '⟦Try the demo⟧' }).click()
  await spoken(page)
  expect(await left(page, 'main')).toEqual([])
})
