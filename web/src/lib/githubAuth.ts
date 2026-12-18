// "Sign in with GitHub" through GitHub's device flow: the app shows a short code, the
// owner approves it on github.com, and the app receives a token. No token to copy.
// GitHub's device-flow endpoints don't allow browser (CORS) calls, so this works in the
// Android app, where CapacitorHttp sends the requests natively.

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

export async function startSignIn(): Promise<DeviceCode> {
  const r = await post<{
    device_code: string
    user_code: string
    verification_uri: string
    interval: number
    expires_in: number
  }>('https://github.com/login/device/code', { client_id: GITHUB_CLIENT_ID, scope: 'repo' })
  return {
    deviceCode: r.device_code,
    userCode: r.user_code,
    verificationUri: r.verification_uri,
    interval: r.interval,
    expiresAt: Date.now() + r.expires_in * 1000,
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Waits until the owner approves the code; resolves with the access token. */
export async function waitForToken(code: DeviceCode, signal: AbortSignal): Promise<string> {
  let interval = code.interval
  while (!signal.aborted && Date.now() < code.expiresAt) {
    await sleep(interval * 1000)
    const r = await post<{ access_token?: string; error?: string }>(
      'https://github.com/login/oauth/access_token',
      {
        client_id: GITHUB_CLIENT_ID,
        device_code: code.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      },
    )
    if (r.access_token) return r.access_token
    if (r.error === 'slow_down') interval += 5
    else if (r.error === 'access_denied') throw new Error('Sign-in was cancelled on GitHub.')
    else if (r.error && r.error !== 'authorization_pending')
      throw new Error(`GitHub sign-in failed: ${r.error}`)
  }
  throw new Error(signal.aborted ? 'Sign-in cancelled.' : 'The code expired. Try again.')
}
