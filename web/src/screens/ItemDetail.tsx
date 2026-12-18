import { useEffect, useState } from 'react'
import { formatTokens, totalTokens, usageOf } from '../../../shared/usage.ts'
import { Dot, Header, Label, Prose } from '../components/ui.tsx'
import { approve, close, remove, run, schedule } from '../lib/api.ts'
import { ago, viewOf } from '../lib/model.ts'
import { openLink } from '../lib/native.ts'
import { useStore } from '../lib/storeContext.ts'

type Note = { id: number; body: string; created_at: string }

export function ItemDetail({ number, now }: { number: number; now: Date }) {
  const { snap, api, act } = useStore()
  const [notes, setNotes] = useState<Note[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [runAt, setRunAt] = useState<string | null>(null)
  const item = snap?.items.find((i) => i.number === number)

  useEffect(() => {
    let live = true
    api?.comments(number).then(
      (c) => live && setNotes(c),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [api, number, item?.updatedAt])

  if (!item)
    return (
      <Header
        title={`#${number}`}
        back="#/"
        sub={snap ? 'Not found in the last 31 days.' : 'Loading…'}
      />
    )
  const v = viewOf(item)
  const session = typeof item.marker.session === 'string' ? item.marker.session : null
  const tokens = totalTokens(usageOf(item))
  const back = item.project ? `#/p/${item.project}` : '#/'
  const doAct = async (fn: Parameters<typeof act>[0], after?: () => void) => {
    const err = await act(fn)
    setMessage(err)
    if (!err) after?.()
  }

  return (
    <>
      <Header
        title={item.title}
        back={back}
        sub={`#${item.number} · ${item.project ?? 'no project'}`}
      />
      <p className="status-line">
        <Dot tone={v.tone} /> {v.label} · updated {ago(item.updatedAt, now)}
        {tokens > 0 && ` · ${formatTokens(tokens)} tokens`}
      </p>
      {message && <p className="callout">{message}</p>}

      <div className="actions">
        {session && (
          <button
            type="button"
            className={`pill ${v.tone === 'needs' ? 'pill--needs' : ''}`}
            onClick={() => void openLink(session)}
          >
            Open session
          </button>
        )}
        {item.open && item.kind === 'prompt' && item.status === 'proposed' && (
          <button type="button" className="pill" onClick={() => doAct((a) => approve(a, item))}>
            Approve
          </button>
        )}
        {item.open &&
          item.kind === 'prompt' &&
          !item.running &&
          (!item.status || item.status === 'failed' || item.status === 'scheduled') && (
            <>
              <button type="button" className="pill" onClick={() => doAct((a) => run(a, item))}>
                Run now
              </button>
              <button
                type="button"
                className="pill pill--quiet"
                onClick={() => setRunAt(runAt === null ? (item.runAt ?? '') : null)}
              >
                Schedule
              </button>
            </>
          )}
        {item.open && (
          <button
            type="button"
            className="pill pill--quiet"
            onClick={() => doAct((a) => close(a, item))}
          >
            Close
          </button>
        )}
        <button
          type="button"
          className="pill pill--quiet"
          onClick={() =>
            window.confirm('Delete this issue and its comments for good? This cannot be undone.') &&
            doAct(
              (a) => remove(a, item),
              () => (location.hash = back),
            )
          }
        >
          Delete
        </button>
      </div>
      {runAt !== null && (
        <div className="field">
          <input
            value={runAt}
            placeholder="2026-12-19 08:00"
            onChange={(e) => setRunAt(e.target.value)}
            aria-label="Run at, Lisbon time"
          />
          <button
            type="button"
            className="pill"
            onClick={() =>
              doAct(
                (a) => schedule(a, item, runAt),
                () => setRunAt(null),
              )
            }
          >
            Save time
          </button>
        </div>
      )}

      {item.prompt && (
        <>
          <Label>{item.kind === 'summary' ? 'Summary' : 'Prompt'}</Label>
          <div className="card">
            <Prose text={item.prompt} />
          </div>
        </>
      )}
      {item.repeat && <p className="meta">Repeats: {item.repeat}</p>}

      {notes.length > 0 && <Label>Timeline</Label>}
      {notes.map((n) => (
        <article key={n.id} className="card note">
          <span className="meta">{ago(n.created_at, now)}</span>
          <Prose text={n.body} />
        </article>
      ))}
    </>
  )
}
