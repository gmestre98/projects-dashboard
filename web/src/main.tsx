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
import { listenForPushTaps } from './lib/native.ts'
import { registerSW } from 'virtual:pwa-register'
import { Capacitor } from '@capacitor/core'

applyTheme(getTheme())
void listenForPushTaps()

// The Android app carries its own screens, so the service worker (offline, updates) is
// only for the browser version. Older app versions loaded this site and may still have one.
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
