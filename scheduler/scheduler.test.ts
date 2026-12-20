import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RawIssue } from '../shared/issues.ts'
import { promptBody, readMarker, writeMarker } from '../shared/issues.ts'
import { runScheduler, type Inbox } from './scheduler.ts'
import { makeStartAgent } from './agent.ts'

class FakeInbox implements Inbox {
  store = new Map<number, RawIssue>()
  files: Record<string, unknown> = {}
  commentsBy = new Map<number, string[]>()
  next = 1

  add(title: string, body: string, labels: string[], over: Partial<RawIssue> = {}) {
    const n = this.next++
    this.store.set(n, {
      number: n,
      title,
      body,
      state: 'open',
      labels: labels.map((name) => ({ name })),
      created_at: '2026-12-15T10:00:00Z',
      updated_at: '2026-12-18T10:00:00Z',
      closed_at: null,
      html_url: `u/${n}`,
      ...over,
    })
    return n
  }
  labels(n: number) {
    return this.store.get(n)!.labels.map((l) => l.name).sort()
  }
  async issues(q: Record<string, string>) {
    return [...this.store.values()].filter((i) => q.state !== 'open' || i.state === 'open')
  }
  async createIssue(title: string, body: string, labels: string[]) {
    return this.store.get(this.add(title, body, labels))!
  }
  async updateIssue(n: number, f: Record<string, unknown>) {
    const i = this.store.get(n)!
    if (f.labels) i.labels = (f.labels as string[]).map((name) => ({ name }))
    if (typeof f.body === 'string') i.body = f.body
    if (f.state) {
      i.state = f.state as 'open' | 'closed'
      i.state_reason = f.state_reason as string
      i.closed_at = '2026-12-18T21:40:00Z'
    }
    return i
  }
  async comment(n: number, body: string) {
    this.commentsBy.set(n, [...(this.commentsBy.get(n) ?? []), body])
  }
  async ensureLabel() {}
  async readJson<T>(path: string) {
    return path in this.files ? { data: this.files[path] as T, sha: 's' } : null
  }
}

const noPush = async () => {}
const at = (s: string) => new Date(s)

test('a due scheduled prompt gets its run label; a future one waits', async () => {
  const gh = new FakeInbox()
  const due = gh.add('Fix', promptBody('Fix it', '2026-12-18 08:00'), ['kind:prompt', 'project:benfica', 'status:scheduled'])
  const later = gh.add('Later', promptBody('Later', '2026-12-25 08:00'), ['kind:prompt', 'project:benfica', 'status:scheduled'])
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), noPush)
  assert.deepEqual(gh.labels(due), ['kind:prompt', 'project:benfica', 'run'])
  assert.deepEqual(gh.labels(later), ['kind:prompt', 'project:benfica', 'status:scheduled'])
})

test('paused and over-budget projects are held back, once', async () => {
  const gh = new FakeInbox()
  gh.files['config/budgets.json'] = { projects: { benfica: { weeklyTokens: 1000 } } }
  gh.add('used', writeMarker('', { usage: { '2026-12-15': { m: [900, 200, 0, 0] } } }), ['kind:session', 'project:benfica'])
  const due = gh.add('Fix', promptBody('Fix', '2026-12-18 08:00'), ['kind:prompt', 'project:benfica', 'status:scheduled'])
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), noPush)
  await runScheduler(gh, at('2026-12-18T12:15:00Z'), noPush)
  assert.ok(gh.labels(due).includes('status:scheduled'))
  assert.equal(gh.commentsBy.get(due)?.length, 1)
  assert.match(gh.commentsBy.get(due)![0], /weekly budget is spent/)
})

test('a recurring template opens one run when due and schedules the next', async () => {
  const gh = new FakeInbox()
  const t = gh.add('Check fixtures', writeMarker(promptBody('Check', null, 'weekdays 08:00'), { nextRun: '2026-12-18T08:00:00.000Z' }), [
    'kind:recurring',
    'project:benfica',
  ])
  await runScheduler(gh, at('2026-12-18T08:05:00Z'), noPush)
  const run = [...gh.store.values()].find((i) => i.title === 'Check fixtures · run 1')!
  assert.ok(run)
  assert.deepEqual(gh.labels(run.number), ['kind:prompt', 'project:benfica', 'run'])
  assert.equal(readMarker(run.body).template, t)
  const m = readMarker(gh.store.get(t)!.body)
  assert.equal(m.nextRun, '2026-12-21T08:00:00.000Z')
  assert.equal(m.runs, 1)
  // Not due again yet:
  await runScheduler(gh, at('2026-12-18T08:20:00Z'), noPush)
  assert.equal([...gh.store.values()].filter((i) => i.title.includes('· run')).length, 1)
})

test('a recurring run is skipped while the previous run is still open', async () => {
  const gh = new FakeInbox()
  const prev = gh.add('Check · run 1', 'b', ['kind:prompt', 'project:benfica', 'status:working'])
  const t = gh.add('Check', writeMarker(promptBody('Check', null, 'daily 08:00'), { nextRun: '2026-12-18T08:00:00.000Z', runs: 1, lastRun: prev }), [
    'kind:recurring',
    'project:benfica',
  ])
  await runScheduler(gh, at('2026-12-18T08:05:00Z'), noPush)
  assert.match(gh.commentsBy.get(t)![0], /still open/)
  assert.equal(readMarker(gh.store.get(t)!.body).nextRun, '2026-12-19T08:00:00.000Z')
})

test('80% budget alert pushes once a week', async () => {
  const gh = new FakeInbox()
  gh.files['config/budgets.json'] = { projects: { khiimori: { weeklyTokens: 1000 } } }
  gh.add('s', writeMarker('', { usage: { '2026-12-16': { m: [850, 0, 0, 0] } } }), ['kind:session', 'project:khiimori'])
  const pushes: string[] = []
  const push = async (title: string) => void pushes.push(title)
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), push)
  await runScheduler(gh, at('2026-12-18T12:15:00Z'), push)
  assert.deepEqual(pushes, ['khiimori · budget at 80%'])
})

test('daily summary at 21:30 Lisbon, once per project per day', async () => {
  const gh = new FakeInbox()
  gh.add('Futsal times', 'b', ['kind:prompt', 'project:benfica'], {
    state: 'closed',
    state_reason: 'completed',
    closed_at: '2026-12-18T15:00:00Z',
  })
  gh.add('Which calendar?', 'b', ['kind:prompt', 'project:benfica', 'status:needs-you'])
  await runScheduler(gh, at('2026-12-18T21:00:00Z'), noPush)
  assert.equal([...gh.store.values()].filter((i) => i.title.startsWith('Summary')).length, 0)
  await runScheduler(gh, at('2026-12-18T21:31:00Z'), noPush)
  await runScheduler(gh, at('2026-12-18T21:46:00Z'), noPush)
  const summaries = [...gh.store.values()].filter((i) => i.title.startsWith('Summary'))
  assert.equal(summaries.length, 4) // one per configured project
  const benfica = summaries.find((s) => s.title === 'Summary · benfica · 2026-12-18')!
  assert.match(benfica.body!, /1 shipped · 1 waiting on you/)
  assert.match(benfica.body!, /Futsal times/)
  assert.equal(benfica.state, 'closed')
})

test('releases one queued prompt per project, only once its previous prompt finished', async () => {
  const gh = new FakeInbox()
  const busy = gh.add('Working', promptBody('a'), ['kind:prompt', 'project:khiimori', 'status:working'])
  const waiting = gh.add('Next', promptBody('b'), ['kind:prompt', 'project:khiimori', 'status:queued'])
  const first = gh.add('First', promptBody('c'), ['kind:prompt', 'project:benfica', 'status:queued'])
  const second = gh.add('Second', promptBody('d'), ['kind:prompt', 'project:benfica', 'status:queued'])
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), noPush)
  assert.deepEqual(gh.labels(waiting), ['kind:prompt', 'project:khiimori', 'status:queued'])
  assert.deepEqual(gh.labels(first), ['kind:prompt', 'project:benfica', 'run'])
  assert.deepEqual(gh.labels(second), ['kind:prompt', 'project:benfica', 'status:queued'])

  // Khiimori's prompt finishes; Benfica's released prompt hasn't started yet.
  gh.store.get(busy)!.state = 'closed'
  await runScheduler(gh, at('2026-12-18T12:30:00Z'), noPush)
  assert.deepEqual(gh.labels(waiting), ['kind:prompt', 'project:khiimori', 'run'])
  assert.deepEqual(gh.labels(second), ['kind:prompt', 'project:benfica', 'status:queued'])
})

test('a prompt waiting on the owner keeps its project busy', async () => {
  const gh = new FakeInbox()
  gh.add('Asks', promptBody('a'), ['kind:prompt', 'project:benfica', 'status:needs-you'])
  const next = gh.add('Next', promptBody('b'), ['kind:prompt', 'project:benfica', 'status:queued'])
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), noPush)
  assert.deepEqual(gh.labels(next), ['kind:prompt', 'project:benfica', 'status:queued'])
})

test('a run without a sign of life fails, pushes, and frees its project', async () => {
  const gh = new FakeInbox()
  const dead = gh.add('Secret words', promptBody('a'), ['kind:prompt', 'project:benfica', 'status:working'])
  const unclaimed = gh.add('Never ran', promptBody('b'), ['kind:prompt', 'project:khiimori', 'run'])
  const next = gh.add('Next', promptBody('c'), ['kind:prompt', 'project:benfica', 'status:queued'])
  const pushes: string[] = []
  const push = async (title: string, body: string) => void pushes.push(`${title} ${body}`)
  await runScheduler(gh, at('2026-12-18T15:59:00Z'), push)
  assert.ok(gh.labels(dead).includes('status:working'))
  await runScheduler(gh, at('2026-12-18T16:01:00Z'), push)
  assert.ok(gh.labels(dead).includes('status:failed'))
  assert.ok(gh.labels(unclaimed).includes('status:failed'))
  assert.ok(gh.labels(next).includes('run'))
  assert.deepEqual(pushes, ['benfica · failed Prompt #1', 'khiimori · failed Prompt #2'])
})

test("a session the owner drives doesn't hold the queue while it waits for him", async () => {
  const gh = new FakeInbox()
  gh.add('Session: mine', '', ['kind:session', 'project:benfica', 'status:needs-you'])
  const next = gh.add('Next', promptBody('b'), ['kind:prompt', 'project:benfica', 'status:queued'])
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), noPush)
  assert.ok(gh.labels(next).includes('run'))
})

test('the summary lists the decisions asked that day', async () => {
  const gh = new FakeInbox()
  const decisions = [{ day: '2026-12-18', text: 'One or two?' }, { day: '2026-12-17', text: 'Older' }]
  gh.add('Q', writeMarker('', { decisions }), ['kind:prompt', 'project:benfica', 'status:working'], { updated_at: '2026-12-18T21:00:00Z' })
  await runScheduler(gh, at('2026-12-18T21:31:00Z'), noPush)
  const s = [...gh.store.values()].find((i) => i.title === 'Summary · benfica · 2026-12-18')!
  assert.match(s.body!, /Decisions asked\n\n- One or two\? \(#1\)/)
  assert.doesNotMatch(s.body!, /Older/)
})

const RUN = 'https://github.com/gmestre98/projects-dashboard/actions/runs/7'

test('every released prompt starts its own Agent run, one per project at a time', async () => {
  const gh = new FakeInbox()
  const a = gh.add('A', promptBody('a'), ['kind:prompt', 'project:benfica', 'status:queued'])
  const b = gh.add('B', promptBody('b'), ['kind:prompt', 'project:khiimori', 'status:queued'])
  const c = gh.add('C', promptBody('c'), ['kind:prompt', 'project:benfica', 'status:queued'])
  const started: [number, string][] = []
  const start = async (n: number, p: string) => {
    started.push([n, p])
    return RUN
  }
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), noPush, undefined, start)
  await runScheduler(gh, at('2026-12-18T12:05:00Z'), noPush, undefined, start)
  assert.deepEqual(started, [
    [a, 'benfica'],
    [b, 'khiimori'],
  ])
  assert.deepEqual(gh.labels(a), ['kind:prompt', 'project:benfica', 'run:benfica'])
  assert.equal(readMarker(gh.store.get(a)!.body).session, RUN)
  assert.deepEqual(gh.labels(c), ['kind:prompt', 'project:benfica', 'status:queued'])
})

test('a run that does not start is tried again on the next pass, and said once', async () => {
  const gh = new FakeInbox()
  const n = gh.add('Mine', promptBody('a'), ['kind:prompt', 'project:benfica', 'run'])
  let calls = 0
  const start = async () => {
    calls++
    throw new Error('error 401')
  }
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), noPush, undefined, start)
  await runScheduler(gh, at('2026-12-18T12:05:00Z'), noPush, undefined, start)
  assert.equal(calls, 2)
  assert.deepEqual(gh.labels(n), ['kind:prompt', 'project:benfica', 'run'])
  assert.equal(gh.commentsBy.get(n)?.length, 1)
  await runScheduler(gh, at('2026-12-18T12:10:00Z'), noPush, undefined, async () => RUN)
  assert.deepEqual(gh.labels(n), ['kind:prompt', 'project:benfica', 'run:benfica'])
  assert.equal(readMarker(gh.store.get(n)!.body).startFailed, undefined)
})

test('a paused project starts no run', async () => {
  const gh = new FakeInbox()
  gh.files['config/budgets.json'] = { projects: { benfica: { paused: true } } }
  const n = gh.add('Mine', promptBody('a'), ['kind:prompt', 'project:benfica', 'run'])
  await runScheduler(gh, at('2026-12-18T12:00:00Z'), noPush, undefined, async () => assert.fail('started'))
  assert.deepEqual(gh.labels(n), ['kind:prompt', 'project:benfica'])
})

test('starts the Agent workflow with only the issue number and project', async () => {
  let url = ''
  let init: RequestInit | undefined
  const start = makeStartAgent('tok', 'gmestre98/projects-dashboard', (async (u: string, i: RequestInit) => {
    url = u
    init = i
    return Response.json({ workflow_run_id: 7, html_url: RUN })
  }) as unknown as typeof fetch)
  assert.equal(await start(12, 'workout-log'), RUN)
  assert.equal(url, 'https://api.github.com/repos/gmestre98/projects-dashboard/actions/workflows/agent.yml/dispatches')
  assert.deepEqual(JSON.parse(init!.body as string), {
    ref: 'main',
    inputs: { issue: '12', project: 'workout-log' },
    return_run_details: true,
  })
  const quiet = makeStartAgent('tok', 'r/r', (async () => new Response(null, { status: 204 })) as unknown as typeof fetch)
  assert.equal(await quiet(1, 'x'), null)
  const refused = makeStartAgent('tok', 'r/r', (async () => new Response('nope', { status: 403 })) as unknown as typeof fetch)
  await assert.rejects(refused(1, 'x'), /error 403/)
})
