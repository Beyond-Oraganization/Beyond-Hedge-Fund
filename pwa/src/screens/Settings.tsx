import { useEffect, useState } from 'react'
import { queryClient, useBot } from '../api/bot.ts'
import { DataTable } from '../components/DataTable.tsx'
import { Segmented } from '../components/Field.tsx'
import { ScreenHead } from '../components/ScreenHead.tsx'
import { toast } from '../components/Toasts.tsx'
import { Button, Callout, Section } from '../components/ui.tsx'
import { LockTimer } from '../auth/KeysCard.tsx'
import { InstallHelp } from '../install/InstallHelp.tsx'
import { useInstall } from '../install/install.ts'
import { deleteCopy, listCopies, type CopyInfo } from '../data/candles.ts'
import { fmtBytes, fmtCount, fmtRelative, fmtTime } from '../format.ts'
import { clearRuns } from '../backtest/saved.ts'
import { db } from '../state/db.ts'
import { useLogs } from '../state/logs.ts'
import { useSettings } from '../state/settings.ts'
import { useTheme } from '../theme.ts'
import { rich, t } from '../language/index.ts'
import { LanguageSwitch } from '../shared/ui/LanguageSwitch.tsx'

export default function Settings() {
  const settings = useSettings()
  const { theme, followSystem, setTheme, setFollowSystem } = useTheme()
  const { standalone } = useInstall()
  const { connection } = useBot()
  const clearLog = useLogs((state) => state.clear)
  const [copies, setCopies] = useState<CopyInfo[] | null>(null)
  useEffect(() => {
    if (connection) void listCopies(connection.id).then(setCopies)
  }, [connection])
  const forget = async (markets: string[]) => {
    if (!connection) return
    for (const market of markets) await deleteCopy(connection.id, market)
    setCopies(await listCopies(connection.id))
  }
  const themeValue = followSystem ? 'system' : theme

  const askNotifications = async (on: boolean) => {
    if (!on) return void settings.change({ notifications: false })
    if (typeof Notification === 'undefined') return toast.error(t`Not available`, t`This browser has no notifications.`)
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (permission === 'granted') {
      await settings.change({ notifications: true })
      toast.success(t`Notifications on`, t`Trades and errors are announced while the app runs.`)
    } else toast.error(t`Notifications are blocked`, t`Allow them for this site in the browser’s settings.`)
  }

  const tradingview = (
    <a className="underline" href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">
      tradingview.com
    </a>
  )

  return (
    <>
      <ScreenHead kicker={t`Settings`} title={t`Settings.`} lead={t`Kept on this device.`} />
      <Section variant="alt" label={t`Install`}>
        <div className="g2">
          <div className="stack-sm">
            <h2 className="h2">{t`Install on this device`}</h2>
            <p className="label mute">{standalone ? t`Installed` : t`Not installed here`}</p>
          </div>
          <InstallHelp />
        </div>
      </Section>
      <Section label={t`Appearance and refresh`}>
        <div className="stack">
          <LanguageSwitch />
          <Segmented
            name="theme"
            legend={t`Theme`}
            value={themeValue}
            onChange={(value) => (value === 'system' ? setFollowSystem(true) : setTheme(value))}
            options={[
              { value: 'classic', label: t.as('theme')`Classic` },
              { value: 'light', label: t.as('theme')`Light` },
              { value: 'system', label: t`Follow the device` },
            ]}
            hint={t`The website’s two themes, shared with it. Following the device picks Light in light mode and Classic in dark mode.`}
          />
          <Segmented
            name="refresh"
            legend={t`Read the session every`}
            value={String(settings.refreshSeconds)}
            onChange={(value) => void settings.change({ refreshSeconds: Number(value) })}
            options={[2, 5, 10, 30, 60].map((n) => ({ value: String(n), label: t`${n} s` }))}
            hint={t`Only while the app is visible and online. Prices move only while something reads the session, so faster means fresher prices.`}
          />
        </div>
      </Section>
      <Section variant="alt" label={t`Notifications and security`}>
        <div className="stack">
          <label className="check">
            <input type="checkbox" checked={settings.notifications} onChange={(event) => void askNotifications(event.target.checked)} />
            {t`System notifications for trades, strategy errors and a lost broker, while the app runs`}
          </label>
          <p className="hint">{t`The bot has no push channel, so nothing arrives while the app is closed.`}</p>
          {connection?.quick ? (
            <LockTimer connection={connection} />
          ) : (
            <Segmented
              name="lock"
              legend={t`Lock after the app is in the background for`}
              value={String(settings.autoLockMinutes)}
              onChange={(value) => void settings.change({ autoLockMinutes: Number(value) })}
              options={[1, 15, 60, 480].map((n) => ({ value: String(n), label: n < 60 ? t`${n} min` : t`${n / 60} h` }))}
              hint={t`Keys sealed with a passphrase are then forgotten until you type it again.`}
            />
          )}
        </div>
      </Section>
      <Section label={t`Data on this device`}>
        <div className="stack">
          <p className="p">{t`This device remembers the last answers (to start offline), the ticks it saw, your saved backtests and what it asked the bot.`}</p>
          <div className="stack-sm">
            <h2 className="h3">{t`Candles for backtests`}</h2>
            <p className="hint">{t`Copied from the bot the first time you backtest a market, then brought up to date before each backtest. Clearing one costs a download the next time.`}</p>
            {copies?.length ? (
              <DataTable
                caption={t`Candle copies on this device`}
                rows={copies}
                rowKey={(copy) => copy.market}
                columns={[
                  { key: 'market', header: t`Market`, card: 'title', render: (copy) => copy.market },
                  { key: 'candles', header: t`Candles`, align: 'right', card: 'sub', render: (copy) => fmtCount(copy.count) },
                  { key: 'range', header: t`From → to (UTC)`, render: (copy) => `${fmtTime(copy.first)} → ${fmtTime(copy.newest)}` },
                  { key: 'size', header: t`Size`, align: 'right', render: (copy) => fmtBytes(copy.bytes) },
                  { key: 'updated', header: t`Updated`, render: (copy) => fmtRelative(copy.updatedAt) },
                ]}
                actions={(copy) => (
                  <Button compact variant="ghost" onClick={() => void forget([copy.market])}>
                    {t`Clear`}
                  </Button>
                )}
              />
            ) : (
              <p className="p mute">{copies ? t`None yet.` : connection ? t`Reading…` : t`Connect a bot to see them.`}</p>
            )}
          </div>
          <div className="btn-row">
            <Button
              variant="ghost"
              onClick={async () => {
                await db.delPrefixed('cache:')
                queryClient.clear()
                toast.info(t`Cleared`, t`Last answers are read again.`)
              }}
            >
              {t`Clear the last answers`}
            </Button>
            <Button variant="ghost" disabled={!connection} onClick={() => connection && clearLog(connection.id, 'ticks')}>
              {t`Clear the tick feed`}
            </Button>
            <Button variant="ghost" disabled={!connection} onClick={() => connection && clearLog(connection.id, 'activity')}>
              {t`Clear the activity log`}
            </Button>
            <Button variant="ghost" disabled={!copies?.length} onClick={() => void forget(copies?.map((copy) => copy.market) ?? [])}>
              {t`Clear every candle copy`}
            </Button>
            <Button
              variant="ghost"
              disabled={!connection}
              onClick={async () => {
                if (!connection) return
                await clearRuns(connection.id)
                toast.info(t`Cleared`, t`Saved backtests are gone from this device.`)
              }}
            >
              {t`Clear the saved backtests`}
            </Button>
          </div>
        </div>
      </Section>
      <Section variant="alt" label={t`About`}>
        <Callout label={`Beyond Bot ${__APP_VERSION__}`}>
          <p>{t`A web app for the Beyond Bot trading bot, in the design of the Beyondia website.`}</p>
          <p className="small">
            {rich()`Charts: TradingView Lightweight Charts™, copyright TradingView, Inc., ${tradingview} (Apache-2.0). Fonts: Archivo Black, IBM Plex and Montserrat (SIL Open Font License), served from this site.`}
          </p>
          <p className="small">
            <a className="underline" href="https://beyond-oraganization.github.io/Beyond-Website/techbot.html">
              {t`Beyond Bot on the Beyondia website`}
            </a>
          </p>
        </Callout>
      </Section>
    </>
  )
}
