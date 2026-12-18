import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/newsreader'
import '@fontsource-variable/public-sans'
import '@fontsource/ibm-plex-mono/400.css'
import './design/tokens.css'
import './styles.css'
import { App } from './App.tsx'
import { StoreProvider } from './lib/store.tsx'
import { applyTheme, getPushTopic, getTheme } from './lib/settings.ts'
import { enablePush, isNative } from './lib/native.ts'

applyTheme(getTheme())
const topic = getPushTopic()
if (isNative() && topic) void enablePush(topic)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
)
