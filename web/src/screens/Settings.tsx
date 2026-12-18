import { useEffect, useState } from 'react'
import { Header, Label, Segmented } from '../components/ui.tsx'
import { saveBudget } from '../lib/api.ts'
import { enablePush, isNative } from '../lib/native.ts'
import {
  applyTheme,
  getPushTopic,
  getTheme,
  getToken,
  setPushTopic,
  setToken,
  type Theme,
} from '../lib/settings.ts'
import { useStore } from '../lib/storeContext.ts'
import { SignIn } from './SignIn.tsx'

export function Settings() {
  const { snap, act, reconnect, error } = useStore()
  const [token, setTokenText] = useState('')
  const [hasToken, setHasToken] = useState(false)
  const [topic, setTopic] = useState(getPushTopic() ?? '')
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
    await reconnect()
  }

  async function savePush() {
    setPushTopic(topic.trim() || null)
    setPushStatus(topic.trim() ? await enablePush(topic.trim()) : 'Push topic removed.')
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
      <SignIn
        onSignedIn={() => {
          setHasToken(true)
          void reconnect()
        }}
      />
      <div className="card">
        <strong>{hasToken ? 'Signed in' : 'Or use a personal access token'}</strong>
        <p className="meta">
          {hasToken
            ? error
              ? `Saved, but GitHub refused it: ${error}`
              : 'Saved on this device.'
            : 'Needed to read and write your private inbox.'}
        </p>
        <div className="field">
          <input
            type="password"
            value={token}
            autoComplete="off"
            placeholder={hasToken ? 'Paste a new token to replace it' : 'github_pat_…'}
            onChange={(e) => setTokenText(e.target.value)}
            aria-label="GitHub token"
          />
          <button type="button" className="pill" onClick={() => void saveToken()}>
            {hasToken ? 'Replace' : 'Save'}
          </button>
        </div>
      </div>

      <Label>Notifications</Label>
      <div className="card">
        <strong>Push topic</strong>
        <p className="meta">
          The secret topic name the agents send to.{' '}
          {isNative() ? '' : 'Pushes arrive in the Android app.'}
        </p>
        <div className="field">
          <input
            value={topic}
            autoComplete="off"
            onChange={(e) => setTopic(e.target.value)}
            aria-label="Push topic"
          />
          <button type="button" className="pill" onClick={() => void savePush()}>
            Save
          </button>
        </div>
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
