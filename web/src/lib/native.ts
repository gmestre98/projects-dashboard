// Things that behave differently inside the Android app: opening links and push.

import { Capacitor } from '@capacitor/core'

export const isNative = () => Capacitor.isNativePlatform()

/** Opens a claude.ai session link: in the Android app this hands it to the Claude app. */
export async function openLink(url: string) {
  if (isNative()) {
    const { Browser } = await import('@capacitor/browser')
    await Browser.open({ url })
  } else {
    window.open(url, '_blank', 'noopener')
  }
}

/**
 * Asks for notification permission and returns this phone's push token, or a readable
 * reason why there is none. Tapping a push opens the link it carries (the agent's session).
 */
export async function enablePush(): Promise<{ token: string } | { reason: string }> {
  if (!isNative()) return { reason: 'Notifications work in the Android app.' }
  const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
  const perm = await FirebaseMessaging.requestPermissions()
  if (perm.receive !== 'granted')
    return { reason: 'Notifications are blocked in Android settings.' }
  const { token } = await FirebaseMessaging.getToken()
  await FirebaseMessaging.removeAllListeners()
  await FirebaseMessaging.addListener('notificationActionPerformed', (event) => {
    const link = (event.notification.data as { link?: string } | undefined)?.link
    if (link) void openLink(link)
  })
  return { token }
}
