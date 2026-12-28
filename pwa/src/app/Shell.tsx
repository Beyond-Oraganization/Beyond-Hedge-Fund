import { LockBot } from '../components/LockBot.tsx'
import { lazy, Suspense, useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { reachKey, restoreCache, useBot, useBotHealth, useBusy } from '../api/bot.ts'
import { comeBack, leave, lockPerson } from '../auth/lock.ts'
import { checkForUpdates } from './updates.ts'
import { brandOf, FUND, useBrand } from './brand.ts'
import { describedBy, Field } from '../components/Field.tsx'
import { BotMark, Icon } from '../components/Icon.tsx'
import { Sheet } from '../components/Sheet.tsx'
import { Toasts } from '../components/Toasts.tsx'
import { Button, IconButton, Skeleton, cx } from '../components/ui.tsx'
import { fmtClock, fmtElapsed } from '../format.ts'
import { useNow, useOnline } from '../hooks/env.ts'
import { useInstall } from '../install/install.ts'
import { useConnections, type Connection } from '../state/connections.ts'
import { useUi } from '../state/ui.ts'
import { WrongPassphrase } from '../state/vault.ts'
import { useTheme } from '../theme.ts'
import { itemAt, sectionsFor, type NavSection, type Role } from './nav.ts'
import { useReachWatch } from './reach.ts'
import { BottomNav, SectionTabs, SideNav } from './Navigation.tsx'
import { StrategyPackLoader } from '../engine/usePack.ts'
import { CommandPalette } from './Palette.tsx'
import { t, withWords } from '../language/index.ts'

// What the sign-in does not need comes on demand: a first visit downloads only what it shows.
const Runtime = lazy(() => import('./Runtime.tsx'))
const WelcomeBack = lazy(() => import('../auth/WelcomeBack.tsx'))
const DemoBand = lazy(() => import('../demo/DemoBand.tsx'))
const InstallHelp = lazy(withWords(() => import('../install/InstallHelp.tsx').then((module) => ({ default: module.InstallHelp }))))

function ConnectionChip() {
  const { connection } = useBot()
  const health = useBotHealth()
  const busy = useBusy()
  const navigate = useNavigate()
  if (!connection)
    return (
      <Link to="/connect" className="conn">
        <span className="conn-dot" aria-hidden="true" />
        <span className="name">{t`Connect`}</span>
      </Link>
    )
  const state = health.unauthorized || health.unreachable ? 'bad' : busy ? 'busy' : health.lastOkAt ? 'ok' : ''
  const words = health.unauthorized ? (connection.person ? t`signed out` : t`key refused`) : health.unreachable ? t`unreachable` : busy ? t`busy` : health.lastOkAt ? t`connected` : t`connecting`
  // The bot, and the trading account its answers act on (none until this device signs in to one). A client with several
  // accounts names one with each command: the header shows who they are, and no account.
  const reach = connection.person?.role === 'client' ? (connection.person.reach?.length ?? 0) : 0
  const account = reach > 1 ? null : health.account
  const shown = account ? `${connection.name} · ${account}` : connection.name
  const told = account ? t`${shown}: ${words}. Manage connections` : reach > 1 ? t`${shown}: ${words}, ${reach} trading accounts. Manage connections` : t`${shown}: ${words}, no trading account. Manage connections`
  return (
    <button
      type="button"
      className="conn"
      onClick={() => navigate('/connections')}
      // Starts with the visible text, so voice control finds the button by what it shows.
      aria-label={told}
    >
      <span className={cx('conn-dot', state)} aria-hidden="true" />
      <span className="name">{shown}</span>
    </button>
  )
}

/** Somebody who came to try the demo and has no sign-in here: the fund's own screens are not theirs to see, not even by name. */
const useStranger = () => {
  const { connection } = useBot()
  return useLocation().pathname.startsWith('/demo') && !connection
}

function Header() {
  const stranger = useStranger()
  const { theme, toggle } = useTheme()
  const { offerable } = useInstall()
  const ui = useUi()
  const { connection, ready } = useBot()
  const [locking, setLocking] = useState(false)
  const client = connection?.person?.role === 'client'
  const brand = stranger ? FUND : brandOf(connection)
  return (
    <header className="hdr">
      <div className="hdr-in">
        <Link to={client ? '/home' : '/'} className={cx('brand', brand === FUND && 'brand-long')} aria-label={client ? t`${brand}, Home` : stranger ? t`${brand}, Sign in` : t`${brand}, Account`}>
          <BotMark size={40} />
          <span>{brand.toUpperCase()}</span>
        </Link>
        <div className="hdr-tools">
          {/* The band scrolls away; this stays, so that no part of a page looks like a real account. */}
          {connection?.demo ? <span className="hdr-demo">{t`Demo`}</span> : stranger ? null : <ConnectionChip />}
          {offerable ? <IconButton icon="install" label={t`Install`} showLabel onClick={() => ui.set({ installOpen: true })} /> : null}
          <IconButton icon="sun" label={t`Light theme`} showLabel aria-pressed={theme === 'light'} onClick={toggle} />
          {connection && ready && !connection.demo ? <IconButton icon="lock" label={connection.person ? t`Lock the app` : t`Lock the bot`} onClick={() => (connection.quick ? void lockPerson(connection.id) : setLocking(true))} /> : null}
        </div>
      </div>
      <LockBot open={locking} onClose={() => setLocking(false)} />
    </header>
  )
}

function BusyBar() {
  const busy = useBusy()
  const now = useNow(500)
  const show = busy && (busy.priority !== 'poll' || now - busy.since > 1500) && now - busy.since > 300
  const long = busy && busy.priority === 'interactive' && now - busy.since > 2000
  return (
    <>
      {show ? <div className="busybar" aria-hidden="true" /> : null}
      <div role="status" aria-live="polite" className={long ? 'banner calm' : 'vh'}>
        {long ? t`The bot is busy: ${busy.command}, ${fmtElapsed(now - busy.since)}` : ''}
      </div>
    </>
  )
}

function Banners() {
  const online = useOnline()
  const health = useBotHealth()
  const { connection } = useBot()
  const navigate = useNavigate()
  if (!connection) return null
  if (!online)
    return (
      <div className="banner" role="status">
        {t`Offline: showing the bot as this device last saw it.`}
      </div>
    )
  if (health.unauthorized && connection.person)
    return (
      <div className="banner" role="alert">
        {t`Your sign-in has ended.`}
        <button type="button" className="link" onClick={() => navigate(`/signin?login=${encodeURIComponent(connection.person!.login)}`)}>
          {t`Sign in again`}
        </button>
      </div>
    )
  if (health.unauthorized)
    return (
      <div className="banner" role="alert">
        {t`The bot refused the API key.`}
        <button type="button" className="link" onClick={() => navigate('/connections')}>
          {t`Fix it in Connections`}
        </button>
      </div>
    )
  if (health.unreachable)
    return (
      <div className="banner" role="alert">
        {health.lastOkAt ? t`The bot cannot be reached (last answer ${fmtClock(health.lastOkAt)} UTC).` : t`The bot cannot be reached.`}
        <button type="button" className="link" onClick={() => navigate('/connections')}>
          {t`Check the connection`}
        </button>
      </div>
    )
  if (health.signedOut && connection.person)
    return (
      <div className="banner calm" role="status">
        {connection.person.role === 'client'
          ? t`No account is linked to you yet: the fund links it for you.`
          : t`No trading account reaches you yet: the fund’s owner manages the accounts.`}
      </div>
    )
  if (health.signedOut)
    return (
      <div className="banner calm" role="status">
        {t`No trading account on this device: markets and backtests work, trading needs one.`}
        <button type="button" className="link" onClick={() => navigate('/account')}>
          {t`Add a trading account`}
        </button>
      </div>
    )
  return null
}

function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW: (_url, registration) => {
      if (registration) checkForUpdates(registration)
    },
  })
  const busy = useBusy()
  const brand = useBrand()
  if (!needRefresh) return null
  return (
    <div className="banner calm" role="status">
      {t`A new version of ${brand} is ready.`}
      <button type="button" className="link" disabled={Boolean(busy && busy.priority === 'interactive')} onClick={() => void updateServiceWorker(true)}>
        {t`Reload now`}
      </button>
      <button type="button" className="link" onClick={() => setNeedRefresh(false)}>
        {t`Later`}
      </button>
    </div>
  )
}

/** Asks for the passphrase (or the key itself) when the active bot's key is not open on this device. */
function Unlock() {
  const { connection } = useBot()
  const { unlock, enterKey, connections, setActive } = useConnections()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()
  if (!connection) return null
  const asksKey = connection.storage === 'session' || !connection.sealed

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    if (asksKey) {
      if (value.trim().length < 32) return setError(t`The API key has at least 32 characters.`)
      enterKey(connection.id, value)
      return
    }
    setBusy(true)
    try {
      await unlock(connection.id, value)
    } catch (failure) {
      setError(failure instanceof WrongPassphrase ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="sec dark" aria-labelledby={`${id}-title`}>
      <div className="wrap">
        <p className="kicker">{t`Locked`}</p>
        <h1 className="title" id={`${id}-title`}>
          {t`Unlock ${connection.name}.`}
        </h1>
        <p className="lead on-band">
          {asksKey
            ? t`This device does not keep the API key for this bot. Paste it to connect for this visit.`
            : connection.relock
              ? t`You locked this bot. The passphrase you chose opens it; it is then remembered on this device again.`
              : t`The API key is sealed on this device. Your passphrase opens it.`}
        </p>
        <form className="form" style={{ marginTop: 28 }} onSubmit={submit}>
          <Field id={id} label={asksKey ? t`API key` : t`Passphrase`} error={error}>
            <input
              id={id}
              type="password"
              className={cx(asksKey && 'mono')}
              autoComplete={asksKey ? 'off' : 'current-password'}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy(id, null, error)}
              autoFocus
            />
          </Field>
          <div className="btn-row">
            <Button type="submit" busy={busy} icon="lock">
              {t`Unlock`}
            </Button>
            {connections.length > 1 ? (
              <Button variant="ghost" onClick={() => void setActive(connections.find((c) => c.id !== connection.id)?.id ?? null)}>
                {t`Use another bot`}
              </Button>
            ) : null}
            <Link className="more" to="/connections">
              {t`Connections`} <Icon name="arrow" />
            </Link>
          </div>
        </form>
      </div>
    </section>
  )
}

/** Locks what was left in the background for too long (auth/lock.ts). Starting the app looks too, before anything shows (main.tsx). */
function useAutoLock() {
  useEffect(() => {
    const changed = () => (document.visibilityState === 'hidden' ? leave() : comeBack())
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])
}

function useShortcuts(sections: NavSection[]) {
  const navigate = useNavigate()
  const ui = useUi()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      if (typing || document.querySelector('dialog[open]')) return
      if (event.key === ':' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        ui.set({ paletteOpen: true })
      }
      // Alt+1 … Alt+9: the screens in the navigation's order.
      const screens = sections.flatMap((section) => section.items)
      const digit = Number(event.key)
      if (event.altKey && digit >= 1 && digit <= Math.min(9, screens.length)) {
        event.preventDefault()
        navigate(screens[digit - 1]!.to)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, ui, sections])
}

// /design is the kit's page, in development builds only (App.tsx).
const OPEN_WITHOUT_BOT = ['/signin', '/demo', '/connect', '/connections', '/install', '/settings', '/design']

/** Where the app sends this device instead of `pathname`, which is not its to see; null when it may stay. */
function elsewhere(pathname: string, connection: Connection | null, ready: boolean, sections: NavSection[]): string | null {
  if (OPEN_WITHOUT_BOT.some((path) => pathname.startsWith(path))) return null
  if (!connection) return '/signin'
  const person = connection.person
  // A person whose sign-in is gone, and who has no other way to open it here (Welcome back, or a passphrase they locked it with),
  // signs in again: it was for one visit only, or its key was removed.
  if (person && !ready && !connection.quick && connection.storage !== 'passphrase') return `/signin?login=${encodeURIComponent(person.login)}`
  // A client stays in their own places (the others would only be refused by the bot).
  if (person?.role === 'client' && !itemAt(sections, pathname)) return sections[0]!.items[0]!.to
  return null
}

export function Shell() {
  const { connection, ready } = useBot()
  const loaded = useConnections((state) => state.loaded)
  const location = useLocation()
  const navigate = useNavigate()
  const ui = useUi()
  // A person's role is their sign-in's; whoever connects with the API key is the owner.
  const role: Role = connection?.person?.role ?? 'owner'
  const trusted = connection?.person?.trusted === true
  const sections = useMemo(() => sectionsFor(role, { person: Boolean(connection?.person), trusted }), [role, connection?.person, trusted])
  useAutoLock()
  useShortcuts(sections)
  useReachWatch()

  useEffect(() => {
    // A person's remembered answers come back only if they were read under the accounts they reach now (app/reach.ts).
    if (connection) void restoreCache(connection.id, reachKey(connection))
  }, [connection])
  const redirect = loaded ? elsewhere(location.pathname, connection, ready, sections) : null
  useEffect(() => {
    if (redirect) navigate(redirect, { replace: true })
  }, [redirect, location.pathname, navigate])
  useEffect(() => {
    // Braces: a new Chrome answers with a promise, which React would take for the effect's clean-up.
    window.scrollTo(0, 0)
  }, [location.pathname])

  const open = OPEN_WITHOUT_BOT.some((path) => location.pathname.startsWith(path))
  const stranger = useStranger()
  // Locked, or signed out by time: the person comes back with their fast way. The screen behind stays as it was, out of sight and
  // out of reach, so a long backtest goes on and what they typed is still there.
  const away = Boolean(connection?.person && connection.quick && !ready && connection.storage !== 'passphrase') && !open
  useEffect(() => {
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [location.pathname, away])
  return (
    <div className="page">
      <button type="button" className="skip" onClick={() => document.getElementById('main')?.focus()}>
        {t`Skip to content`}
      </button>
      <Header />
      {connection?.demo ? (
        <Suspense fallback={null}>
          <DemoBand key={connection.id} connection={connection} />
        </Suspense>
      ) : null}
      <BusyBar />
      <UpdatePrompt />
      {away ? null : <Banners />}
      <div className={cx('frame', stranger && 'frame-one')}>
        {stranger ? null : <SideNav sections={sections} />}
        <main id="main" tabIndex={-1} className="main">
          {/* Nothing while the device's sign-in is read or about to move: a screen started here would be fetched for nothing. */}
          {!loaded || redirect ? null : (
            <>
              {away ? (
                <Suspense fallback={<Skeleton lines={4} />}>
                  <WelcomeBack key={connection!.id} connection={connection!} />
                </Suspense>
              ) : (
                <SectionTabs sections={sections} />
              )}
              {connection && !ready && !open && !away ? (
                <Unlock />
              ) : (
                <div className={away ? undefined : 'screen'} hidden={away} inert={away}>
                  <Outlet />
                </div>
              )}
            </>
          )}
        </main>
      </div>
      {stranger ? null : <BottomNav sections={sections} />}
      <Sheet open={ui.installOpen} onClose={() => ui.set({ installOpen: false })} title={t`Install Beyond Bot`}>
        <Suspense fallback={<Skeleton />}>
          <InstallHelp />
        </Suspense>
      </Sheet>
      <CommandPalette />
      <Toasts />
      <Suspense fallback={null}>{ready && role !== 'client' ? <Runtime /> : null}</Suspense>
      <StrategyPackLoader />
    </div>
  )
}
