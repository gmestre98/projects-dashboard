// How inbox issues map to prompts, sessions and summaries. Used by the app and the scheduler.

export type Kind = 'prompt' | 'recurring' | 'session' | 'summary' | 'alert'
export type Status = 'queued' | 'scheduled' | 'working' | 'needs-you' | 'failed' | 'paused' | 'proposed'

/** Per Lisbon day, per model: [input, output, cacheRead, cacheWrite] tokens. */
export type Usage = Record<string, Record<string, number[]>>

export interface Marker {
  session?: string | null
  local?: boolean
  branch?: string | null
  started?: string
  usage?: Usage | 'unknown'
  nextRun?: string // recurring templates: ISO instant
  runs?: number // recurring templates: how many runs were opened
  lastRun?: number // recurring templates: the latest run's issue
  decisions?: { day: string; text: string }[] // questions asked, by Lisbon day
  template?: number // a run opened from a recurring template
  [key: string]: unknown
}

export interface RawIssue {
  number: number
  title: string
  body: string | null
  state: 'open' | 'closed'
  state_reason?: string | null
  labels: { name: string }[]
  created_at: string
  updated_at: string
  closed_at: string | null
  html_url: string
  user?: { login: string } | null
  pull_request?: unknown
}

export interface Item {
  number: number
  title: string
  kind: Kind
  project: string | null
  status: Status | null
  running: boolean // has the run label, waiting for the runner
  open: boolean
  closedAs: 'shipped' | 'dropped' | null
  prompt: string
  runAt: string | null
  repeat: string | null
  marker: Marker
  createdAt: string
  updatedAt: string
  closedAt: string | null
  url: string
}

const MARKER_RE = /<!-- projects-dashboard: (\{[\s\S]*?\}) -->/

export function readMarker(body: string | null | undefined): Marker {
  const m = body?.match(MARKER_RE)
  if (!m) return {}
  try {
    return JSON.parse(m[1]) as Marker
  } catch {
    return {}
  }
}

export function writeMarker(body: string | null | undefined, data: Marker): string {
  const block = `<!-- projects-dashboard: ${JSON.stringify(data)} -->`
  const text = body ?? ''
  if (MARKER_RE.test(text)) return text.replace(MARKER_RE, () => block)
  return `${text.trimEnd()}\n\n${block}`.trimStart()
}

/** Sections of an issue-form body: "### Prompt\n\ntext" → { Prompt: "text" }. */
export function sections(body: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  const text = (body ?? '').replace(MARKER_RE, '')
  const parts = text.split(/^### +/m).slice(1)
  for (const part of parts) {
    const nl = part.indexOf('\n')
    const name = (nl < 0 ? part : part.slice(0, nl)).trim()
    const value = nl < 0 ? '' : part.slice(nl + 1).trim()
    out[name] = value === '_No response_' ? '' : value
  }
  return out
}

export function promptBody(prompt: string, runAt?: string | null, repeat?: string | null): string {
  let body = `### Prompt\n\n${prompt.trim()}\n`
  if (runAt) body += `\n### Run at\n\n${runAt}\n`
  if (repeat) body += `\n### Repeat\n\n${repeat}\n`
  return body
}

export function toItem(raw: RawIssue): Item {
  const names = raw.labels.map((l) => l.name)
  const pick = (prefix: string) => names.find((n) => n.startsWith(prefix))?.slice(prefix.length) ?? null
  const s = sections(raw.body)
  const kind = (pick('kind:') as Kind | null) ?? 'session'
  const marker = readMarker(raw.body)
  let closedAs: Item['closedAs'] = null
  if (raw.state === 'closed') closedAs = raw.state_reason === 'not_planned' ? 'dropped' : 'shipped'
  return {
    number: raw.number,
    title: raw.title,
    kind,
    project: pick('project:'),
    status: pick('status:') as Status | null,
    running: names.some(isRunLabel),
    open: raw.state === 'open',
    closedAs,
    prompt: s.Prompt ?? (raw.body ?? '').replace(MARKER_RE, '').trim(),
    runAt: s['Run at'] || null,
    repeat: s.Repeat || null,
    marker,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    closedAt: raw.closed_at,
    url: raw.html_url,
  }
}

/**
 * Waiting for its project to be free. One prompt per project runs at a time: the next is
 * released when the previous one finishes, or by the scheduler within 30 minutes.
 */
export const QUEUED = 'status:queued'

/** The label that starts the runner. (run:<slug> is the older per-project form.) */
export const RUN_LABEL = 'run'
export const isRunLabel = (l: string) => l === RUN_LABEL || l.startsWith('run:')

/**
 * A project is busy while a prompt of it is released, running or waiting on the owner.
 * A session he drives himself only keeps it busy while it is working.
 */
export function busyProjects(items: Item[]): Set<string> {
  const busy = new Set<string>()
  for (const i of items) {
    if (!i.open || !i.project) continue
    if (i.running || i.status === 'working' || (i.kind === 'prompt' && i.status === 'needs-you')) busy.add(i.project)
  }
  return busy
}

/** Labels to set: every status:* and run label replaced by `next`. */
export function withStatus(labels: string[], next: string | null): string[] {
  const keep = labels.filter((l) => !l.startsWith('status:') && !isRunLabel(l))
  return next ? [...keep, next] : keep
}
