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
 * Subscribes this phone to the push topic the hooks send to. Tapping a push opens
 * the link it carries (the agent's session). Returns a readable status.
 */
export async function enablePush(topic: string): Promise<string> {
  if (!isNative()) return 'Push works in the Android app only.'
  const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
  const perm = await FirebaseMessaging.requestPermissions()
  if (perm.receive !== 'granted') return 'Notifications are blocked in Android settings.'
  await FirebaseMessaging.subscribeToTopic({ topic })
  await FirebaseMessaging.removeAllListeners()
  await FirebaseMessaging.addListener('notificationActionPerformed', (event) => {
    const link = (event.notification.data as { link?: string } | undefined)?.link
    if (link) void openLink(link)
  })
  return 'Notifications are on.'
}
