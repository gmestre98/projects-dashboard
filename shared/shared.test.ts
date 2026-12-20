import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GitHub } from './github.ts'
import { promptBody, readMarker, sections, sessionIn, toItem, withStatus, writeMarker, type RawIssue } from './issues.ts'
import { describeRule, nextRun, parseRule } from './recurrence.ts'
import { fromLisbon, lisbonDay, parseLisbon, weekStart } from './time.ts'
import { byDay, costUSD, projectTokens, totalTokens } from './usage.ts'

const iso = (d: Date | null) => d?.toISOString() ?? null

test('Lisbon time handles winter and summer offsets', () => {
  assert.equal(fromLisbon(2026, 12, 19, 8, 0).toISOString(), '2026-12-19T08:00:00.000Z')
  assert.equal(fromLisbon(2027, 7, 1, 8, 0).toISOString(), '2027-07-01T07:00:00.000Z')
  assert.equal(lisbonDay(new Date('2027-07-01T23:30:00Z')), '2027-07-02')
  assert.equal(iso(parseLisbon('2026-12-19 08:00')), '2026-12-19T08:00:00.000Z')
  assert.equal(parseLisbon('tomorrow'), null)
})

test('weekStart is the Lisbon Monday', () => {
  assert.equal(weekStart(new Date('2026-12-18T12:00:00Z')), '2026-12-14') // Friday
  assert.equal(weekStart(new Date('2026-12-14T00:10:00Z')), '2026-12-14') // Monday
  assert.equal(weekStart(new Date('2026-12-20T23:00:00Z')), '2026-12-14') // Sunday
})

test('next run for the simple rules', () => {
  const fri = new Date('2026-12-18T12:00:00Z')
  assert.equal(iso(nextRun('daily 08:00', fri)), '2026-12-19T08:00:00.000Z')
  assert.equal(iso(nextRun('weekdays 08:00', fri)), '2026-12-21T08:00:00.000Z')
  assert.equal(iso(nextRun('weekly Wed 21:30', fri)), '2026-12-23T21:30:00.000Z')
  assert.equal(iso(nextRun('daily 13:00', fri)), '2026-12-18T13:00:00.000Z')
  assert.equal(iso(nextRun('daily 08:00', new Date('2027-06-30T12:00:00Z'))), '2027-07-01T07:00:00.000Z')
})

test('next run for cron rules', () => {
  const fri = new Date('2026-12-18T12:00:00Z')
  assert.equal(iso(nextRun('*/15 * * * *', fri)), '2026-12-18T12:15:00.000Z')
  assert.equal(iso(nextRun('0 9 1 * *', fri)), '2027-01-01T09:00:00.000Z')
  assert.equal(iso(nextRun('30 7 * * 1-5', fri)), '2026-12-21T07:30:00.000Z')
  assert.equal(iso(nextRun('0 10 * * sun', fri)), '2026-12-20T10:00:00.000Z')
})

test('invalid rules explain themselves', () => {
  assert.throws(() => parseRule('sometimes'), /Use "daily 08:00"/)
  assert.throws(() => parseRule('daily 25:00'), /Invalid time/)
  assert.throws(() => parseRule('61 * * * *'), /Invalid field/)
  assert.equal(describeRule('weekdays 08:00'), 'Every weekday · 08:00')
})

test('marker and sections round trip', () => {
  const body = writeMarker(promptBody('Add futsal', '2026-12-19 08:00'), { started: 'x' })
  assert.deepEqual(readMarker(body), { started: 'x' })
  assert.deepEqual(sections(body), { Prompt: 'Add futsal', 'Run at': '2026-12-19 08:00' })
  assert.deepEqual(sections('### Prompt\n\nHi\n\n### Run at\n\n_No response_'), { Prompt: 'Hi', 'Run at': '' })
  assert.equal(writeMarker(body, { a: 1 }).match(/projects-dashboard:/g)?.length, 1)
  assert.deepEqual(readMarker('nothing here'), {})
})

test('a marker damaged around its session link is still read, and repaired on the next write', () => {
  const link = 'https://claude.ai/code/session_1'
  const body =
    '### Prompt\n\nHi\n\n' +
    `<!-- projects-dashboard: {"session":"\` ${link}","usage":{"d":{"m":[1,0,0,0]}}} \` -->\n\n` +
    '<!-- projects-dashboard: {"usage":{"d":{"m":[2,0,0,0]}}} -->'
  const fixed = { session: link, usage: { d: { m: [2, 0, 0, 0] } } }
  assert.deepEqual(readMarker(body), fixed)
  assert.deepEqual(sections(body), { Prompt: 'Hi' })
  const again = writeMarker(body, readMarker(body))
  assert.equal(again.match(/projects-dashboard:/g)?.length, 1)
  assert.deepEqual(readMarker(again), fixed)
  assert.ok(!again.includes('https://')) // only the id is stored
})

const raw = (over: Partial<RawIssue>): RawIssue => ({
  number: 1,
  title: 't',
  body: '### Prompt\n\nDo it',
  state: 'open',
  labels: [],
  created_at: '2026-12-18T10:00:00Z',
  updated_at: '2026-12-18T10:00:00Z',
  closed_at: null,
  html_url: 'u',
  ...over,
})

test('issues become items', () => {
  const item = toItem(raw({ labels: [{ name: 'kind:prompt' }, { name: 'project:benfica' }, { name: 'run' }] }))
  assert.equal(item.kind, 'prompt')
  assert.equal(item.project, 'benfica')
  assert.equal(item.running, true)
  assert.equal(item.prompt, 'Do it')
  assert.equal(toItem(raw({ state: 'closed', state_reason: 'completed' })).closedAs, 'shipped')
  assert.equal(toItem(raw({ state: 'closed', state_reason: 'not_planned' })).closedAs, 'dropped')
  assert.deepEqual(withStatus(['kind:prompt', 'status:working', 'run:x'], 'status:needs-you'), ['kind:prompt', 'status:needs-you'])
})

test('usage totals and cost estimate', () => {
  const usage = {
    '2026-12-14': { 'claude-opus-5-5': [1000, 500, 10000, 0] },
    '2026-12-18': { 'claude-sonnet-5-5': [100, 100, 0, 0] },
  }
  const item = toItem(raw({ labels: [{ name: 'project:benfica' }], body: writeMarker('', { usage }) }))
  assert.equal(totalTokens(usage), 11700)
  assert.equal(totalTokens(usage, '2026-12-15'), 200)
  assert.equal(projectTokens([item], 'benfica', '2026-12-14'), 11700)
  const days = byDay([item], '2026-12-12', '2026-12-18')
  assert.equal(days.get('2026-12-14')?.byProject.benfica, 11500)
  assert.ok(Math.abs(costUSD('claude-opus-5-5', [1e6, 0, 0, 0]) - 5) < 1e-9)
  assert.ok(Math.abs(costUSD('mystery', [0, 1e6, 0, 0]) - 25) < 1e-9)
})

test('reads are revalidated, so a prompt just written is not hidden by the browser cache', async () => {
  let init: RequestInit | undefined
  const gh = new GitHub('t', 'o/r', async (_url, i) => {
    init = i
    return new Response('[]')
  })
  await gh.issues({ state: 'open' })
  assert.equal(init?.cache, 'no-cache')
})

test('an Agent run link is kept as the session and found in comments', () => {
  const run = 'https://github.com/gmestre98/projects-dashboard/actions/runs/42'
  assert.equal(readMarker(writeMarker('b', { session: run })).session, run)
  assert.equal(readMarker(writeMarker('b', { session: 'https://evil.example/x' })).session, null)
  assert.equal(sessionIn(`Started: ${run}`), run)
  assert.equal(sessionIn('Started: https://claude.ai/code/session_1'), 'https://claude.ai/code/session_1')
})
