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

applyTheme(getTheme())

// Updates: the new version replaces the old one as soon as it is downloaded, and the
// app checks for one every time it comes back to the foreground.
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) return
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void registration.update()
    })
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
)
