// In-memory inbox with sample data, for UI work without a token (VITE_USE_MOCK=true) and tests.

import type { BudgetsFile, ProjectsFile } from '../../../shared/config.ts'
import { DEFAULT_PROJECTS } from '../../../shared/config.ts'
import { promptBody, writeMarker, type RawIssue } from '../../../shared/issues.ts'
import { lisbonDay } from '../../../shared/time.ts'
import type { InboxApi } from './api.ts'

type Comment = { id: number; body: string; created_at: string; user: { login: string } }

export class MockInbox implements InboxApi {
  store = new Map<number, RawIssue>()
  notes = new Map<number, Comment[]>()
  files: Record<string, unknown> = {}
  started: string[] = []
  private next = 1

  constructor(now = new Date(), seed = true) {
    if (seed) this.seed(now)
  }

  add(title: string, body: string, labels: string[], over: Partial<RawIssue> = {}): RawIssue {
    const n = this.next++
    const ts = new Date().toISOString()
    const issue: RawIssue = {
      number: n,
      title,
      body,
      state: 'open',
      labels: labels.map((name) => ({ name })),
      created_at: ts,
      updated_at: ts,
      closed_at: null,
      html_url: `https://github.com/gmestre98/projects-inbox/issues/${n}`,
      user: { login: 'gmestre98' },
      ...over,
    }
    this.store.set(n, issue)
    return issue
  }

  private seed(now: Date) {
    const day = (offset: number) => lisbonDay(new Date(now.getTime() - offset * 864e5))
    const ago = (min: number) => new Date(now.getTime() - min * 60000).toISOString()
    const usage = (d: number, k: number) => ({
      [day(d)]: { 'claude-opus-5-5': [k * 40, k * 60, k * 800, k * 100] },
    })
    this.files['config/projects.json'] = DEFAULT_PROJECTS satisfies ProjectsFile
    this.files['config/budgets.json'] = {
      projects: {
        khiimori: { weeklyTokens: 1_200_000 },
        benfica: { weeklyTokens: 500_000 },
        'workout-log': { weeklyTokens: 500_000 },
        'projects-dashboard': { weeklyTokens: 600_000 },
      },
    } satisfies BudgetsFile
    const session = 'https://claude.ai/code/session_mock'
    this.add(
      'Currency picker on day totals',
      writeMarker(promptBody('Add a currency picker to the day totals.'), {
        session,
        usage: usage(0, 90),
      }),
      ['kind:prompt', 'project:khiimori', 'status:needs-you'],
      { updated_at: ago(4) },
    )
    this.notes.set(1, [
      {
        id: 1,
        body: '**Decision needed**\n\nShow totals in one currency or two?\n\n1. One currency, converted (simpler)\n2. Both, side by side\n\nRecommendation: 1.',
        created_at: ago(4),
        user: { login: 'gmestre98' },
      },
    ])
    this.add(
      'Monthly view for stats',
      writeMarker(promptBody('Add a monthly view to stats.'), { session, usage: usage(0, 40) }),
      ['kind:prompt', 'project:workout-log', 'status:needs-you'],
      { updated_at: ago(30) },
    )
    this.add(
      'Offline photo cache',
      writeMarker(promptBody('Cache journal photos offline.'), { session, usage: usage(0, 60) }),
      ['kind:prompt', 'project:khiimori', 'status:working'],
      { updated_at: ago(12) },
    )
    this.add(
      'Trip export fix',
      writeMarker(promptBody('Fix the trip export dates.'), { session, usage: usage(1, 120) }),
      ['kind:prompt', 'project:khiimori'],
      { state: 'closed', state_reason: 'completed', closed_at: ago(90), updated_at: ago(90) },
    )
    this.notes.set(4, [
      {
        id: 2,
        body: '**Shipped**\n\nExported trips now show the right local dates for every day.',
        created_at: ago(90),
        user: { login: 'gmestre98' },
      },
    ])
    this.add(
      'Futsal times',
      writeMarker(promptBody('Futsal games show the wrong time.'), {
        session,
        usage: usage(0, 30),
      }),
      ['kind:prompt', 'project:benfica'],
      { state: 'closed', state_reason: 'completed', closed_at: ago(200), updated_at: ago(200) },
    )
    this.add(
      'Budget rounding',
      promptBody('Round budget totals to whole euros.', '2026-12-19 08:00'),
      ['kind:prompt', 'project:khiimori', 'status:scheduled'],
    )
    this.add(
      'Add currency to day totals',
      promptBody('Show the currency next to each day total.'),
      ['kind:prompt', 'project:khiimori'],
      { created_at: ago(2880) },
    )
    this.add(
      'Cache map tiles per region',
      promptBody('Cache map tiles per region for offline use.'),
      ['kind:prompt', 'project:khiimori'],
      { created_at: ago(1440) },
    )
    this.add(
      'Dark map style',
      promptBody('Use a dark map style in dark mode.\n\n_Proposed by an agent._'),
      ['kind:prompt', 'project:khiimori', 'status:proposed'],
    )
    this.add(
      'Check fixtures page',
      writeMarker(
        promptBody(
          'Check the fixtures page still parses; fix it and ship if it broke.',
          null,
          'weekdays 08:00',
        ),
        { nextRun: new Date(now.getTime() + 864e5).toISOString(), runs: 3, lastRun: 5 },
      ),
      ['kind:recurring', 'project:benfica'],
    )
    this.add(
      'Dashboard tests',
      writeMarker(promptBody('Raise test coverage of the usage screen.'), {
        session,
        usage: usage(2, 70),
      }),
      ['kind:prompt', 'project:projects-dashboard', 'status:working'],
    )
    this.add(
      `Summary · khiimori · ${day(1)}`,
      writeMarker(
        '**1 shipped · 0 waiting on you · 0 failed · 150k tokens**\n\n### Shipped\n\n- Trip export fix (#4)',
        { day: day(1) },
      ),
      ['kind:summary', 'project:khiimori'],
      { state: 'closed', closed_at: ago(1500) },
    )
    for (let d = 2; d < 7; d++) {
      this.add(
        `Older session ${d}`,
        writeMarker('', { usage: usage(d, 20 + d * 10) }),
        [
          'kind:session',
          `project:${['khiimori', 'benfica', 'workout-log', 'projects-dashboard'][d % 4]}`,
        ],
        {
          state: 'closed',
          state_reason: 'completed',
          closed_at: ago(d * 1440),
          updated_at: ago(d * 1440),
        },
      )
    }
  }

  async issues(q: Record<string, string>) {
    return [...this.store.values()].filter((i) => q.state !== 'open' || i.state === 'open')
  }
  async issue(n: number) {
    const i = this.store.get(n)
    if (!i) throw new Error(`#${n} not found`)
    return i
  }
  async createIssue(title: string, body: string, labels: string[]) {
    return this.add(title, body, labels)
  }
  async updateIssue(n: number, f: Record<string, unknown>) {
    const i = await this.issue(n)
    if (Array.isArray(f.labels)) i.labels = (f.labels as string[]).map((name) => ({ name }))
    if (typeof f.body === 'string') i.body = f.body
    if (f.state === 'closed') {
      i.state = 'closed'
      i.state_reason = (f.state_reason as string) ?? 'completed'
      i.closed_at = new Date().toISOString()
    }
    i.updated_at = new Date().toISOString()
    return i
  }
  async comments(n: number) {
    return this.notes.get(n) ?? []
  }
  async readJson<T>(path: string) {
    return path in this.files ? { data: structuredClone(this.files[path]) as T, sha: 'mock' } : null
  }
  async writeJson(path: string, data: unknown) {
    this.files[path] = structuredClone(data)
    return undefined
  }
  async startWorkflow(file: string) {
    this.started.push(file)
  }
  async deleteIssue(n: number) {
    this.store.delete(n)
  }
}
