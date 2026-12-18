import { useCallback, useEffect, useRef, useState } from 'react'
import {
  canSignIn,
  checkNow,
  loadPending,
  savePending,
  startSignIn,
  waitForToken,
  type DeviceCode,
} from '../lib/githubAuth.ts'
import { note } from '../lib/diag.ts'
import { openLink } from '../lib/native.ts'
import { setToken } from '../lib/settings.ts'

/** "Sign in with GitHub" card: shows the one-time code, then stores the token on approval. */
export function SignIn({ onSignedIn }: { onSignedIn: (token: string) => void }) {
  const [code, setCode] = useState<DeviceCode | null>(() => (canSignIn() ? loadPending() : null))
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  const signedIn = useRef(onSignedIn)
  useEffect(() => {
    signedIn.current = onSignedIn
  }, [onSignedIn])

  const finish = useCallback(async (c: DeviceCode) => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setCode(c)
    try {
      const token = await waitForToken(c, ctrl.signal)
      savePending(null)
      await setToken(token)
      setCode(null)
      signedIn.current(token)
    } catch (e) {
      note(`sign-in stopped: ${(e as Error).message}`)
      if (ctrl.signal.aborted) return
      savePending(null)
      setCode(null)
      setError((e as Error).message)
    }
  }, [])

  // Picks up a sign-in that was in progress when Android closed the app.
  useEffect(() => {
    // A code can be used once: drop it if the app already holds a sign-in.
    const pending = localStorage.getItem('pd.token') ? (savePending(null), null) : loadPending()
    if (pending) note('resuming sign-in after the app restarted')
    if (pending && canSignIn()) void Promise.resolve(pending).then(finish)
    return () => abort.current?.abort()
  }, [finish])

  if (!canSignIn()) return null

  async function begin() {
    setError(null)
    try {
      const c = await startSignIn()
      note('sign-in started')
      savePending(c)
      setCode(c)
      await navigator.clipboard?.writeText(c.userCode).catch(() => undefined)
      void finish(c)
      await openLink(c.verificationUri)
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
          <button type="button" className="btn-primary" onClick={checkNow}>
            I've approved it
          </button>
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
