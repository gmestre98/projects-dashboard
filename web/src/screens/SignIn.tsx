import { useEffect, useRef, useState } from 'react'
import { canSignIn, startSignIn, waitForToken, type DeviceCode } from '../lib/githubAuth.ts'
import { openLink } from '../lib/native.ts'
import { setToken } from '../lib/settings.ts'

/** "Sign in with GitHub" card: shows the one-time code, then stores the token on approval. */
export function SignIn({ onSignedIn }: { onSignedIn: (token: string) => void }) {
  const [code, setCode] = useState<DeviceCode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => () => abort.current?.abort(), [])

  if (!canSignIn()) return null

  async function begin() {
    setError(null)
    try {
      const c = await startSignIn()
      setCode(c)
      abort.current = new AbortController()
      await navigator.clipboard?.writeText(c.userCode).catch(() => undefined)
      await openLink(c.verificationUri)
      const token = await waitForToken(c, abort.current.signal)
      await setToken(token)
      setCode(null)
      onSignedIn(token)
    } catch (e) {
      setCode(null)
      setError((e as Error).message)
    }
  }

  return (
    <div className="card">
      <strong>Sign in with GitHub</strong>
      {code ? (
        <>
          <p className="meta">Enter this code on GitHub (it's copied), then approve:</p>
          <p className="big-number" aria-live="polite">
            {code.userCode}
          </p>
          <button
            type="button"
            className="pill"
            onClick={() => void openLink(code.verificationUri)}
          >
            Open GitHub again
          </button>
        </>
      ) : (
        <>
          <p className="meta">
            Gives the app access to your private inbox. Nothing to copy or paste.
          </p>
          <button type="button" className="btn-primary" onClick={() => void begin()}>
            Sign in with GitHub
          </button>
        </>
      )}
      {error && <p className="callout">{error}</p>}
    </div>
  )
}
