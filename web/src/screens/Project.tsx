import { useState } from 'react'
import type { Item } from '../../../shared/issues.ts'
import { lisbonDay, addDays } from '../../../shared/time.ts'
import { Dot, Empty, Header, Icon, Label, Prose, Segmented } from '../components/ui.tsx'
import { approve, close, pause, resume, run } from '../lib/api.ts'
import { ago, backlogOf, recurringOf, sessionsOf, summaryFor, viewOf } from '../lib/model.ts'
import { openLink } from '../lib/native.ts'
import { useStore } from '../lib/storeContext.ts'

type Tab = 'sessions' | 'backlog' | 'recurring'

export function ProjectScreen({
  slug,
  now,
  onNew,
}: {
  slug: string
  now: Date
  onNew: () => void
}) {
  const { snap, act } = useStore()
  const [tab, setTab] = useState<Tab>('sessions')
  const [dayOffset, setDayOffset] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  if (!snap) return <Header title={slug} back="#/" sub="Loading…" />
  const project = snap.projects.find((p) => p.slug === slug)
  const sessions = sessionsOf(snap.items, slug)
  const backlog = backlogOf(snap.items, slug)
  const recurring = recurringOf(snap.items, slug)
  const day = addDays(lisbonDay(now), -dayOffset)
  const summary = summaryFor(snap.items, slug, day)
  const doAct = async (fn: Parameters<typeof act>[0]) => setMessage(await act(fn))

  return (
    <>
      <Header
        title={project?.name ?? slug}
        back="#/"
        sub={`${sessions.filter((s) => s.open).length} open sessions · ${backlog.length} in backlog · ${recurring.length} recurring`}
      />
      {message && <p className="callout">{message}</p>}

      <section className="card today" aria-label="Daily summary">
        <div className="today-head">
          <button
            type="button"
            className="icon-btn"
            aria-label="Previous day"
            onClick={() => setDayOffset(dayOffset + 1)}
          >
            <Icon name="back" />
          </button>
          <strong>{dayOffset === 0 ? 'Today' : day}</strong>
          <button
            type="button"
            className="icon-btn"
            aria-label="Next day"
            disabled={dayOffset === 0}
            onClick={() => setDayOffset(dayOffset - 1)}
          >
            <Icon name="chevron" />
          </button>
        </div>
        {summary ? (
          <Prose text={summary.prompt} />
        ) : (
          <p className="meta">
            {dayOffset === 0 ? 'The summary arrives at 21:30.' : 'No summary for this day.'}
          </p>
        )}
      </section>

      <Segmented<Tab>
        label="Project view"
        value={tab}
        onChange={setTab}
        options={[
          ['sessions', 'Sessions'],
          ['backlog', `Backlog${backlog.length ? ` · ${backlog.length}` : ''}`],
          ['recurring', 'Recurring'],
        ]}
      />

      {tab === 'sessions' && (
        <>
          {sessions.length === 0 && <Empty>No sessions yet. Run a prompt from the backlog.</Empty>}
          <ul className="list">
            {sessions.map((s) => (
              <SessionRow key={s.number} item={s} now={now} />
            ))}
          </ul>
          {backlog.length > 0 && (
            <>
              <Label>Backlog · {backlog.length}</Label>
              {backlog.slice(0, 3).map((b) => (
                <BacklogCard
                  key={b.number}
                  item={b}
                  now={now}
                  onRun={() => doAct((api) => run(api, b))}
                  onApprove={() => doAct((api) => approve(api, b))}
                  onReject={() => doAct((api) => close(api, b))}
                />
              ))}
            </>
          )}
        </>
      )}

      {tab === 'backlog' && (
        <>
          {backlog.length === 0 && <Empty>The backlog is empty.</Empty>}
          {backlog.map((b) => (
            <BacklogCard
              key={b.number}
              item={b}
              now={now}
              onRun={() => doAct((api) => run(api, b))}
              onApprove={() => doAct((api) => approve(api, b))}
              onReject={() => doAct((api) => close(api, b))}
            />
          ))}
        </>
      )}

      {tab === 'recurring' && (
        <>
          {recurring.length === 0 && (
            <Empty>No recurring prompts. Use Repeat when you add a prompt.</Empty>
          )}
          {recurring.map((r) => (
            <article key={r.number} className="card row">
              <span className="card-main">
                <a href={`#/i/${r.number}`}>
                  <strong>{r.title}</strong>
                </a>
                <span className="meta">
                  {viewOf(r).label}
                  {r.marker.nextRun && r.status !== 'paused'
                    ? ` · next ${new Date(r.marker.nextRun).toLocaleString('en-GB', { timeZone: 'Europe/Lisbon', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                    : ''}
                </span>
              </span>
              {r.status === 'paused' ? (
                <button
                  type="button"
                  className="pill"
                  onClick={() => doAct((api) => resume(api, r))}
                >
                  Resume
                </button>
              ) : (
                <button
                  type="button"
                  className="pill pill--quiet"
                  onClick={() => doAct((api) => pause(api, r))}
                >
                  Pause
                </button>
              )}
            </article>
          ))}
        </>
      )}

      <button type="button" className="fab" onClick={onNew}>
        <Icon name="plus" /> New prompt
      </button>
    </>
  )
}

function SessionRow({ item, now }: { item: Item; now: Date }) {
  const v = viewOf(item)
  const link = typeof item.marker.session === 'string' ? item.marker.session : null
  return (
    <li className="list-row">
      <Dot tone={v.tone} />
      <a className="card-main" href={`#/i/${item.number}`}>
        <strong>{item.title}</strong>
        <span className="meta">
          {v.label} · {ago(item.closedAt ?? item.updatedAt, now)}
        </span>
      </a>
      {v.tone === 'needs' && link && (
        <button type="button" className="pill pill--needs" onClick={() => void openLink(link)}>
          Open
        </button>
      )}
      {v.tone === 'shipped' && (
        <a className="pill pill--ok" href={`#/i/${item.number}`}>
          Summary
        </a>
      )}
    </li>
  )
}

function BacklogCard({
  item,
  now,
  onRun,
  onApprove,
  onReject,
}: {
  item: Item
  now: Date
  onRun: () => void
  onApprove: () => void
  onReject: () => void
}) {
  const proposed = item.status === 'proposed'
  return (
    <article className={`card row ${proposed ? 'card--proposed' : ''}`}>
      <a className="card-main" href={`#/i/${item.number}`}>
        <strong>{item.title}</strong>
        <span className="meta">
          {proposed ? 'Proposed by an agent' : `Saved ${ago(item.createdAt, now)}`}
        </span>
      </a>
      {proposed ? (
        <span className="pill-pair">
          <button type="button" className="pill" onClick={onApprove}>
            Approve
          </button>
          <button type="button" className="pill pill--quiet" onClick={onReject}>
            Reject
          </button>
        </span>
      ) : (
        <button type="button" className="pill" onClick={onRun}>
          Run
        </button>
      )}
    </article>
  )
}
