import { useState } from 'react'
import type { Item } from '../../../shared/issues.ts'
import { totalTokens, formatTokens, usageOf } from '../../../shared/usage.ts'
import { lisbonDay } from '../../../shared/time.ts'
import { BacklogCard } from '../components/BacklogCard.tsx'
import { Dot, Empty, Header, Icon, Label } from '../components/ui.tsx'
import { backlogOf, counts, countsLine, needsYou, topTone } from '../lib/model.ts'
import { isNative, openLink, pushOn } from '../lib/native.ts'
import type { Update } from '../lib/update.ts'
import { useStore } from '../lib/storeContext.ts'

export function Home({
  now,
  onNew,
  update,
}: {
  now: Date
  onNew: () => void
  update?: Update | null
}) {
  const { snap, refreshing, refresh, error } = useStore()
  const [message, setMessage] = useState<string | null>(null)
  if (!snap) return <Header title="Projects" sub={error ?? 'Loading…'} actions={<SettingsLink />} />
  const today = lisbonDay(now)
  const tokensToday = snap.items.reduce((n, i) => n + totalTokens(usageOf(i), today, today), 0)
  const projects = snap.projects.filter((p) => !snap.budgets.projects?.[p.slug]?.off)
  const shown = (i: Item) => !snap.budgets.projects?.[i.project ?? '']?.off
  const waiting = needsYou(snap.items).filter(shown)
  const backlog = backlogOf(snap.items).filter(shown)
  const name = (slug: string | null) =>
    snap.projects.find((p) => p.slug === slug)?.name ?? slug ?? 'unknown'

  return (
    <>
      <Header
        title="Projects"
        sub={`Today ${formatTokens(tokensToday)} tokens · ${projects.length} projects`}
        actions={
          <>
            <a className="icon-btn" href="#/usage" aria-label="Usage">
              <Icon name="chart" />
            </a>
            <button
              type="button"
              className="icon-btn"
              aria-label="Refresh"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              <Icon name="refresh" />
            </button>
            <SettingsLink />
          </>
        }
      />
      {error && <p className="callout">Couldn't refresh: {error}</p>}

      {message && <p className="callout">{message}</p>}

      {update && (
        <article className="card row card--info">
          <span className="card-main">
            <strong>Update available</strong>
            <span className="meta">
              Build {update.build}. Download it, then open it to install.
            </span>
          </span>
          <button type="button" className="pill" onClick={() => void openLink(update.url)}>
            Download
          </button>
        </article>
      )}
      {isNative() && !pushOn() && (
        <a className="card row card--info" href="#/settings">
          <span className="card-main">
            <strong>Turn on notifications</strong>
            <span className="meta">Know when an agent needs you, fails or ships.</span>
          </span>
          <Icon name="chevron" />
        </a>
      )}

      <Label>Needs you · {waiting.length}</Label>
      {waiting.length === 0 && <Empty>Nothing is waiting on you.</Empty>}
      {waiting.map((i) => (
        <article key={i.number} className="card card--needs">
          <a className="card-main" href={`#/i/${i.number}`}>
            <strong>
              {name(i.project)} · #{i.number}
            </strong>
            <span className="meta">{i.status === 'failed' ? `Failed: ${i.title}` : i.title}</span>
          </a>
          {typeof i.marker.session === 'string' && (
            <button
              type="button"
              className="pill pill--needs"
              onClick={() => void openLink(i.marker.session as string)}
            >
              Open in Claude
            </button>
          )}
        </article>
      ))}

      <Label>Projects</Label>
      {projects.map((p) => {
        const c = counts(snap.items, p.slug, now)
        return (
          <a key={p.slug} className="card row" href={`#/p/${p.slug}`}>
            <Dot tone={topTone(c)} />
            <span className="card-main">
              <strong>{p.name}</strong>
              <span className="meta">{countsLine(c)}</span>
            </span>
            <Icon name="chevron" />
          </a>
        )
      })}

      {backlog.length > 0 && <Label>Backlog · {backlog.length}</Label>}
      {backlog.map((i) => (
        <BacklogCard
          key={i.number}
          item={i}
          now={now}
          project={name(i.project)}
          onResult={setMessage}
        />
      ))}

      <button type="button" className="fab" onClick={onNew}>
        <Icon name="plus" /> New prompt
      </button>
    </>
  )
}

function SettingsLink() {
  return (
    <a className="icon-btn" href="#/settings" aria-label="Settings">
      <Icon name="settings" />
    </a>
  )
}
