import type { Item } from '../../../shared/issues.ts'
import { approve, close, run } from '../lib/api.ts'
import { waitingLine } from '../lib/model.ts'
import { useStore } from '../lib/storeContext.ts'

/** A prompt that has not started: what it waits for, and what the owner can do about it. */
export function BacklogCard({
  item,
  now,
  project,
  onResult,
}: {
  item: Item
  now: Date
  project?: string // shown where prompts of several projects are listed together
  onResult: (error: string | null) => void
}) {
  const { act } = useStore()
  const doAct = async (fn: Parameters<typeof act>[0]) => onResult(await act(fn))
  const proposed = item.status === 'proposed'
  const onItsWay = item.running || item.status === 'queued'
  return (
    <article className={`card row ${proposed ? 'card--proposed' : ''}`}>
      <a className="card-main" href={`#/i/${item.number}`}>
        <strong>{item.title}</strong>
        <span className="meta">
          {project && `${project} · `}
          {waitingLine(item, now)}
        </span>
      </a>
      {proposed && (
        <span className="pill-pair">
          <button type="button" className="pill" onClick={() => doAct((api) => approve(api, item))}>
            Approve
          </button>
          <button
            type="button"
            className="pill pill--quiet"
            onClick={() => doAct((api) => close(api, item))}
          >
            Reject
          </button>
        </span>
      )}
      {!proposed && !onItsWay && (
        <button type="button" className="pill" onClick={() => doAct((api) => run(api, item))}>
          Run
        </button>
      )}
    </article>
  )
}
