import { useState, type ReactNode } from 'react'
import { Icon } from '../components/Icon.tsx'
import { Button, Callout } from '../components/ui.tsx'
import { toast } from '../components/Toasts.tsx'
import { promptInstall, useInstall, type Platform } from './install.ts'
import { rich, t } from '../language/index.ts'

const Key = ({ children }: { children: ReactNode }) => <strong className="chip">{children}</strong>

function Steps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="checks">
      {steps.map((step, index) => (
        <li key={index}>
          <span>
            <span className="vh">{t`Step ${index + 1}`}: </span>
            {step}
          </span>
        </li>
      ))}
    </ol>
  )
}

const separateStorage = () => (
  <Callout label={t`Install first, then connect`}>
    <p>{t`An app on the Home Screen has its own storage, separate from Safari. Install it before you connect your bot, or connect again inside the installed app.`}</p>
  </Callout>
)

/** A button or menu entry as the browser or the phone names it, in the reader's language. */
const names = () => ({
  share: <Key><Icon name="share" /> {t`Share`}</Key>,
  addHome: <Key><Icon name="addsquare" /> {t`Add to Home Screen`}</Key>,
  add: <Key>{t`Add`}</Key>,
  webApp: <Key>{t`Open as Web App`}</Key>,
  dots: <Key>⋮</Key>,
})

/** The steps for this browser, drawn in the website's style. Exported for tests. */
export function stepsFor(platform: Platform): { intro: string; steps: ReactNode[]; note?: ReactNode; canInstall: boolean } {
  const { share, addHome, add, webApp, dots } = names()
  const step = (content: ReactNode) => <>{content}</>
  switch (platform) {
    case 'ios-safari':
      return {
        intro: t`iPhone and iPad install from the Share menu.`,
        steps: [
          step(rich()`Tap ${share} in Safari’s toolbar.`),
          step(rich()`Scroll down and tap ${addHome}.`),
          step(rich()`Keep ${webApp} on, then tap ${add}.`),
        ],
        note: separateStorage(),
        canInstall: true,
      }
    case 'ios-other':
      return {
        intro: t`iPhone and iPad install from the Share menu, in Safari or in this browser (iOS 16.4 and later).`,
        steps: [
          step(rich()`Tap ${share}: in Chrome it is in the address bar; in Edge and Firefox open the menu first.`),
          step(rich()`Tap ${addHome}.`),
          step(rich()`Tap ${add}.`),
        ],
        note: separateStorage(),
        canInstall: true,
      }
    case 'mac-safari':
      return {
        intro: t`Safari 17 and later add web apps to the Dock.`,
        steps: [step(rich()`Choose ${<Key>{t`File`}</Key>} → ${<Key>{t`Add to Dock…`}</Key>} (or Share → Add to Dock).`), step(rich()`Click ${add}. The app opens in its own window.`)],
        canInstall: true,
      }
    case 'android-firefox':
      return {
        intro: t`Firefox installs from its menu.`,
        steps: [step(rich()`Tap the menu ${dots}.`), step(rich()`Tap ${<Key><Icon name="install" /> {t`Install`}</Key>} (or Add app to Home screen).`)],
        canInstall: true,
      }
    case 'chromium':
      return {
        intro: t`Your browser can install the app. If its own dialog did not open, use its menu:`,
        steps: [
          step(rich()`On a computer: the ${<Key><Icon name="install" /> {t.as('icon')`install`}</Key>} icon at the right of the address bar, or the menu’s ${<Key>{t`Install Beyond Bot`}</Key>} item.`),
          step(rich()`On Android: the menu ${dots} → ${<Key>{t`Install app`}</Key>} (or Add to Home screen).`),
        ],
        canInstall: true,
      }
    case 'desktop-firefox':
      return {
        intro: t`Firefox on computers cannot install web apps yet: its web-app feature is experimental and Windows-only.`,
        steps: [step(rich()`Open this address in ${<Key>Chrome</Key>}, ${<Key>Edge</Key>} or ${<Key>Safari</Key>} and install it there.`)],
        canInstall: false,
      }
    case 'in-app':
      return {
        intro: t`This is another app’s built-in browser, which cannot install apps.`,
        steps: [step(t`Open this address in your browser: Chrome, Safari, Edge or Samsung Internet.`), step(t`Install it there.`)],
        canInstall: false,
      }
    default:
      return {
        intro: t`Open this address in Chrome, Edge or Safari to install it.`,
        steps: [step(t`Chrome and Edge install from the address bar or their menu; Safari from Share → Add to Home Screen (iPhone, iPad) or File → Add to Dock (Mac).`)],
        canInstall: false,
      }
  }
}

/** Install help: the browser's own dialog where there is one, otherwise the steps for this browser. */
export function InstallHelp() {
  const { platform, canPrompt, standalone } = useInstall()
  const [asking, setAsking] = useState(false)
  const help = stepsFor(platform)

  if (standalone) {
    return (
      <Callout label={t`Installed`}>
        <p>{t`You are using the installed app. To remove it, uninstall it like any other app on this device; first use “Forget this bot” in Connections to erase the stored key.`}</p>
      </Callout>
    )
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(location.href.split('#')[0] ?? location.href)
      toast.success(t`Link copied`, t`Paste it into your browser.`)
    } catch {
      toast.error(t`Could not copy`, location.href)
    }
  }

  return (
    <div className="stack">
      {canPrompt ? (
        <div className="stack-sm">
          <p className="p">{t`Install Beyond Bot to get its own icon and window, start it offline and update it in place.`}</p>
          <div className="btn-row">
            <Button
              icon="install"
              busy={asking}
              onClick={async () => {
                setAsking(true)
                const outcome = await promptInstall().finally(() => setAsking(false))
                if (outcome === 'dismissed') toast.info(t`Not installed`, t`You can install it later from Settings.`)
              }}
            >
              {t`Install Beyond Bot`}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="p">{help.intro}</p>
          <Steps steps={help.steps} />
          {help.note}
          {!help.canInstall ? (
            <div className="btn-row">
              <Button variant="ghost" icon="copy" onClick={copyLink}>
                {t`Copy link`}
              </Button>
            </div>
          ) : null}
        </>
      )}
      <p className="hint">{t`Installing the app does not install your bot’s certificate: each device still trusts it once (see Connect).`}</p>
    </div>
  )
}
