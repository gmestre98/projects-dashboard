import { useState } from 'react'
import { addDays, lisbonDay, weekStart } from '../../../shared/time.ts'
import { byDay, formatTokens, projectTokens } from '../../../shared/usage.ts'
import { Dot, Header, Label, Segmented } from '../components/ui.tsx'
import { activity } from '../lib/model.ts'
import { openLink } from '../lib/native.ts'
import { useStore } from '../lib/storeContext.ts'

const color = (i: number) => `var(--project-${(i % 6) + 1})`
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function Usage({ now }: { now: Date }) {
  const { snap } = useStore()
  const [range, setRange] = useState<'7' | '30'>('7')
  if (!snap) return <Header title="Usage" back="#/" sub="Loading…" />
  const span = Number(range)
  const today = lisbonDay(now)
  const from = addDays(today, -(span - 1))
  const days = Array.from({ length: span }, (_, i) => addDays(from, i))
  const totals = byDay(snap.items, from, today)
  const sum = days.reduce((n, d) => n + (totals.get(d)?.tokens ?? 0), 0)
  const usd = days.reduce((n, d) => n + (totals.get(d)?.usd ?? 0), 0)
  const max = Math.max(1, ...days.map((d) => totals.get(d)?.tokens ?? 0))
  const week = weekStart(now)

  const W = 320
  const H = 150
  const gap = span > 10 ? 2 : 10
  const bw = (W - gap * (span - 1)) / span

  return (
    <>
      <Header title="Usage" back="#/" />
      <Segmented
        label="Range"
        value={range}
        onChange={setRange}
        options={[
          ['7', '7 days'],
          ['30', '30 days'],
        ]}
      />
      <p className="big-number">{formatTokens(sum)} tokens</p>
      <p className="meta">
        About USD {usd.toFixed(2)} at API prices, an estimate only · last {span} days
      </p>

      <figure className="chart">
        <svg
          viewBox={`0 0 ${W} ${H + 20}`}
          role="img"
          aria-label={`Tokens per day, stacked by project, last ${span} days`}
        >
          {days.map((d, i) => {
            const row = totals.get(d)
            let y = H
            return (
              <g key={d}>
                {snap.projects.map((p, pi) => {
                  const v = row?.byProject[p.slug] ?? 0
                  const h = (v / max) * (H - 4)
                  y -= h
                  return v > 0 ? (
                    <rect
                      key={p.slug}
                      x={i * (bw + gap)}
                      y={y}
                      width={bw}
                      height={h}
                      fill={color(pi)}
                    />
                  ) : null
                })}
                {(span <= 10 || i % 5 === 4) && (
                  <text x={i * (bw + gap) + bw / 2} y={H + 15} textAnchor="middle" className="axis">
                    {span <= 10 ? WEEKDAY[new Date(`${d}T12:00:00Z`).getUTCDay()] : d.slice(8)}
                  </text>
                )}
              </g>
            )
          })}
          <line x1="0" x2={W} y1={H} y2={H} className="baseline" />
        </svg>
      </figure>

      <Label>This week, against budget</Label>
      {snap.projects.map((p, i) => {
        const used = projectTokens(snap.items, p.slug, week)
        const limit = snap.budgets.projects?.[p.slug]?.weeklyTokens ?? null
        const pct = limit ? Math.min(1, used / limit) : 0
        return (
          <div key={p.slug} className="budget-row">
            <div className="row">
              <Dot color={color(i)} />
              <strong className="card-main">{p.name}</strong>
              <span className="meta">
                {formatTokens(used)}
                {limit
                  ? ` · ${Math.round((used / limit) * 100)}% of ${formatTokens(limit)}`
                  : ' · no budget'}
              </span>
            </div>
            {limit && (
              <div className="bar" aria-hidden="true">
                <span
                  style={{
                    width: `${pct * 100}%`,
                    background: pct >= 1 ? 'var(--warn)' : color(i),
                  }}
                />
              </div>
            )}
          </div>
        )
      })}
      <Label>Runs and shipped, last {span} days</Label>
      {snap.projects.map((p, i) => {
        const a = activity(snap.items, p.slug, from, today)
        const t = activity(snap.items, p.slug, today, today)
        return (
          <div key={p.slug} className="budget-row row">
            <Dot color={color(i)} />
            <strong className="card-main">{p.name}</strong>
            <span className="meta counts">
              {a.runs} {a.runs === 1 ? 'run' : 'runs'} · {a.shipped} shipped
              <br />
              today {t.runs} · {t.shipped} shipped
            </span>
          </div>
        )
      })}
      <p className="meta">Weekly budgets reset on Monday. Set them in Settings.</p>
      <button
        type="button"
        className="link"
        onClick={() => void openLink('https://claude.ai/settings/usage')}
      >
        Plan limits: open claude.ai usage
      </button>
    </>
  )
}
