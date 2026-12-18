import { afterEach, describe, expect, it, vi } from 'vitest'
import { waitForToken } from './githubAuth.ts'

const code = {
  deviceCode: 'd',
  userCode: 'ABCD-1234',
  verificationUri: 'https://github.com/login/device',
  interval: 5,
  expiresAt: Date.now() + 60_000,
}
const noWait = () => Promise.resolve()
const json = (body: object) => new Response(JSON.stringify(body), { status: 200 })

afterEach(() => vi.unstubAllGlobals())

describe('waitForToken', () => {
  it('keeps polling after a dropped connection and returns the token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ error: 'authorization_pending' }))
      .mockRejectedValueOnce(new Error('Connection aborted'))
      .mockResolvedValueOnce(json({ access_token: 'tok' }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(waitForToken(code, new AbortController().signal, noWait)).resolves.toBe('tok')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('stops when the owner cancels on GitHub', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: 'access_denied' })))
    await expect(waitForToken(code, new AbortController().signal, noWait)).rejects.toThrow(
      'cancelled on GitHub',
    )
  })
})
