import { useMemo, useState } from 'react'
import { nextRun } from '../../../shared/recurrence.ts'
import { formatLisbon, parseLisbon } from '../../../shared/time.ts'
import { Label, Segmented, Sheet } from '../components/ui.tsx'
import { createPrompt, type Mode } from '../lib/api.ts'
import { useStore } from '../lib/storeContext.ts'

const DRAFT_KEY = 'pd.draft'

const REPEATS: [string, string][] = [
  ['daily', 'Every day'],
  ['weekdays', 'Every weekday'],
  ['weekly', 'Every week on'],
  ['custom', 'Custom (cron)'],
]
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function tomorrowAt8(now: Date) {
  return formatLisbon(new Date(now.getTime() + 864e5)).slice(0, 10) + ' 08:00'
}

export function NewPrompt({
  defaultProject,
  now,
  onClose,
}: {
  defaultProject?: string
  now: Date
  onClose: () => void
}) {
  const { snap, act } = useStore()
  const projects = snap?.projects ?? []
  const [project, setProject] = useState(defaultProject ?? projects[0]?.slug ?? '')
  const [prompt, setPrompt] = useState(() => localStorage.getItem(DRAFT_KEY) ?? '')
  const [mode, setMode] = useState<Mode>('run')
  const [runAt, setRunAt] = useState(tomorrowAt8(now))
  const [repeatKind, setRepeatKind] = useState('weekdays')
  const [repeatDay, setRepeatDay] = useState('Mon')
  const [repeatTime, setRepeatTime] = useState('08:00')
  const [cron, setCron] = useState('0 8 * * 1-5')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const rule =
    repeatKind === 'custom'
      ? cron
      : repeatKind === 'weekly'
        ? `weekly ${repeatDay} ${repeatTime}`
        : `${repeatKind} ${repeatTime}`
  const preview = useMemo(() => {
    try {
      if (mode === 'repeat') {
        const next = nextRun(rule, now)
        return next ? `Next run: ${formatLisbon(next)}` : 'No run in the next year'
      }
      if (mode === 'schedule') return parseLisbon(runAt) ? null : 'Use the format 2026-12-19 08:00'
    } catch (e) {
      return (e as Error).message
    }
    return null
  }, [mode, rule, runAt, now])

  const submitLabel = {
    save: 'Save to backlog',
    run: 'Start the agent',
    schedule: 'Schedule it',
    repeat: 'Save recurring prompt',
  }[mode]

  async function submit() {
    if (!prompt.trim()) return setError('Write the prompt first.')
    setBusy(true)
    const err = await act((api) =>
      createPrompt(api, { project, prompt, mode, runAt, repeat: rule }, now),
    )
    setBusy(false)
    if (err) return setError(err)
    localStorage.removeItem(DRAFT_KEY)
    onClose()
  }

  return (
    <Sheet title="New prompt" onClose={onClose}>
      <label className="field">
        <Label>Project</Label>
        <select value={project} onChange={(e) => setProject(e.target.value)}>
          {projects.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <Label>Prompt</Label>
        <textarea
          rows={6}
          value={prompt}
          placeholder="What should the agent do? Describe the outcome, not the code."
          onChange={(e) => {
            setPrompt(e.target.value)
            localStorage.setItem(DRAFT_KEY, e.target.value)
          }}
        />
        <span className="meta">Kept in your private inbox</span>
      </label>
      <Label>When</Label>
      <Segmented<Mode>
        label="When"
        value={mode}
        onChange={setMode}
        options={[
          ['save', 'Save'],
          ['run', 'Run now'],
          ['schedule', 'Schedule'],
          ['repeat', 'Repeat'],
        ]}
      />
      {mode === 'schedule' && (
        <label className="field">
          <span className="meta">Lisbon time</span>
          <input
            value={runAt}
            onChange={(e) => setRunAt(e.target.value)}
            inputMode="numeric"
            aria-label="Run at"
          />
        </label>
      )}
      {mode === 'repeat' && (
        <div className="field">
          <select
            value={repeatKind}
            onChange={(e) => setRepeatKind(e.target.value)}
            aria-label="Repeat"
          >
            {REPEATS.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
          {repeatKind === 'weekly' && (
            <select
              value={repeatDay}
              onChange={(e) => setRepeatDay(e.target.value)}
              aria-label="Weekday"
            >
              {DAYS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          )}
          {repeatKind === 'custom' ? (
            <input
              value={cron}
              onChange={(e) => setCron(e.target.value)}
              aria-label="Cron expression"
            />
          ) : (
            <input
              type="time"
              value={repeatTime}
              onChange={(e) => setRepeatTime(e.target.value)}
              aria-label="Time"
            />
          )}
        </div>
      )}
      {preview && <p className="meta">{preview}</p>}
      {error && <p className="callout">{error}</p>}
      <button type="button" className="btn-primary" disabled={busy} onClick={() => void submit()}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </Sheet>
  )
}
