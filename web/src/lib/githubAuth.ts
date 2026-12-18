// "Sign in with GitHub" through GitHub's device flow: the app shows a short code, the
// owner approves it on github.com, and the app receives a token. No token to copy.
// GitHub's device-flow endpoints don't allow browser (CORS) calls, so this works in the
// Android app, where CapacitorHttp sends the requests natively.

import { note } from './diag.ts'
import { isNative } from './native.ts'

/** Public client id of the "Projects dashboard" OAuth app (not a secret). */
export const GITHUB_CLIENT_ID: string = import.meta.env.VITE_GITHUB_CLIENT_ID ?? ''

export interface DeviceCode {
  deviceCode: string
  userCode: string
  verificationUri: string
  interval: number
  expiresAt: number
}

export const canSignIn = () => isNative() && GITHUB_CLIENT_ID !== ''

async function post<T>(url: string, body: Record<string, string>): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`GitHub sign-in failed (${res.status})`)
  return (await res.json()) as T
}

/** Retries a request that fails to connect: the phone's network is often waking up. */
async function withRetry<T>(fn: () => Promise<T>, wait: (ms: number) => Promise<void>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (e) {
      if (attempt >= 3 || /sign-in failed/.test((e as Error).message))
        throw new Error("Can't reach GitHub. Check the phone's connection and try again.", {
          cause: e,
        })
      await wait(1000 * (attempt + 1))
    }
  }
}

export async function startSignIn(
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<DeviceCode> {
  const r = await withRetry(
    () =>
      post<{
        device_code: string
        user_code: string
        verification_uri: string
        interval: number
        expires_in: number
      }>('https://github.com/login/device/code', { client_id: GITHUB_CLIENT_ID, scope: 'repo' }),
    wait,
  )
  return {
    deviceCode: r.device_code,
    userCode: r.user_code,
    verificationUri: r.verification_uri,
    interval: r.interval,
    expiresAt: Date.now() + r.expires_in * 1000,
  }
}

/** Waits `ms`, or less if the app comes back to the foreground (e.g. from the browser). */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      resolve()
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') done()
    }
    const timer = setTimeout(done, ms)
    document.addEventListener('visibilitychange', onVisible)
  })
}

/**
 * Waits until the owner approves the code; resolves with the access token. Network
 * errors are retried: Android often cuts the app's connections while GitHub is open
 * in the browser, and the code stays valid until it expires.
 */
export async function waitForToken(
  code: DeviceCode,
  signal: AbortSignal,
  wait: (ms: number) => Promise<void> = pause,
): Promise<string> {
  let interval = code.interval
  while (!signal.aborted && Date.now() < code.expiresAt) {
    await wait(interval * 1000)
    if (signal.aborted) break
    let r: { access_token?: string; error?: string }
    try {
      r = await post('https://github.com/login/oauth/access_token', {
        client_id: GITHUB_CLIENT_ID,
        device_code: code.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      })
    } catch (e) {
      note(`poll: ${(e as Error).message}`)
      continue
    }
    note(`poll: ${r.access_token ? 'token received' : (r.error ?? 'no answer')}`)
    if (r.access_token) return r.access_token
    if (r.error === 'slow_down') interval += 5
    else if (r.error === 'access_denied') throw new Error('Sign-in was cancelled on GitHub.')
    else if (r.error === 'expired_token') break
    else if (r.error && r.error !== 'authorization_pending')
      throw new Error(`GitHub sign-in failed: ${r.error}`)
  }
  throw new Error(signal.aborted ? 'Sign-in cancelled.' : 'The code expired. Try again.')
}

// The sign-in in progress is kept in the app's storage: Android often closes the app
// while GitHub is open in the browser, and the app must pick up the same code when it
// comes back instead of losing the approval.
const PENDING_KEY = 'pd.pendingSignIn'

export function savePending(code: DeviceCode | null) {
  try {
    if (code) localStorage.setItem(PENDING_KEY, JSON.stringify(code))
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    // storage unavailable: the sign-in only survives while the app stays open
  }
}

export function loadPending(now = Date.now()): DeviceCode | null {
  try {
    const code = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as DeviceCode | null
    if (code && code.expiresAt > now) return code
  } catch {
    // ignore a damaged entry
  }
  savePending(null)
  return null
}
