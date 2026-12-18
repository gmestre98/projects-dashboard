import { useEffect, useState } from 'react'
import { Header, Label, Segmented } from '../components/ui.tsx'
import { registerDevice, saveBudget } from '../lib/api.ts'
import { enablePush, isNative } from '../lib/native.ts'
import {
  applyTheme,
  getTheme,
  getToken,
  setToken,
  tokenSource,
  type Theme,
} from '../lib/settings.ts'
import { Capacitor } from '@capacitor/core'
import { storageSince } from '../lib/settings.ts'
import { notes } from '../lib/diag.ts'
import { useStore } from '../lib/storeContext.ts'
import { SignIn } from './SignIn.tsx'

export function Settings() {
  const { snap, act, reconnect, error, api } = useStore()
  const [token, setTokenText] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const [pushStatus, setPushStatus] = useState<string | null>(null)
  const [theme, setTheme] = useState<Theme>(getTheme())
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    void getToken().then((t) => setHasToken(!!t))
  }, [])

  async function saveToken() {
    await setToken(token.trim() || null)
    setHasToken(!!token.trim())
    setTokenText('')
    await reconnect(token.trim() || null)
    if (token.trim()) location.hash = '#/'
  }

  async function signOut() {
    await setToken(null)
    setHasToken(false)
    await reconnect(null)
  }

  async function turnOnPush() {
    const r = await enablePush()
    if ('reason' in r) return setPushStatus(r.reason)
    const err = await act((api) => registerDevice(api, r.token))
    setPushStatus(err ?? 'Notifications are on for this phone.')
  }

  async function budget(slug: string, patch: { weeklyTokens?: number | null; paused?: boolean }) {
    const err = await act((api) => saveBudget(api, snap!, slug, patch))
    setMessage(err ?? 'Saved.')
  }

  return (
    <>
      <Header title="Settings" back="#/" />
      {message && <p className="callout callout--quiet">{message}</p>}

      <Label>GitHub</Label>
      {hasToken ? (
        <div className="card">
          <strong>Signed in</strong>
          <p className="meta">
            {error ? `GitHub refused the sign-in: ${error}` : 'Saved on this device.'}
          </p>
          <div className="field">
            <a className="btn-primary" href="#/">
              Open projects
            </a>
            <button type="button" className="pill" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </div>
      ) : (
        <>
          <SignIn
            onSignedIn={(t) => {
              setHasToken(true)
              void reconnect(t).then(() => (location.hash = '#/'))
            }}
          />
          <div className="card">
            <strong>Or use a personal access token</strong>
            <p className="meta">Needed to read and write your private inbox.</p>
            <div className="field">
              <input
                type="password"
                value={token}
                autoComplete="off"
                placeholder="github_pat_…"
                onChange={(e) => setTokenText(e.target.value)}
                aria-label="GitHub token"
              />
              <button type="button" className="pill" onClick={() => void saveToken()}>
                Save
              </button>
            </div>
          </div>
        </>
      )}

      <Label>Notifications</Label>
      <div className="card">
        <strong>Push notifications</strong>
        <p className="meta">
          {isNative()
            ? 'When an agent needs you, fails or ships.'
            : 'Notifications arrive in the Android app.'}
        </p>
        {isNative() && (
          <button type="button" className="pill" onClick={() => void turnOnPush()}>
            Turn on for this phone
          </button>
        )}
        {pushStatus && <p className="meta">{pushStatus}</p>}
      </div>

      <Label>Projects and weekly budgets</Label>
      {snap?.projects.map((p) => {
        const b = snap.budgets.projects?.[p.slug] ?? {}
        return (
          <div key={p.slug} className="card">
            <div className="row">
              <strong className="card-main">{p.name}</strong>
              <button
                type="button"
                className={`pill ${b.paused ? '' : 'pill--quiet'}`}
                onClick={() => void budget(p.slug, { paused: !b.paused })}
              >
                {b.paused ? 'Resume' : 'Pause'}
              </button>
            </div>
            <BudgetInput
              value={b.weeklyTokens ?? null}
              onSave={(v) => void budget(p.slug, { weeklyTokens: v })}
            />
          </div>
        )
      })}
      <p className="meta">
        Only you set budgets. A spent budget blocks new runs; it never stops a running agent.
      </p>

      <Label>Theme</Label>
      <Segmented<Theme>
        label="Theme"
        value={theme}
        onChange={(t) => {
          setTheme(t)
          applyTheme(t)
        }}
        options={[
          ['system', 'System'],
          ['light', 'Light'],
          ['dark', 'Dark'],
        ]}
      />
      <p className="meta">
        Version {__APP_VERSION__} · {Capacitor.isNativePlatform() ? 'Android app' : 'browser'} ·
        sign-in: {tokenSource} · storage since {storageSince()} · inbox:{' '}
        {api ? (error ? `error: ${error}` : 'connected') : 'none'}
      </p>
      <details className="meta">
        <summary>Diagnostics</summary>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>
          {notes().join('\n') || 'Nothing yet.'}
        </pre>
      </details>
    </>
  )
}

function BudgetInput({
  value,
  onSave,
}: {
  value: number | null
  onSave: (v: number | null) => void
}) {
  const [text, setText] = useState(value ? String(value / 1000) : '')
  return (
    <div className="field">
      <input
        inputMode="numeric"
        value={text}
        placeholder="No budget"
        onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ''))}
        aria-label="Weekly budget in thousands of tokens"
      />
      <span className="meta">k tokens / week</span>
      <button
        type="button"
        className="pill pill--quiet"
        onClick={() => onSave(text ? Number(text) * 1000 : null)}
      >
        Save
      </button>
    </div>
  )
}
