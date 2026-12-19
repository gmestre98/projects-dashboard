import { expect, it, vi } from 'vitest'

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
// Like a real Capacitor plugin, it answers to any method name, `then` included.
vi.mock('@capacitor-firebase/messaging', () => ({
  FirebaseMessaging: new Proxy(
    {
      requestPermissions: async () => ({ receive: 'granted' }),
      getToken: async () => ({ token: 'phone' }),
    },
    {
      get: (t, p) => (p in t ? t[p as keyof typeof t] : () => new Promise(() => undefined)),
    },
  ),
}))

const { enablePush, rememberPush, renewedPushToken } = await import('./native.ts')

it('turns on push with the real shape of the plugin', async () => {
  expect(await enablePush()).toEqual({ token: 'phone' })
})

it('sees that Android replaced the push token', async () => {
  rememberPush('old')
  expect(await renewedPushToken()).toBe('phone')
  rememberPush('phone')
  expect(await renewedPushToken()).toBeNull()
})
