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
  running: boolean // has a run label: released, or its Agent run is starting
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

// Cloud sessions save through a proxy that puts backticks around a bare session link, which
// can leave one before `-->`; the next save then adds a second marker.
const MARKER_RE = /<!-- projects-dashboard: (\{(?:(?!-->)[\s\S])*\})[ `]*-->/
const MARKERS_RE = new RegExp(`\\s*${MARKER_RE.source}`, 'g')

const SESSION_RE = /https:\/\/claude\.ai\/code\/[A-Za-z0-9_-]+/
const SESSION_ID_RE = /session_[A-Za-z0-9_-]+/
/** An Agent run in GitHub Actions: the app opens it like a session. */
const RUN_LINK_RE = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+/

/** The first session or Agent run link in a text. */
export const sessionIn = (text: unknown): string | null =>
  (typeof text === 'string' && (text.match(SESSION_RE)?.[0] ?? text.match(RUN_LINK_RE)?.[0])) || null

/** Everything the issue's markers say; the latest one wins. */
export function readMarker(body: string | null | undefined): Marker {
  const out: Marker = {}
  for (const m of (body ?? '').matchAll(MARKERS_RE)) {
    try {
      Object.assign(out, JSON.parse(m[1]) as Marker)
    } catch {
      // damaged beyond repair: use what the others say
    }
  }
  // Markers store a Claude session's id (older ones the whole link), or an Agent run's link.
  if (out.session) {
    const id = out.session.match(SESSION_ID_RE)?.[0]
    out.session = id ? `https://claude.ai/code/${id}` : (out.session.match(RUN_LINK_RE)?.[0] ?? null)
  }
  return out
}

export function writeMarker(body: string | null | undefined, data: Marker): string {
  const id = data.session?.match(SESSION_ID_RE)?.[0]
  const block = `<!-- projects-dashboard: ${JSON.stringify(id ? { ...data, session: id } : data)} -->`
  const text = (body ?? '').replace(MARKERS_RE, '')
  return `${text.trimEnd()}\n\n${block}`.trimStart()
}

/** Sections of an issue-form body: "### Prompt\n\ntext" → { Prompt: "text" }. */
export function sections(body: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  const text = (body ?? '').replace(MARKERS_RE, '')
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
    prompt: s.Prompt ?? (raw.body ?? '').replace(MARKERS_RE, '').trim(),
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
 * released when the previous one finishes, or by the scheduler within 5 minutes.
 */
export const QUEUED = 'status:queued'

/** A released prompt waiting to start. run:<slug>: its Agent run was started. */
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
