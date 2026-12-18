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

/** Where the sign-in was found on this open, for the diagnostics line in Settings. */
export let tokenSource: 'keystore' | 'app storage' | 'none' = 'none'

/**
 * Reads the saved GitHub token. In the app it is kept in the Android Keystore and in
 * the app's private storage, so the owner stays signed in even when the Keystore
 * can't be reached on an open.
 */
export async function getToken(): Promise<string | null> {
  const s = await secure()
  if (s) {
    try {
      const value = (await s.get({ key: TOKEN_KEY })).value
      if (value) {
        tokenSource = 'keystore'
        return value
      }
    } catch {
      // not in the Keystore: use the app's storage below
    }
  }
  const value = local(TOKEN_KEY)
  tokenSource = value ? 'app storage' : 'none'
  return value
}

export async function setToken(token: string | null): Promise<void> {
  setLocal(TOKEN_KEY, token)
  const s = await secure()
  if (!s) return
  try {
    if (token) await s.set({ key: TOKEN_KEY, value: token })
    else await s.remove({ key: TOKEN_KEY })
  } catch {
    // Keystore unavailable: the app's storage keeps the sign-in
  }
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

/** When this phone's app storage was first used: shows whether storage survives restarts. */
export function storageSince(now = new Date()): string {
  let since = local('pd.firstSeen')
  if (!since) {
    since = now.toISOString()
    setLocal('pd.firstSeen', since)
  }
  return new Date(since).toLocaleString('en-GB', {
    timeZone: 'Europe/Lisbon',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
