import { useEffect, useState } from 'react'
import { sessionIn, type Item } from '../../../shared/issues.ts'
import { formatTokens, totalTokens, usageOf } from '../../../shared/usage.ts'
import { Dot, Header, Label, Prose } from '../components/ui.tsx'
import { approve, close, remove, run } from '../lib/api.ts'
import { ago, viewOf } from '../lib/model.ts'
import { openLink } from '../lib/native.ts'
import { useStore } from '../lib/storeContext.ts'

type Note = { id: number; body: string; created_at: string }

export function ItemDetail({
  number,
  now,
  onEdit,
}: {
  number: number
  now: Date
  onEdit: (item: Item) => void
}) {
  const { snap, api, act } = useStore()
  const [notes, setNotes] = useState<Note[]>([])
  const [message, setMessage] = useState<string | null>(null)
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
  const session =
    item.marker.session ?? sessionIn(notes.findLast((n) => n.body.startsWith('Started: '))?.body)
  const tokens = totalTokens(usageOf(item))
  const editable =
    item.open &&
    !item.running &&
    (item.kind === 'recurring' ||
      (item.kind === 'prompt' &&
        (!item.status || ['queued', 'scheduled', 'failed'].includes(item.status))))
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

      {session && (
        <>
          <button type="button" className="btn-primary" onClick={() => void openLink(session)}>
            Open in Claude
          </button>
          <p className="meta">See the agent's work, answer it or send it a message.</p>
        </>
      )}

      <div className="actions">
        {item.open && item.kind === 'prompt' && item.status === 'proposed' && (
          <button type="button" className="pill" onClick={() => doAct((a) => approve(a, item))}>
            Approve
          </button>
        )}
        {item.open &&
          item.kind === 'prompt' &&
          !item.running &&
          (!item.status || item.status === 'failed' || item.status === 'scheduled') && (
            <button type="button" className="pill" onClick={() => doAct((a) => run(a, item))}>
              Run now
            </button>
          )}
        {editable && (
          <button type="button" className="pill pill--quiet" onClick={() => onEdit(item)}>
            Edit
          </button>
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
