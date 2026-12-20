import { useMemo, useState } from 'react'
import type { Item } from '../../../shared/issues.ts'
import { nextRun } from '../../../shared/recurrence.ts'
import { formatLisbon, parseLisbon } from '../../../shared/time.ts'
import { Label, Segmented, Sheet } from '../components/ui.tsx'
import { createPrompt, updatePrompt, type Mode } from '../lib/api.ts'
import { useStore } from '../lib/storeContext.ts'

const DRAFT_KEY = 'pd.draft'

const REPEATS: [string, string][] = [
  ['daily', 'Every day'],
  ['weekdays', 'Every weekday'],
  ['weekly', 'Every week on'],
  ['custom', 'Custom (cron)'],
]
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** A saved rule as the sheet's fields. */
function ruleFields(rule: string | null) {
  const w = rule?.trim().split(/\s+/) ?? []
  const kind = w[0]?.toLowerCase()
  if (w.length === 2 && (kind === 'daily' || kind === 'weekdays'))
    return { kind, day: 'Mon', time: w[1], cron: '0 8 * * 1-5' }
  if (w.length === 3 && kind === 'weekly')
    return {
      kind,
      day: DAYS.find((d) => d.toLowerCase() === w[1].slice(0, 3).toLowerCase()) ?? 'Mon',
      time: w[2],
      cron: '0 8 * * 1-5',
    }
  if (rule) return { kind: 'custom', day: 'Mon', time: '08:00', cron: rule }
  return { kind: 'weekdays', day: 'Mon', time: '08:00', cron: '0 8 * * 1-5' }
}

function modeOf(item: Item): Mode {
  if (item.kind === 'recurring') return 'repeat'
  if (item.status === 'scheduled') return 'schedule'
  return item.status === 'queued' ? 'run' : 'save'
}

function tomorrowAt8(now: Date) {
  return formatLisbon(new Date(now.getTime() + 864e5)).slice(0, 10) + ' 08:00'
}

export function NewPrompt({
  defaultProject,
  edit,
  now,
  onClose,
}: {
  defaultProject?: string
  edit?: Item // change this prompt instead of adding one
  now: Date
  onClose: () => void
}) {
  const { snap, act } = useStore()
  const projects = snap?.projects ?? []
  const [project, setProject] = useState(edit?.project ?? defaultProject ?? projects[0]?.slug ?? '')
  const [prompt, setPrompt] = useState(() => edit?.prompt ?? localStorage.getItem(DRAFT_KEY) ?? '')
  const [mode, setMode] = useState<Mode>(edit ? modeOf(edit) : 'run')
  const [runAt, setRunAt] = useState(edit?.runAt ?? tomorrowAt8(now))
  const [saved] = useState(() => ruleFields(edit?.repeat ?? null))
  const [repeatKind, setRepeatKind] = useState(saved.kind)
  const [repeatDay, setRepeatDay] = useState(saved.day)
  const [repeatTime, setRepeatTime] = useState(saved.time)
  const [cron, setCron] = useState(saved.cron)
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
      if (mode === 'schedule') return parseLisbon(runAt) ? null : 'Choose a day and a time'
    } catch (e) {
      return (e as Error).message
    }
    return null
  }, [mode, rule, runAt, now])

  const submitLabel = {
    save: 'Save to backlog',
    run: 'Run it',
    schedule: 'Schedule it',
    repeat: 'Save recurring prompt',
  }[mode]

  async function submit() {
    if (!prompt.trim()) return setError('Write the prompt first.')
    setBusy(true)
    const fields = { project, prompt, mode, runAt, repeat: rule }
    const err = await act((api) =>
      edit ? updatePrompt(api, edit, fields, now) : createPrompt(api, fields, now),
    )
    setBusy(false)
    if (err) return setError(err)
    if (!edit) localStorage.removeItem(DRAFT_KEY)
    onClose()
  }

  return (
    <Sheet title={edit ? 'Edit prompt' : 'New prompt'} onClose={onClose}>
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
            if (!edit) localStorage.setItem(DRAFT_KEY, e.target.value)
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
            type="datetime-local"
            value={runAt.replace(' ', 'T')}
            onChange={(e) => setRunAt(e.target.value.replace('T', ' '))}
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
      {mode === 'run' && (
        <p className="meta">
          An agent picks it up within a few minutes, once the project's current prompt is done.
        </p>
      )}
      {preview && <p className="meta">{preview}</p>}
      {error && <p className="callout">{error}</p>}
      <button type="button" className="btn-primary" disabled={busy} onClick={() => void submit()}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </Sheet>
  )
}
