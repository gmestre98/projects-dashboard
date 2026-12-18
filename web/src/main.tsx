import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/newsreader'
import '@fontsource-variable/public-sans'
import '@fontsource/ibm-plex-mono/400.css'
import './design/tokens.css'
import './styles.css'
import { App } from './App.tsx'
import { StoreProvider } from './lib/store.tsx'
import { applyTheme, getTheme } from './lib/settings.ts'
import { registerSW } from 'virtual:pwa-register'
import { Capacitor } from '@capacitor/core'

applyTheme(getTheme())

// Inside the Android app the page must come straight from the network: a page served
// by a service worker doesn't get the app's native bridge (saved sign-in, push). The
// app loads the latest version on every open anyway, so the worker is only for the
// browser version, where it checks for updates whenever the page comes back.
const inAndroidApp = Capacitor.isNativePlatform() || /; wv\)/.test(navigator.userAgent)
if (inAndroidApp) {
  void navigator.serviceWorker?.getRegistrations().then(async (regs) => {
    await Promise.all(regs.map((r) => r.unregister()))
    if (regs.length && navigator.serviceWorker.controller) location.reload()
  })
} else {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      if (!registration) return
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void registration.update()
      })
    },
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
)
