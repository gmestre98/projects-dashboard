// Data layer: reads the inbox, caches it on the device, and performs the owner's actions.

import {
  DEFAULT_PROJECTS,
  INBOX_REPO,
  type BudgetsFile,
  type Project,
  type ProjectsFile,
} from '../../../shared/config.ts'
import { GitHub } from '../../../shared/github.ts'
import {
  QUEUED,
  promptBody,
  toItem,
  withStatus,
  writeMarker,
  type Item,
  type RawIssue,
} from '../../../shared/issues.ts'
import { nextRun } from '../../../shared/recurrence.ts'
import { titleFrom } from './model.ts'

export interface InboxApi {
  issues: GitHub['issues']
  issue: GitHub['issue']
  createIssue: GitHub['createIssue']
  updateIssue: GitHub['updateIssue']
  comments: GitHub['comments']
  readJson: GitHub['readJson']
  writeJson: GitHub['writeJson']
  deleteIssue: GitHub['deleteIssue']
}

export interface Snapshot {
  items: Item[]
  projects: Project[]
  budgets: BudgetsFile
  budgetsSha?: string
  loadedAt: string
}

export type Mode = 'save' | 'run' | 'schedule' | 'repeat'

export interface NewPrompt {
  project: string
  prompt: string
  mode: Mode
  runAt?: string // "2026-12-19 08:00", Lisbon
  repeat?: string // "weekdays 08:00"
}

const CACHE_KEY = 'pd.snapshot.v1'

export function makeInbox(token: string): InboxApi {
  return new GitHub(token, INBOX_REPO)
}

export function readCache(): Snapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? (JSON.parse(raw) as Snapshot) : null
  } catch {
    return null
  }
}

function writeCache(s: Snapshot) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(s))
  } catch {
    // full or unavailable: the next open simply waits for the network
  }
}

/** Open issues plus everything touched in the last 31 days (usage, history, summaries). */
export async function load(api: InboxApi, now = new Date(), changed?: RawIssue): Promise<Snapshot> {
  const since = new Date(now.getTime() - 31 * 864e5).toISOString()
  const [open, recent, projects, budgets] = await Promise.all([
    api.issues({ state: 'open' }),
    api.issues({ state: 'all', since }),
    api.readJson<ProjectsFile>('config/projects.json'),
    api.readJson<BudgetsFile>('config/budgets.json'),
  ])
  const byNumber = new Map<number, RawIssue>()
  for (const i of [...recent, ...open]) byNumber.set(i.number, i)
  // GitHub's lists can lag behind a write: keep the issue just created or changed.
  if (changed && (byNumber.get(changed.number)?.updated_at ?? '') < changed.updated_at)
    byNumber.set(changed.number, changed)
  const snap: Snapshot = {
    items: [...byNumber.values()].map(toItem),
    projects: projects?.data.projects ?? DEFAULT_PROJECTS.projects,
    budgets: budgets?.data ?? { projects: {} },
    budgetsSha: budgets?.sha,
    loadedAt: now.toISOString(),
  }
  writeCache(snap)
  return snap
}

/** The issue an action returned, when it returned one. */
export function changedIssue(result: unknown): RawIssue | undefined {
  const r = result as RawIssue | null | undefined
  return r && typeof r === 'object' && typeof r.number === 'number' && Array.isArray(r.labels)
    ? r
    : undefined
}

const labelNames = (raw: RawIssue) => raw.labels.map((l) => l.name)

export async function createPrompt(
  api: InboxApi,
  p: NewPrompt,
  now = new Date(),
): Promise<RawIssue> {
  const base = ['project:' + p.project]
  if (p.mode === 'repeat') {
    if (!p.repeat) throw new Error('Choose when it repeats.')
    const next = nextRun(p.repeat, now) // throws a readable error for a bad rule
    return api.createIssue(
      titleFrom(p.prompt),
      writeMarker(promptBody(p.prompt, null, p.repeat), { nextRun: next?.toISOString(), runs: 0 }),
      ['kind:recurring', ...base],
    )
  }
  const labels = ['kind:prompt', ...base]
  if (p.mode === 'run') labels.push(QUEUED)
  if (p.mode === 'schedule') {
    if (!p.runAt) throw new Error('Choose when it runs.')
    labels.push('status:scheduled')
  }
  return api.createIssue(
    titleFrom(p.prompt),
    promptBody(p.prompt, p.mode === 'schedule' ? p.runAt : null),
    labels,
  )
}

async function relabel(api: InboxApi, n: number, next: string | null) {
  const raw = await api.issue(n)
  return api.updateIssue(n, { labels: withStatus(labelNames(raw), next) })
}

export const run = (api: InboxApi, item: Item) => relabel(api, item.number, QUEUED)
export const approve = (api: InboxApi, item: Item) => relabel(api, item.number, null)
export const pause = (api: InboxApi, item: Item) => relabel(api, item.number, 'status:paused')
export const resume = (api: InboxApi, item: Item) => relabel(api, item.number, null)

export async function schedule(api: InboxApi, item: Item, runAt: string) {
  const raw = await api.issue(item.number)
  const body = writeMarker(promptBody(item.prompt, runAt), item.marker)
  return api.updateIssue(item.number, {
    body,
    labels: withStatus(labelNames(raw), 'status:scheduled'),
  })
}

export const close = (api: InboxApi, item: Item) =>
  api.updateIssue(item.number, { state: 'closed', state_reason: 'not_planned' })

export const remove = (api: InboxApi, item: Item) => api.deleteIssue(item.number)

/** Budgets and pause switches are the owner's alone; only the app writes this file. */
export async function saveBudget(
  api: InboxApi,
  snap: Snapshot,
  project: string,
  patch: { weeklyTokens?: number | null; paused?: boolean },
) {
  const latest = await api.readJson<BudgetsFile>('config/budgets.json')
  const data: BudgetsFile = latest?.data ?? { projects: {} }
  data.projects = data.projects ?? {}
  data.projects[project] = { ...(data.projects[project] ?? {}), ...patch }
  await api.writeJson(
    'config/budgets.json',
    data,
    latest?.sha ?? snap.budgetsSha,
    `Budget for ${project}`,
  )
  return data
}

/** Remembers this phone in the inbox so the push workflows can reach it. */
export async function registerDevice(api: InboxApi, token: string, now = new Date()) {
  const latest = await api.readJson<{ devices: { token: string; updated: string }[] }>(
    'config/devices.json',
  )
  const devices = (latest?.data.devices ?? []).filter((d) => d.token !== token)
  devices.push({ token, updated: now.toISOString() })
  await api.writeJson(
    'config/devices.json',
    { devices: devices.slice(-5) },
    latest?.sha,
    'Register phone for notifications',
  )
}
