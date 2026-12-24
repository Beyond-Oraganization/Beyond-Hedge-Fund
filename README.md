# Beyond Hedge Fund

**Beyond Bot**, the app for Beyondia's trading bot: an installable web app (PWA) and a desktop app. It moved here from [Beyond-Website](https://github.com/Beyond-Oraganization/Beyond-Website), with its history.

- `pwa/` — the web app's source (React, TypeScript, Vite)
- `app/` — its build, served by GitHub Pages at <https://beyond-oraganization.github.io/Beyond-Hedge-Fund/app/>
- `desktop/` — the desktop app (Electron), which opens the hosted app and keeps its data in SQLite
- `fonts/` — the website's self-hosted fonts, which the app uses
- `index.html` — sends the repository's Pages address on to `app/`

**Publishing.** In the repository's Settings → Pages, choose *Deploy from a branch*, `main`, `/ (root)`. The app's manifest id is `/Beyond-Hedge-Fund/app/` (`pwa/build/manifest.ts`), so it must be served at that path; copies installed from the old address (`/Beyond-Website/app/`) are a different app to the browser and need installing again from the new one. In a browser the data they kept (connections, saved runs) carries over, because both addresses are on the same origin; an app installed on iPhone or iPad keeps its own storage, so the new one starts empty there.

**The website's design.** The colours are the website's (`pwa/src/styles/tokens.css`, checked against `pwa/src/styles/site-tokens.css`, a copy of the tokens in the website's `beyondia.css`); when the website's palette changes, update both files. The fonts in `fonts/` are copies of the website's.

## The Beyond Bot app

`app/` is **Beyond Bot**, an installable web app (PWA) for the trading bot described on the Beyondia website ([techbot.html](https://beyond-oraganization.github.io/Beyond-Website/techbot.html)): <https://beyond-oraganization.github.io/Beyond-Hedge-Fund/app/>. It speaks only the bot's HTTPS command API (`beyondbot serve`) and covers every command and every view of the bot's terminal UI: session, trading, markets with charts, backtests, orders, strategies, a console, system health and the bot's account. It uses the website's colours, fonts and both themes, and shares the theme choice with it (both are on `beyond-oraganization.github.io`, so they share the browser's storage).

Its source is `pwa/` (React, TypeScript, Vite). `app/` is the build, committed so GitHub Pages can serve it; CI rebuilds it and fails if it differs, so **after editing `pwa/`, rebuild and commit `app/`**:

```sh
cd pwa
npm ci                 # once
npm run dev:mock       # the app on http://localhost:5173 with a simulated bot (address http://127.0.0.1:8443, key printed)
npm run build          # writes ../app
npm test               # unit and component tests
npx playwright install chromium && npm run test:e2e   # after a build: flows, axe in both themes, every page's layout at six widths, offline start, installability
npm run lighthouse     # after a build: Lighthouse's mobile performance, at least 90
```

`npm run icons` and `npm run screenshots` regenerate the icons, splash screens and install screenshots in `pwa/public/`; `npm run record-fixtures` saves a real bot's answers (redacted) for the parser tests.** The Trading and Backtest forms are built entirely from the bot's catalog (`strategies --json`): each strategy's parameters with their ranges, its default rules, and the syntax of its rules, such as `open|close long|short on cross up|down lower|upper N`. Each word of that syntax becomes one control of a rule (a fixed word, a menu for `a|b`, a field for `N`), rules can be added, reordered and removed, and any rule can be written as text instead. So a new strategy on the bot, or a new kind of condition written the same way, needs no change in the app. The app checks ranges and rule syntax as you type; what depends on several values (a band beyond the number of bands) is checked by the bot, whose message is shown. **Position sizing** comes from the catalog too (its `sizing`): the Trading and Backtest forms offer each method the bot has (a percentage of the balance, a fixed amount, or the Kelly criterion, with how much of Kelly to use), with its range, and send it as `--sizing percent:25`, `fixed:500` or `kelly:50`. The confirmation says it in words, a running session's card shows how it sizes (for Kelly, the percent and the stored backtest it came from), and a backtest shows its sizing, its Kelly percent and the number it was stored under. A bot that refuses Kelly (no edge, or too few trades) says why, and the app shows that message. A bot from before sizing has no `sizing` in its catalog: the control is hidden and nothing is sent, so it keeps trading half of the balance. **Saved setups** keep a strategy, its parameters, its rules and its sizing under a name, on the device, for any market. A bot from before rules (no `--json`) still works: its catalog is read from `strategies`, and no rules are sent. The code: `pwa/src/strategy/` (`rules.ts` the grammar, `config.ts` the settings, the sizing and their checks, `setups.ts`), `pwa/src/components/StrategyForm.tsx` and `RuleEditor.tsx`. The app reads signals with or without the share of the balance a bot from before sizing wrote, so it works with both; update the app before the bot.

**Signing in.** The fund's people sign in on the app's first screen with their login, password and 6-digit code (see the bot's README, *People and their sign-in*). The published app fills in the fund's server, `https://89-168-29-172.sslip.io` (`pwa/.env.production`, `VITE_FUND_API`): Caddy on the Oracle server serves the bot's API there with a Let's Encrypt certificate it renews itself, so no device installs a certificate. To move the fund to another address, change that file, add the address to Caddy, and add the app's origin to `BEYONDBOT_API_ORIGINS` if the app moves too.

**Coming back without the password.** After a full sign-in on a device they asked to be remembered on, a person can add a passkey (their fingerprint, face or Windows Hello), or a PIN or a pattern for that device (the bot's README, *Signing in without the password*).
- **A PIN** has 6 digits and opens the app after the last one. **A pattern** joins 5 dots or more, drawn or tapped; a dot a line crosses belongs to it. Each works only together with a key this browser made and never gives out, so it is worth nothing on another device. Five wrong ones in a row remove it, and the password is needed.
- **Welcome back** opens when their sign-in on the device has ended or was locked. One press brings them back to the screen they were on, which waits hidden behind it: a running sweep goes on, and a half-filled form stays filled.
- **Lock the app** ends the sign-in on the device at once. Leaving the app for longer than its time does too, also when the phone closed it in between: 15 minutes for clients, never for staff and the owner, until they choose. People without a fast way in keep the passphrase lock.
- **Ways to sign in** (on *Your sign-in* or *Statements and sign-in*) lists a person's keys, removes one (a lost phone), adds this device, and sets when the app locks. A sign-in older than 10 minutes needs a code of the code app to add one.
- **The login field** offers a passkey that came along from another device, where the browser can.
- **Who is offered one:** the owner only, until it has been tried on real devices. The list is `OFFERED_TO` in `pwa/src/auth/signin.ts`.
- **Signing out** of a device removes its PIN or pattern, and signing out everywhere removes them all. Passkeys stay, because each device guards its own.
- **All three belong to the app's address.** If the app moves, everyone signs in with their password once and adds theirs again.

Code is in `pwa/src/auth/`. The desktop app offers a PIN or a pattern only, because macOS asks for a signed app for passkeys. Its key stays in the browser's own storage there, not in the SQLite file. The mock bot takes all three (`pwa/mock-bot/keys.mjs`).

**The demo.** Somebody who is not a client opens **Try the demo** on the sign-in screen (`#/demo`), gives a name and an e-mail, and sees the app as a client does: two practice accounts with seventy days behind them, three strategies to start, trades, statements.

- **Nothing in it is real, and nothing in it earns.** Prices move by chance alone and every trade costs a little, so about half of the visitors come out ahead and on average nothing is made (`pwa/mock-bot/demo.test.mjs` measures it). A band across every page, on paper too, says that it is a demo.
- **It runs in the visitor's browser.** It is the mock bot of the tests, with a client's rights and the made-up "sample" strategy. `pwa/src/api/client.ts` answers a demo's commands on the device before anything is sent, so they cannot reach the bot that trades. What was started is kept on the device; **Skip a day** and **Skip a week** let time pass.
- **The fund learns** who tries it, when they come back, and when they press **Ask to become a client** (`visitors join`, `seen`, `ask` and `leave`; the bot's README, *The demo's visitors*). Without the server the demo opens all the same, and says it at the next visit.
- **It ends** with **Leave**, or when somebody signs in on the device.

Code is in `pwa/src/demo/` and `pwa/mock-bot/demo.mjs`.

**Demo visitors (the owner).** Under **Clients**, the owner sees who tried the demo and is not in the system: a short line each, whoever asked to become a client first. **Overview** says so when somebody asks. Staff see neither.

- **Make client** opens the line with everything filled in: a login made from the name (from the e-mail when the name leaves too little, with a number when somebody has it) and the client's name. One press makes the sign-in, the client and the link between them (`visitors promote`).
- **Two things to send** follow, each with Copy: the invitation, a link with the login in it, and the temporary password, which is shown only then. They go by two different ways, because nobody checked who typed the name into the demo. The invitation's words are in `pwa/src/features/visitors/invitation.ts`.
- **What the visitor agreed to** is in the line. Whoever neither asked nor agreed to be written to gets no "Write an e-mail".
- **Remove from the list** asks in place. Whoever is away for 90 days leaves the list by themselves.

Code is in `pwa/src/features/visitors/`, and the mock bot's visitors in `pwa/mock-bot/visitors.mjs`.

**A client's places.** A client who signs in sees three places: **Home**, **Activity** and **Account**.
- **Home** shows what their money is worth and how it did today, this month and since joining. Deposits and withdrawals are left out of these returns. A chart of the value over time marks each deposit and withdrawal, with the same said in words under it. Below it are the latest three things that happened.
- **Activity** lists closed trades, deposits and withdrawals, and strategies started and stopped, one card per UTC day, newest first.
- **Account** names their account at the broker and their sign-in.

Until the bot has asked the broker for the latest deposits (it does so every hour), Home says so, because a recent deposit could otherwise show as a gain. The screens read the bot's `portfolio --json` and `activity --json`. Code is in `pwa/src/features/portfolio/`. The mock bot (`pwa/mock-bot/portfolio.mjs`) gives everyone 70 days of the `demo` account in EUR, with a 2,000 deposit a week ago. Sign in as `carol` / `demo-password` with any code but 000000.

**A client with several accounts.** Each account is called by its broker and whether it trades real money, such as "Bybit · Live" (with its login when two would read the same). Home shows each account's value, and says "Everything is running" only when every account was read just now and nothing failed; an account that could not be read says so instead. **Strategies** lists every account's strategies under its name, and **Show** narrows the page to one. Adding a strategy asks **Trade on** first, with nothing chosen for the client unless the page shows one account; the budget, its largest allowed amount, the real-money warning and the button ("Start on Bybit · Live") all follow the account chosen, and choosing another throws the last check away. Every read and every action names its account (`X-BeyondBot-Account`), so the bot never falls back to a default account. The header names the person, not an account. "Choose a strategy" on an account's page opens Strategies for that account. In the mock bot each account has its own money, positions and strategies (`pwa/mock-bot/bot.mjs`), and a client with several accounts who names none is refused, as the real bot will be.

**Clients (staff and the owner).** The **Clients** section lists each client with their managed accounts, the value of each account and this month's return, who signs in for them, and what is still missing ("No account linked", "Nobody signs in"). **Add a client** opens the new client's page. **Edit** changes a client's name, and the owner's **Delete** removes the client and its limits after asking in place: its people can still sign in (to no account), and its trading accounts and their strategies keep running. On a client's page, staff link and unlink the client's managed accounts and the people who sign in for them; the bot's own rules decide what's allowed, and its reason is shown when it refuses. **View as client** shows that client's Home exactly as they see it, and under it each of their trading accounts, in full width as on their own Trading account page. The screens read `clients list --json`, `fund accounts --json` and `portfolio --json`, and change things with `clients add|link|unlink`. Code is in `pwa/src/features/clients/`, and the mock bot's clients in `pwa/mock-bot/clients.mjs` (one client, "Carol Example", holding `demo`). Each client's limits come with the strategy menu (plan steps 15–16).

**Overview (staff and the owner).** Staff and the owner land here after signing in. It shows:
- the money under management and today's result, per currency, with deposits left out;
- how many clients, managed accounts and strategy sessions there are;
- **Needs attention**: what the bot's `fund overview --json` reports, errors first, each with a link to where it's fixed (the client's page, or Trading).

Code is in `pwa/src/features/overview/`. The mock bot's overview (`pwa/mock-bot/overview.mjs`) is worked out from its portfolio, clients and sessions.

**Trading: budgets, and every session at once.**
- **Budget:** the start form takes an optional **Budget** in the account's currency. Before anything opens, the app asks the bot `trading check --json`. If the start would be refused (the balance doesn't carry the budget, or Kelly has no edge), the bot's reason shows in the form. Otherwise the confirmation says what the session will trade with ("room for 2 positions at once"), and the start sends `--budget`.
- **Numbers as people type them:** `1000,50`, `1.000,50`, `1 000,50` and `1,000.50` are the same amount in every field, a start's budget and a client's largest budget among them. What was understood stands under the field ("= 1,000.50 EUR"). Where one mark could mean two things (`1.000`), the app asks and sends nothing. Every other number (a spread, a percent, an order's size) takes one mark at most, and it is always the decimal one. One file reads them all: `pwa/src/language/numbers.ts`.
- **Leverage** (bot 2.12.0, its ADR 0010): the start form takes an optional **Leverage**. Left empty, each position takes the leverage the broker gives on that market, the bot's default; a number caps it (10 is at most 1:10, 1 is none). A percent or fixed sizing is the margin, so each position is worth that many times more; Kelly is the position's worth and stays as it is. The confirmation says the leverage each position opens at and what it ties up and is worth. When positions would be worth more than ten times the balance, a warning comes first; the bot never refuses for it. Each session shows its leverage, the Account page (and a client's Trading account) shows the margin used, the free margin and the margin level, and each position its exposure and margin (≈ when worked out from the account's leverage). Backtests take a **Leverage** under *Costs and conditions* (1 to 1000, empty is 1), and their figures then say the most margin the positions tied up and the largest position.
- **About this balance:** the Account page (and a client's Trading account) shows what the bot says its balance leaves out, such as other coins in a Bybit wallet.
- **Signals from another broker** (bot 2.13.0, its ADR 0011): an account can have a data source, another managed account whose broker its strategies' candles come from, while its orders go to its own. The **Market** picked in the start form is then the one the signals come from, and the confirmation says which symbol the orders go to ("XAUUSDT 1h", signals "XAUUSD 1h at cTrader"), with a warning when the two have different prices. Each session shows both, and its **Chart** opens the one it reads. A client sees the broker and the market, never through whose account.
- **Every session:** a connection that holds two or more accounts (staff reach every managed one) also gets **Every session, every account**: one table with each session's account, market, budget and room, trades, and last tick, a failed one marked as an error.

Code is in `pwa/src/features/trading/`.

**Admin: people, managed accounts and the audit log.**
- **People** (the owner's) lists everyone who signs in, their role, how far their sign-in got, on how many devices they are signed in, and how many fast ways in they have.
  - The owner adds a person. The app makes a temporary password and shows it once, to hand over.
  - The owner changes a role, disables and enables someone, resets a code app (a lost phone), or gives a new temporary password.
  - Each change runs at once, without asking first, since each can be undone, and goes in the audit log.
  - The owner can't demote or disable themselves here.
- **Managed accounts** lists the accounts the trading process keeps open, whether each is open, and its client. The owner manages an account with its password once, or lets one go; staff see the list.
- **Where the signals come from** (on Managed accounts, with two or more): the owner chooses whose candles each account's strategies read, its own broker's or another managed account's, and it counts for the strategies started from then on. The bot matches the symbols by itself; two can be linked by hand. The table names the sessions still on an earlier source. Staff see it; it stays out for a bot from before 2.13.0.
- **Audit log** (staff and the owner) shows every change, refused ones and sign-ins, newest first, with passwords as `***`. It can be filtered by person.

Code is in `pwa/src/features/admin/`. The mock bot adds people commands, `fund manage|unmanage`, its data sources (`pwa/mock-bot/data-sources.mjs`) and its own audit log (`pwa/mock-bot/audit.mjs`).

**The strategy menu: clients choose, within limits.**
- **A client's Strategies** shows what trades for them: each strategy's budget, what its closed trades made so far and its trades. **Stop** asks in place and says that open positions stay open until the fund closes them. **Add a strategy** lists only the setups the fund allows them, each with its name, risk and description. A client chooses one and types a budget: the app shows the largest their limits allow on the account, and asks the bot to check the budget. Start is offered only once the bot says it would start.
- **The owner's Strategy menu** (Admin) lists every setup. The owner adds one from the strategy form, with the name, description and risk clients read; changes a setup's words; or withdraws one. **Offer to clients**, on a saved backtest run, opens the form with that backtest's setup filled in.
- **A client's page** gets **Limits**: which setups they may start, the largest budget (an amount, a % of the balance, or both), sessions at once, and Live.

The screens read the bot's `menu list`, `clients limits` and `session strategies`, and start with `trading start|check --setup` (bot PRs #24 and #25). Code is in `pwa/src/features/menu/`. The mock bot (`pwa/mock-bot/menu.mjs`) offers two setups to Carol's client, with a largest budget of 40% of the balance and two sessions at once.

**Connecting a bot with its API key** (the owner, under *Advanced* on the sign-in screen). On the bot's server, allow the app's origin and restart the bot:

```sh
echo 'BEYONDBOT_API_ORIGINS=https://beyond-oraganization.github.io' | sudo tee -a /etc/beyondbot.env
sudo systemctl restart beyondbot
```

Then, on each device: trust the bot's certificate once (the bot's README, "Trusting the certificate"), make sure the firewall lets the device reach port 8443, and enter the bot's address and API key in the app (Connect). **Remember me on this device** keeps the key with a key of this device, so the app opens straight to the bot without a passphrase; without it the key is kept under a passphrase (asked when the app starts or after it locks) or not at all. **Lock the bot** (More, or the lock button in the header) locks a remembered bot under a passphrase you choose; unlocking it with that passphrase remembers it again. Connections can switch an open bot to remember me.

**Backtests on the device.** The Backtest screen runs the bot's own backtest engine (its Core, compiled to WebAssembly, in `pwa/public/engine/`, published from the bot with `npm run engine`) in Web Workers, on the device's own copy of the bot's candles; the bot only hands out the candles and, for Kelly sizing, its Kelly basis. Its **Monte Carlo** makes 100 to 1,000 alternative price histories of the same market and dates and backtests the strategy again on each, in up to six workers at once (fewer on a phone or where memory is short): by the **bootstrap** (real candle moves glued in random blocks, the default) or by **Brownian motion** (a random walk with the real drift and volatility). It shows every scenario's balance over time with the average and the real history's, where they ended, the share that ended above the start, where the real history ranks among them, and 20 of the price paths around the real price. 200 scenarios of 45,000 hourly candles take about 10 s on an Apple Silicon Mac. Code: `pwa/src/engine/` (the worker and its pool), `pwa/src/backtest/` (runs, saved runs), `pwa/src/components/backtest/`.

**Storage, and the desktop app.** The app keeps its data behind one small port (`pwa/src/storage/local-store.ts`): IndexedDB in a browser, where the last 50 runs are kept with their Monte Carlo's summaries; and a SQLite file in the **desktop app** (`desktop/`, Electron), which keeps every run with every scenario, the candle copies and the settings in `~/Library/Application Support/Beyond Bot/beyond-bot.sqlite`. The desktop app opens the hosted app, so it updates whenever the app is published; `desktop/README.md` says how to build and open it.

**Trading accounts.** Connecting gives the app the bot's database (markets, candles, strategies, backtests) but no trading account: the bot lets a device act on an account only after it signs in to that account with its password, even one the bot is already trading. **Trading accounts** (the Account screen) signs in to accounts, creates them (cTrader or Bybit, Demo or Live; a Live one asks again, and so does every strategy started on it), switches between them, and signs out (strategies keep trading) or stops them. A device can hold several accounts at once; the header shows the one commands act on. Several strategy sessions can trade one market (two variants of one strategy on EURPLN 1h, say): the Trading screen's **Session name** names each (left empty, the bot names it after the strategy: sample, sample 2, …), each closes only its own positions, and Stop stops one session by its name. The first login answers with a connection token (`X-BeyondBot-Connection`), which the app keeps for that bot and sends with every command; when the bot says it expired (403, or after a restart of the bot) the app forgets it and asks for a sign-in. Code: `pwa/src/api/client.ts` (the headers), `pwa/src/api/bot.ts` (the token), `pwa/src/screens/Account.tsx`. The mock bot (`npm run dev:mock`) behaves the same: sign in as `demo` / `demo-password`.

**The brokers come from the bot.** The forms for a new account, and for changing its keys, take each broker's name, note, fields and modes from the bot's `brokers --json`, so a broker the bot learns appears without a change here. Whoever is signed in gets the brokers the bot offers them, a client only those the fund offers clients. The list also says how a broker keeps positions, for the question before Close, and which candle intervals it has, for **Markets**. A bot from before that command has cTrader and Bybit. The mock bot has a third, the made-up "Sample Exchange" without practice accounts, for staff and the owner (`pwa/mock-bot/brokers.mjs`). Code is in `pwa/src/features/accounts/`.

**Installing it.** On Android, Windows, macOS, Linux and ChromeOS, Chrome or Edge offer **Install** (the app's own button, or the address bar). On iPhone and iPad: Safari → Share → **Add to Home Screen**; install it *before* connecting, because the installed app keeps its own storage apart from Safari. On a Mac, Safari → File → **Add to Dock**. Firefox on computers cannot install web apps; the app says so and suggests another browser. Once installed it has its own icon and window, starts offline with the last data it saw, and offers each new version with a Reload button: it looks for one each time it comes back to the screen and every hour while open. Settings shows which version it runs (1.1.0 brings position sizing).
