// Device settings. The GitHub token goes to Android Keystore in the app, and to
// localStorage only in a browser.

import { Capacitor } from '@capacitor/core'
import { note } from './diag.ts'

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

/** The Keystore plugin can hang on some phones: never wait on it for more than this. */
const KEYSTORE_MS = 1500

function timeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('no answer')), KEYSTORE_MS)),
  ])
}

/**
 * Reads the saved GitHub token: first from the app's private storage, which is instant,
 * then from the Android Keystore copy. A Keystore that doesn't answer never blocks
 * the app.
 */
export async function getToken(): Promise<string | null> {
  const saved = local(TOKEN_KEY)
  if (saved) {
    tokenSource = 'app storage'
    return saved
  }
  const s = await secure()
  if (s) {
    try {
      const value = (await timeout(s.get({ key: TOKEN_KEY }))).value
      if (value) {
        tokenSource = 'keystore'
        setLocal(TOKEN_KEY, value)
        return value
      }
    } catch (e) {
      note(`keystore read: ${(e as Error).message}`)
    }
  }
  tokenSource = 'none'
  note('sign-in found: none')
  return null
}

/** Saves the token in the app's storage at once, and in the Keystore in the background. */
export async function setToken(token: string | null): Promise<void> {
  setLocal(TOKEN_KEY, token)
  tokenSource = token ? 'app storage' : 'none'
  note(token ? `sign-in saved (app storage ${local(TOKEN_KEY) ? 'ok' : 'FAILED'})` : 'signed out')
  const s = await secure()
  if (!s) return
  const write = token ? s.set({ key: TOKEN_KEY, value: token }) : s.remove({ key: TOKEN_KEY })
  void timeout(write).then(
    () => token && note('sign-in saved (keystore ok)'),
    (e: Error) => note(`keystore write: ${e.message}`),
  )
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
