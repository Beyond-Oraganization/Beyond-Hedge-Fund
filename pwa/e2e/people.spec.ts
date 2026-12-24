import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { BOT, cspViolations, KEY, notNow, resetBot, shown, watchCsp } from './helpers.ts'

/**
 * The fund's people (mock-bot/people.mjs): signing in with a password and a 6-digit code, the navigation of their role,
 * and signing out. Any code but 000000 is right in the mock.
 */
test.beforeEach(async ({ page }) => {
  await resetBot()
  await watchCsp(page)
})

test.afterEach(async ({ page }) => {
  expect(await cspViolations(page)).toEqual([])
})

async function signIn(page: Page, login: string, password = 'demo-password') {
  await page.goto('#/')
  await expect(page).toHaveURL(/#\/signin/)
  await page.getByLabel('Server').fill(BOT)
  await page.getByLabel('Login').fill(login)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Continue' }).click()
}

async function enterCode(page: Page, code = '123456') {
  await page.getByLabel('6-digit code', { exact: true }).fill(code)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('staff sign in with a password and a code, see their role’s screens, and sign out', async ({ page, isMobile }) => {
  await signIn(page, 'sam')
  await enterCode(page, '000000')
  await expect(page.getByText('Invalid code.')).toBeVisible()
  await enterCode(page)

  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
  if (isMobile) {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Admin' }).click()
    const admin = page.getByRole('navigation', { name: 'Admin screens' })
    await expect(admin.getByRole('link', { name: 'System' })).toBeVisible()
    await expect(admin.getByRole('link', { name: 'Console' })).toHaveCount(0)
    await admin.getByRole('link', { name: 'Your sign-in' }).click()
  } else {
    const side = page.getByRole('navigation', { name: 'Main navigation' })
    await expect(side.getByRole('link', { name: 'System' })).toBeVisible()
    await expect(side.getByRole('link', { name: 'Console' })).toHaveCount(0)
    await side.getByRole('link', { name: 'Your sign-in' }).click()
  }

  await expect(page.getByRole('heading', { level: 1, name: 'Your sign-in' })).toBeVisible()
  await expect(page.getByText('Staff of the fund')).toBeVisible()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page).toHaveURL(/#\/signin\?login=sam/)
  await expect(page.getByLabel('Login')).toHaveValue('sam')
})

test('a first sign-in chooses a password and adds the code app', async ({ page }) => {
  await signIn(page, 'newbie', 'temporary-1')
  await page.getByLabel('New password', { exact: true }).fill('my-own-password')
  await page.getByLabel('New password again').fill('my-own-password')
  await page.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByRole('heading', { name: 'Add the fund to your code app' })).toBeVisible()
  // A computer's screen shows the code to scan with the phone (the page's CSP is checked after each test).
  await expect(page.getByRole('img', { name: 'QR code for your code app: Beyond Hedge Fund, newbie' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open in your code app' })).toHaveAttribute('href', /^otpauth:\/\/totp\//)
  await enterCode(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
})

test('a client starts at Home, sees their money and what happened, and stays in their own places', async ({ page }) => {
  await signIn(page, 'carol')
  await enterCode(page)

  await expect(page).toHaveURL(/#\/home$/)
  await expect(page.getByText('Your portfolio')).toBeVisible()
  await expect(page.getByText(/^[\d,]+\.\d\d EUR$/)).toBeVisible()
  await expect(page.getByText(/a deposit of 2,000\.00 EUR on/)).toBeVisible()
  await expect(page.getByText('Closed a Gold trade')).toBeVisible()
  // Whether anything is wrong, what trades for them, and the fund's name, in their words.
  await expect(page.getByText('Everything is running')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Trading for you' }).getByText('A strategy run by the fund')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Beyond Hedge Fund, Home' })).toBeVisible()
  await expect(page).toHaveTitle('Home · Beyond Hedge Fund')

  await shown(page.getByRole('link', { name: 'Activity', exact: true })).click()
  await expect(page).toHaveURL(/#\/activity$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible()
  await expect(page.getByText('Deposit: Second transfer')).toBeVisible()

  // Account opens their trading account (as the owner's Account page shows it); their statements and sign-in sit beside it.
  await shown(page.getByRole('link', { name: /^(Account|Trading account)$/ })).click()
  await expect(page).toHaveURL(/#\/my-account$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Trading account demo' })).toHaveCount(1)
  await shown(page.getByRole('link', { name: 'Statements and sign-in' })).click()
  await expect(page).toHaveURL(/#\/me$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible()
  await expect(page.getByText('demo, in EUR')).toBeVisible()

  // Last month's statement, ready to print, from Account.
  const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1))
  const name = lastMonth.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  await page.getByRole('region', { name: 'Statements' }).getByRole('link', { name }).click()
  await expect(page).toHaveURL(new RegExp(`#/me/statements/${lastMonth.toISOString().slice(0, 7)}$`))
  await expect(page.getByRole('heading', { level: 1, name: `Statement for ${name}` })).toBeVisible()
  await expect(page.getByRole('rowheader', { name: 'What trading made' }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible()
  // On paper: the statement only, its positions as a table even on a phone.
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden()
  await expect(page.locator('.hdr')).toBeHidden()
  await expect(page.locator('.k-statement table.tbl').first()).toBeVisible()
  await page.emulateMedia({ media: 'screen' })

  await page.goto('#/markets')
  await expect(page).toHaveURL(/#\/home$/)
})

test('staff open a client, see what the client sees, and link and unlink their account', async ({ page }) => {
  await signIn(page, 'sam')
  await enterCode(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()

  await shown(page.getByRole('link', { name: 'Clients', exact: true })).click()
  await expect(page).toHaveURL(/#\/clients$/)
  await shown(page.getByRole('link', { name: 'Carol Example' })).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Carol Example' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'What the client sees' }).getByText(/^[\d,]+\.\d\d EUR$/)).toBeVisible()

  const accounts = page.getByRole('region', { name: 'Accounts' })
  await accounts.getByRole('button', { name: 'Unlink demo' }).click()
  await expect(accounts.getByText('No account linked yet.')).toBeVisible()
  await accounts.getByLabel('Managed account').selectOption('demo')
  await accounts.getByRole('button', { name: 'Link account' }).click()
  await expect(accounts.getByRole('button', { name: 'Unlink demo' })).toBeVisible()

  await page.getByRole('link', { name: 'View as client' }).click()
  await expect(page.getByText('You are seeing what Carol Example sees')).toBeVisible()
  await expect(page.getByText('Your portfolio')).toBeVisible()
})

test('the owner renames a client from the list, then deletes it after being asked', async ({ page }) => {
  await signIn(page, 'olga')
  await enterCode(page)
  await notNow(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
  await page.goto('#/clients')

  await shown(page.getByRole('button', { name: 'Edit Carol Example' })).click()
  await expect(page.getByLabel('Client’s name')).toBeFocused()
  await expect(page.getByLabel('Client’s name')).toBeInViewport()
  await page.getByLabel('Client’s name').fill('Carol & Sons')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(shown(page.getByRole('link', { name: 'Carol & Sons' }))).toBeVisible()

  await shown(page.getByRole('button', { name: 'Delete Carol & Sons' })).click()
  const asked = shown(page.getByRole('group', { name: 'Delete Carol & Sons?' }))
  await expect(asked.getByText(/demo and its strategies keep running\./)).toBeVisible()
  await asked.getByRole('button', { name: 'Delete for good' }).click()
  await expect(page.getByText(/^Deleted client 1, Carol & Sons\./)).toBeVisible()
  await expect(page.getByText('No client yet')).toBeVisible()
})

test('the owner adds a person, hands over the temporary password, and sees it in the audit log', async ({ page }) => {
  await signIn(page, 'olga')
  await enterCode(page)
  await notNow(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()

  await page.goto('#/people')
  await page.getByLabel('Login', { exact: true }).fill('dana')
  await page.getByLabel('Name', { exact: true }).fill('Dana Example')
  await page.getByRole('button', { name: 'Add person' }).click()
  await expect(page.getByText(/^Added dana \(Dana Example\), client\./)).toBeVisible()
  await expect(page.locator('.k-secret')).toHaveText(/^[a-zA-Z2-9]{14}$/)

  await page.goto('#/audit')
  await expect(shown(page.getByText('people add dana --name Dana Example --role client --password=***'))).toBeVisible()
})

test('the owner presses Edit on a person and the form is on screen, starting in the name', async ({ page }) => {
  await signIn(page, 'olga')
  await enterCode(page)
  await notNow(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()

  await page.goto('#/people')
  await shown(page.getByRole('button', { name: 'Edit carol' })).click()
  const edit = page.getByRole('region', { name: 'Edit carol' })
  await expect(edit).toBeInViewport()
  await expect(edit.getByLabel('Name')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Carol Smith')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('carol is now Carol Smith (carol@example.com).')).toBeVisible()
  await expect(edit).toHaveCount(0)
})

test('a client starts a strategy from the menu within their limits, and stops it', async ({ page }) => {
  await signIn(page, 'carol')
  await enterCode(page)
  await expect(page).toHaveURL(/#\/home$/)

  await shown(page.getByRole('link', { name: 'Strategies', exact: true })).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Strategies' })).toBeVisible()
  await page.getByRole('button', { name: 'Choose Gold trend, steady' }).click()
  await expect(page.getByText(/^At most [\d,]+\.\d\d EUR on this account\./)).toBeVisible()
  await page.getByLabel(/^Budget/).fill('99999')
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.getByText('It would not start')).toBeVisible()
  await page.getByLabel(/^Budget/).fill('2000')
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.getByText('It would start')).toBeVisible()
  await page.getByRole('button', { name: 'Start Gold trend, steady' }).click()
  await expect(page.getByText(/^Gold trend, steady is trading for you with 2,000\.00 EUR\./)).toBeVisible()

  const running = page.getByRole('region', { name: 'Trading for you' })
  // Started from the menu, it goes by the menu's name (features/portfolio/words.ts), not the session's.
  await expect(running.getByText('Gold trend, steady')).toBeVisible()
  await running.getByRole('button', { name: 'Stop Gold trend, steady' }).click()
  await running.getByRole('group', { name: 'Stop Gold trend, steady?' }).getByRole('button', { name: 'Stop it' }).click()
  await expect(running.getByText('Gold trend, steady')).toHaveCount(0)
})

test('staff type a client’s largest budget with a decimal comma: it is read as that amount, and it is what the client may use', async ({ page, browser }) => {
  await signIn(page, 'sam')
  await enterCode(page)
  await expect(page).toHaveURL(/#\/overview$/)
  await page.goto('#/clients/1')
  const limits = page.getByRole('region', { name: 'Limits' })
  await limits.getByLabel('Largest budget (amount)').fill('1.000')
  await limits.getByRole('button', { name: 'Save limits' }).click()
  await expect(limits.getByText('Do you mean 1000 or 1? Write 1000 or 1.00.')).toBeVisible()
  await limits.getByLabel('Largest budget (amount)').fill('1000,50')
  await expect(limits.getByText('= 1,000.50 EUR')).toBeVisible()
  await limits.getByRole('button', { name: 'Save limits' }).click()
  await expect(limits.getByText(/^Limits saved/)).toBeVisible()
  await expect(limits.getByLabel('Largest budget (amount)')).toHaveValue('1000.5')

  const client = await (await browser.newContext()).newPage()
  await signIn(client, 'carol')
  await enterCode(client)
  await expect(client).toHaveURL(/#\/home$/)
  await client.goto('#/my-strategies')
  await client.getByRole('button', { name: 'Choose Gold trend, steady' }).click()
  await expect(client.getByText(/^At most 1,000\.50 EUR on this account\./)).toBeVisible()
})

test('a client sees their trading account as the owner does, and closes a position', async ({ page }) => {
  await signIn(page, 'carol')
  await enterCode(page)
  await expect(page).toHaveURL(/#\/home$/)
  await shown(page.getByRole('link', { name: /^(Account|Trading account)$/ })).click()

  await expect(page.getByText('Equity', { exact: true })).toBeVisible()
  await expect(page.getByText('CTrader answers.')).toBeVisible()
  // The server's own details are the fund's: no System, no Orders screen.
  await expect(page.getByText('System', { exact: true })).toHaveCount(0)

  // A table on a computer, cards on a phone.
  await shown(page.getByRole('button', { name: 'Close', exact: true })).click()
  await page.getByRole('button', { name: 'Close position' }).click()
  await expect(page.getByText('Position closed')).toBeVisible()
})

test('a client adds their own trading account with its keys, and it is theirs at once', async ({ page }) => {
  await signIn(page, 'carol')
  await enterCode(page)
  await expect(page).toHaveURL(/#\/home$/)
  await shown(page.getByRole('link', { name: /^(Account|Trading account)$/ })).click()

  const form = page.getByRole('region', { name: 'Add a trading account' })
  await form.getByRole('radio', { name: 'Bybit' }).check()
  await form.getByLabel('API key').fill('key-1')
  await form.getByLabel('API secret').fill('secret-1')
  await form.getByRole('button', { name: 'Add the account' }).click()

  await expect(page.getByText('Added c1-bybit-1')).toBeVisible()
  // The new account is one of hers: the picker offers it beside the one the fund linked, by its broker's name.
  await expect(page.getByRole('radio', { name: 'Bybit · Demo' })).toHaveCount(1)
})

test('the owner adds a client an account at an exchange without practice accounts, which the client is not offered', async ({ page, browser }) => {
  await signIn(page, 'olga')
  await enterCode(page)
  await notNow(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
  await page.goto('#/clients/1')

  const form = page.getByRole('region', { name: 'Add a trading account for Carol Example' })
  await form.getByRole('radio', { name: 'Sample Exchange' }).check()
  await expect(form.getByText('Live: you can add only real-money accounts at Sample Exchange here.')).toBeVisible()
  await form.getByLabel('API key').fill('key-1')
  await form.getByLabel('API secret').fill('secret-1')
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
  expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`)).toEqual([])
  await form.getByRole('button', { name: 'Add a LIVE account' }).click()
  await page.getByRole('dialog', { name: 'Add a LIVE account?' }).getByRole('button', { name: 'Add the LIVE account' }).click()
  // The account stands among hers; the form's own words go when the page is read again under the owner's new reach.
  await expect(page.getByRole('region', { name: 'Accounts', exact: true }).getByText('c1-sampleexchange-1')).toBeVisible()

  const client = await (await browser.newContext()).newPage()
  await signIn(client, 'carol')
  await enterCode(client)
  await expect(client).toHaveURL(/#\/home$/)
  await client.goto('#/my-account')
  const own = client.getByRole('region', { name: 'Add a trading account' })
  await expect(own.getByRole('radio', { name: 'Bybit' })).toBeVisible()
  await expect(own.getByRole('radio', { name: 'Sample Exchange' })).toHaveCount(0)
  // The account the owner added is hers all the same, by its broker's own name.
  await expect(client.getByRole('radio', { name: 'SampleExchange · Live' })).toHaveCount(1)
})

test('a client’s app follows the fund unlinking their account, without signing out', async ({ page }) => {
  await signIn(page, 'carol')
  await enterCode(page)
  await expect(page).toHaveURL(/#\/home$/)
  await shown(page.getByRole('link', { name: /^(Account|Trading account)$/ })).click()
  await expect(page.getByText('Equity', { exact: true })).toBeVisible()

  // Staff unlink the account (the API key acts as the owner), then the client's app comes back to the front.
  const unlinked = await fetch(BOT, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ args: ['clients', 'unlink', '1', '--account', 'demo'] }) })
  expect(unlinked.ok).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))

  await expect(page.getByText('No trading account is linked to you yet')).toBeVisible()
})

/** Runs a command on the mock bot with the API key, as the owner's scripts do. */
async function asOwner(...args: string[]) {
  const answer = await fetch(BOT, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ args }) })
  expect(((await answer.json()) as { ok: boolean }).ok).toBe(true)
}
const addBybitForCarol = () => asOwner('fund', 'add-account', '--broker', 'Bybit', '--credential', 'API_KEY=k', '--credential', 'API_SECRET=s', '--client', '1', '--json')

test('the owner lets a Bybit account trade on the cTrader account’s candles, and starts gold on it', async ({ page }) => {
  await addBybitForCarol()
  await signIn(page, 'olga')
  await enterCode(page)
  await notNow(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()

  await page.goto('#/managed')
  await shown(page.getByRole('combobox', { name: 'Signals of c1-bybit-1 come from' })).selectOption('demo')
  await expect(page.getByText(/^The strategies c1-bybit-1 starts from now on read demo's candles/)).toBeVisible()
  // With a second account the page has its whole card, which the axe sweep over every screen does not see.
  await expect(page.getByRole('button', { name: 'Link the symbols' })).toBeVisible()
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
  expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`)).toEqual([])

  // Her connection holds every managed account: the Bybit one is made current, and the market picked is the signals'.
  await page.goto('#/account')
  const card = page.getByRole('list', { name: 'Trading accounts' }).getByRole('listitem').filter({ hasText: 'c1-bybit-1' })
  if (await card.getByRole('button', { name: 'Make current' }).isVisible()) await card.getByRole('button', { name: 'Make current' }).click()
  await expect(page.getByRole('heading', { name: 'Trading as c1-bybit-1.' })).toBeVisible()
  await page.goto('#/trading')
  // Nothing runs on this account yet (each has its own strategies), so the form leaves the session's name to the bot.
  await page.getByRole('button', { name: 'Start trading' }).click()

  const sheet = page.getByRole('dialog', { name: 'Start trading XAUUSDT 1h?' })
  await expect(sheet.getByText('XAUUSD 1h at cTrader, through demo', { exact: true })).toBeVisible()
  await expect(sheet.getByText('Signals at another price')).toBeVisible()
  await sheet.getByRole('button', { name: 'Start trading' }).click()
  await expect(sheet).toBeHidden()
  const session = page.getByRole('listitem').filter({ has: page.getByText('XAUUSD 1h at cTrader, through demo', { exact: true }) })
  await expect(session.getByText('XAUUSDT 1h', { exact: true })).toBeVisible()
})

test('a client starts the fund’s gold setup on their Bybit account: it trades their own broker’s gold, and they are not told whose candles it reads', async ({ page }) => {
  await addBybitForCarol()
  await asOwner('data-source', 'set', 'c1-bybit-1', '--from', 'demo')
  await asOwner('clients', 'unlink', '1', '--account', 'demo')
  await signIn(page, 'carol')
  await enterCode(page)
  await expect(page).toHaveURL(/#\/home$/)

  await shown(page.getByRole('link', { name: 'Strategies', exact: true })).click()
  await page.getByRole('button', { name: 'Choose Gold trend, steady' }).click()
  // Her one account now is Bybit's: its own money, in USDT.
  await page.getByLabel('Budget, in USDT').fill('1000')
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.getByText(/Trades XAUUSDT on the signals of XAUUSD 1h at cTrader\./)).toBeVisible()
  await expect(page.getByText(/through demo/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Start Gold trend, steady' }).click()
  await expect(page.getByText(/^Gold · since/).first()).toBeVisible()

  await page.goto('#/my-account')
  await expect(page.getByText('Signals: XAUUSD 1h at cTrader', { exact: true })).toBeVisible()
})

test('a client with a cTrader and a Bybit account sees each one’s strategies, starts one on the Bybit account, and stops it there', async ({ page }) => {
  await addBybitForCarol()
  await signIn(page, 'carol')
  await enterCode(page)
  await expect(page).toHaveURL(/#\/home$/)
  // Home looks at both, and the header names her, not one of them.
  await expect(page.getByText('Everything is running')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Carol Example: .*, 2 trading accounts\. Manage connections$/ })).toBeVisible()

  await shown(page.getByRole('link', { name: 'Strategies', exact: true })).click()
  const trading = page.getByRole('region', { name: 'Trading for you' })
  await expect(trading.getByRole('region', { name: 'cTrader · Demo' }).getByText('A strategy run by the fund')).toBeVisible()
  await expect(trading.getByRole('region', { name: 'Bybit · Demo' }).getByText('Nothing trades on this account right now.')).toBeVisible()

  await page.getByRole('button', { name: 'Choose Gold trend, steady' }).click()
  await expect(page.getByLabel(/^Budget/)).toHaveCount(0)
  // The page with every account's groups and the account's question passes axe too.
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze()
  expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`)).toEqual([])
  await page.getByRole('group', { name: 'Trade on' }).getByRole('radio', { name: 'Bybit · Demo' }).check()
  await page.getByLabel('Budget, in USDT').fill('1000')
  await page.getByRole('button', { name: 'Check' }).click()
  await page.getByRole('button', { name: 'Start on Bybit · Demo' }).click()
  await expect(page.getByText(/^Gold trend, steady is trading for you on Bybit · Demo with 1,000\.00 USDT\./)).toBeVisible()
  const bybit = trading.getByRole('region', { name: 'Bybit · Demo' })
  await expect(bybit.getByText('Gold trend, steady')).toBeVisible()

  await bybit.getByRole('button', { name: 'Stop Gold trend, steady on Bybit · Demo' }).click()
  await bybit.getByRole('group', { name: 'Stop Gold trend, steady on Bybit · Demo?' }).getByRole('button', { name: 'Stop it' }).click()
  await expect(bybit.getByText('Nothing trades on this account right now.')).toBeVisible()
  // The strategy of the same account at cTrader was never touched.
  await expect(trading.getByRole('region', { name: 'cTrader · Demo' }).getByText('A strategy run by the fund')).toBeVisible()
})

test('the owner sees what their client with two accounts sees, each under its name', async ({ page }) => {
  await addBybitForCarol()
  await signIn(page, 'olga')
  await enterCode(page)
  await notNow(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()

  await page.goto('#/clients/1/view')
  await expect(page.getByText('You are seeing what Carol Example sees')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'cTrader · Demo' }).first()).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Bybit · Demo' }).first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'Trading for you' }).getByText(/· cTrader · Demo$/)).toBeVisible()
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).exclude('.chart').analyze()
  expect(results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`)).toEqual([])
})

test('the API key stays for the owner, under Advanced', async ({ page }) => {
  await page.goto('#/signin')
  await page.getByText('Advanced').click()
  await page.getByRole('link', { name: 'Connect with an API key' }).click()
  await expect(page).toHaveURL(/#\/connect$/)
})
