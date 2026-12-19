import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()
let broken = false
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
// Like a real Capacitor plugin, it answers to any method name, `then` included.
const { asPlugin } = vi.hoisted(() => ({
  asPlugin: <T extends object>(impl: T): T =>
    new Proxy(impl, {
      get: (t, p) => (p in t ? t[p as keyof T] : () => new Promise(() => undefined)),
    }),
}))
vi.mock('capacitor-secure-storage-plugin', () => ({
  SecureStoragePlugin: asPlugin({
    set: async ({ key, value }: { key: string; value: string }) => {
      if (broken) throw new Error('Keystore unavailable')
      store.set(key, value)
    },
    get: async ({ key }: { key: string }) => {
      if (broken || !store.has(key)) throw new Error('Item with given key does not exist')
      return { value: store.get(key)! }
    },
    remove: async ({ key }: { key: string }) => void store.delete(key),
  }),
}))

const { getToken, setToken } = await import('./settings.ts')

beforeEach(() => {
  store.clear()
  localStorage.clear()
  broken = false
})

describe('saved sign-in', () => {
  it('keeps the token in the Keystore when it works', async () => {
    await setToken('tok')
    expect(await getToken()).toBe('tok')
  })

  it('stays signed in when the Keystore is lost between opens', async () => {
    await setToken('tok')
    store.clear()
    expect(await getToken()).toBe('tok')
  })

  it('stays signed in when the Keystore fails on this phone', async () => {
    broken = true
    await setToken('tok')
    expect(await getToken()).toBe('tok')
  })

  it('finds the sign-in in the Keystore when app storage was emptied by an update', async () => {
    await setToken('tok')
    await vi.waitFor(() => expect(store.get('pd.token')).toBe('tok'))
    localStorage.clear()
    expect(await getToken()).toBe('tok')
  })

  it('signs out everywhere', async () => {
    broken = true
    await setToken('tok')
    broken = false
    await setToken(null)
    expect(await getToken()).toBeNull()
  })
})

describe('a Keystore that never answers', () => {
  it('does not block reading or saving the sign-in', async () => {
    const plugin = (await import('capacitor-secure-storage-plugin')).SecureStoragePlugin
    const hang = () => new Promise<never>(() => undefined)
    const set = vi.spyOn(plugin, 'set').mockImplementation(hang)
    const get = vi.spyOn(plugin, 'get').mockImplementation(hang)
    await setToken('tok')
    expect(await getToken()).toBe('tok')
    localStorage.clear()
    vi.useFakeTimers()
    const read = getToken()
    await vi.advanceTimersByTimeAsync(2000)
    expect(await read).toBeNull()
    vi.useRealTimers()
    set.mockRestore()
    get.mockRestore()
  })
})
