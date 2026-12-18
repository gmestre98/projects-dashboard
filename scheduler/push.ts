// Firebase Cloud Messaging from Node: service-account JWT → access token → message per phone.

import { createSign } from 'node:crypto'

interface ServiceAccount {
  client_email: string
  private_key: string
  project_id: string
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  )
  const signer = createSign('RSA-SHA256')
  signer.update(`${head}.${claims}`)
  const jwt = `${head}.${claims}.${b64url(signer.sign(sa.private_key))}`
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  })
  if (!res.ok) throw new Error(`token: ${res.status}`)
  return ((await res.json()) as { access_token: string }).access_token
}

export type PushFn = (title: string, body: string, kind: string, link?: string, issue?: number) => Promise<void>

/** Returns a push function to the given phones, or a no-op when Firebase isn't configured yet. */
export function makePush(rawServiceAccount: string | undefined, devices: string[]): PushFn {
  if (!rawServiceAccount || devices.length === 0) return async () => {}
  const json = rawServiceAccount.trim().startsWith('{') ? rawServiceAccount : Buffer.from(rawServiceAccount, 'base64').toString()
  const sa = JSON.parse(json) as ServiceAccount
  return async (title: string, body: string, kind: string, link = '', issue) => {
    const token = await accessToken(sa)
    for (const device of devices) {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: { token: device, notification: { title, body }, data: { kind, link, issue: issue ? String(issue) : '' }, android: { priority: 'high' } },
        }),
      })
      if (!res.ok) console.error(`push failed: ${res.status}`)
    }
  }
}

/** config/devices.json in the inbox: the phones that signed in to the app. */
export interface DevicesFile {
  devices: { token: string; updated: string }[]
}
