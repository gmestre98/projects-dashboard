// Things that behave differently inside the Android app: opening links, push, back.

import { Capacitor } from '@capacitor/core'
import { sessionIn } from '../../../shared/issues.ts'

export const isNative = () => Capacitor.isNativePlatform()

/**
 * Opens a link. In the Android app a session goes to the Claude app: leaving the page makes
 * Android pick the app for the link (the browser without it). `Browser` never would, it
 * always opens a browser tab.
 */
export async function openLink(url: string) {
  if (isNative() && sessionIn(url)) {
    location.href = url
    return
  }
  if (isNative()) {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url })
  } else {
    window.open(url, '_blank', 'noopener')
  }
}

/** Where a tapped push leads: the agent's session, or the prompt inside the app. */
export function pushTarget(data: unknown): { link: string } | { hash: string } {
  const d = (data ?? {}) as { link?: string; issue?: string }
  if (d.link?.startsWith('https://claude.ai/')) return { link: d.link }
  return { hash: /^\d+$/.test(d.issue ?? '') ? `#/i/${d.issue}` : '#/' }
}

const PUSH_KEY = 'pd.push'

/** Notifications were turned on for this phone. */
export const pushOn = () => localStorage.getItem(PUSH_KEY) !== null

/** Wrapped in an object: a plugin returned from an async function never resolves (settings.ts). */
async function messaging() {
  return { fm: (await import('@capacitor-firebase/messaging')).FirebaseMessaging }
}

/** Runs at start, so a tap that opens the closed app is handled too. */
export async function listenForPushTaps() {
  if (!isNative()) return
  const { fm } = await messaging()
  await fm.addListener('notificationActionPerformed', (event) => {
    const t = pushTarget(event.notification.data)
    if ('link' in t) void openLink(t.link)
    else location.hash = t.hash
  })
}

/** Asks for notification permission and returns this phone's push token, or why there is none. */
export async function enablePush(): Promise<{ token: string } | { reason: string }> {
  if (!isNative()) return { reason: 'Notifications work in the Android app.' }
  const { fm } = await messaging()
  const perm = await fm.requestPermissions()
  if (perm.receive !== 'granted')
    return { reason: 'Notifications are blocked in Android settings.' }
  return { token: (await fm.getToken()).token }
}

export const rememberPush = (token: string | null) =>
  token ? localStorage.setItem(PUSH_KEY, token) : localStorage.removeItem(PUSH_KEY)

/** Android replaces push tokens now and then: the new one, when it has to be registered. */
export async function renewedPushToken(): Promise<string | null> {
  if (!isNative() || !pushOn()) return null
  const { fm } = await messaging()
  const { token } = await fm.getToken()
  return token !== localStorage.getItem(PUSH_KEY) ? token : null
}

/** Android's back button: `onBack` returns false when there is nowhere to go back to. */
export function listenForBack(onBack: () => boolean): () => void {
  if (!isNative()) return () => undefined
  const handle = import('@capacitor/app').then(({ App }) =>
    App.addListener('backButton', () => {
      if (!onBack()) void App.exitApp()
    }),
  )
  return () => void handle.then((h) => h.remove())
}
