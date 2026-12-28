import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/fonts.css'
import './styles/base.css'
import './styles/app.css'
import './styles/kit.css'
import { App } from './App.tsx'
import { toast } from './components/Toasts.tsx'
import { comeBack } from './auth/lock.ts'
import { startInstallWatch } from './install/install.ts'
import { startIn, t } from './language/index.ts'
import { pick } from './language/pick.ts'
import { useConnections } from './state/connections.ts'
import { persistStorage } from './state/db.ts'
import { useSettings } from './state/settings.ts'
import { watchSystemTheme } from './theme.ts'

// Inside another page's frame the app would not be what it seems: show nothing there.
if (window.top !== window.self) {
  void startIn(pick()).then(() => {
    document.body.textContent = t`Beyond Bot cannot run inside a frame.`
  })
} else {
  startInstallWatch(() => toast.success(t`Installed`, t`Open Beyond Bot from your home screen or app list.`))
  watchSystemTheme()
  // The settings first: they say for how long the app may be left alone, and one left longer opens locked. A page that starts
  // in the background has not been come back to yet (app/Shell.tsx does it when it is).
  void useSettings.getState().load().then(() => useConnections.getState().load(() => (document.visibilityState === 'visible' ? comeBack() : undefined)))
  void persistStorage()
  // The words first, so that nothing is drawn in English and then again in another language.
  void startIn(pick()).then(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
}
