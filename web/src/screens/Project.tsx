import { useState } from 'react'
import type { Item } from '../../../shared/issues.ts'
import { lisbonDay, addDays } from '../../../shared/time.ts'
import { BacklogCard } from '../components/BacklogCard.tsx'
import { Dot, Empty, Header, Icon, Label, Prose, Segmented } from '../components/ui.tsx'
import { pause, resume } from '../lib/api.ts'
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

  const finished = sessions.filter((s) => !s.open)
  const backlogCards = backlog.map((b) => (
    <BacklogCard key={b.number} item={b} now={now} onResult={setMessage} />
  ))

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
          {sessions.length === 0 && backlog.length === 0 && (
            <Empty>No sessions yet. Add a prompt to start one.</Empty>
          )}
          <SessionList items={sessions.filter((s) => s.open)} now={now} />
          {backlog.length > 0 && (
            <>
              <Label>Backlog · {backlog.length}</Label>
              {backlogCards}
            </>
          )}
          {finished.length > 0 && (
            <>
              <Label>Finished</Label>
              <SessionList items={finished} now={now} />
            </>
          )}
        </>
      )}

      {tab === 'backlog' && (
        <>
          {backlog.length === 0 && <Empty>The backlog is empty.</Empty>}
          {backlogCards}
        </>
      )}

      {tab === 'recurring' && (
        <>
          {recurring.length === 0 && (
            <Empty>No recurring prompts. Use Repeat when you add a prompt.</Empty>
          )}
          {recurring.map((r) => {
            const last = snap.items.find((i) => i.number === r.marker.lastRun)
            return (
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
                  {last && (
                    <a className="meta last-run" href={`#/i/${last.number}`}>
                      <Dot tone={viewOf(last).tone} /> Last run: {viewOf(last).label} ·{' '}
                      {ago(last.closedAt ?? last.updatedAt, now)}
                    </a>
                  )}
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
            )
          })}
        </>
      )}

      <button type="button" className="fab" onClick={onNew}>
        <Icon name="plus" /> New prompt
      </button>
    </>
  )
}

function SessionList({ items, now }: { items: Item[]; now: Date }) {
  if (items.length === 0) return null
  return (
    <ul className="list">
      {items.map((s) => (
        <SessionRow key={s.number} item={s} now={now} />
      ))}
    </ul>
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
      {item.open && link && (
        <button
          type="button"
          className={`pill ${v.tone === 'needs' ? 'pill--needs' : ''}`}
          onClick={() => void openLink(link)}
        >
          Open in Claude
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
