// Device settings. The GitHub token goes to Android Keystore in the app, and to
// localStorage only in a browser.

import { Capacitor } from '@capacitor/core'

export type Theme = 'system' | 'light' | 'dark'

const TOKEN_KEY = 'pd.token'
const THEME_KEY = 'pd.theme'

function local(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function setLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // storage unavailable: settings last for this visit only
  }
}

async function secure() {
  if (!Capacitor.isNativePlatform()) return null
  const mod = await import('capacitor-secure-storage-plugin')
  return mod.SecureStoragePlugin
}

/**
 * Reads the saved GitHub token. In the app it lives in the Android Keystore; if the
 * Keystore can't be used on this phone, it falls back to the app's private storage
 * so the owner stays signed in either way.
 */
export async function getToken(): Promise<string | null> {
  const s = await secure()
  if (s) {
    try {
      const value = (await s.get({ key: TOKEN_KEY })).value
      if (value) return value
    } catch {
      // not in the Keystore: try the fallback below
    }
  }
  return local(TOKEN_KEY)
}

export async function setToken(token: string | null): Promise<void> {
  const s = await secure()
  if (!s) return setLocal(TOKEN_KEY, token)
  if (!token) {
    await s.remove({ key: TOKEN_KEY }).catch(() => undefined)
    return setLocal(TOKEN_KEY, null)
  }
  try {
    await s.set({ key: TOKEN_KEY, value: token })
    if ((await s.get({ key: TOKEN_KEY })).value === token) return setLocal(TOKEN_KEY, null)
  } catch {
    // Keystore unavailable: use the fallback
  }
  setLocal(TOKEN_KEY, token)
}

export function getTheme(): Theme {
  const t = local(THEME_KEY)
  return t === 'light' || t === 'dark' ? t : 'system'
}

export function applyTheme(theme: Theme) {
  setLocal(THEME_KEY, theme === 'system' ? null : theme)
  if (theme === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', theme)
}
