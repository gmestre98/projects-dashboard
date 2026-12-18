import assert from 'node:assert/strict'
import { test } from 'node:test'
import { writeMarker, type RawIssue } from '../shared/issues.ts'
import { noticeFor } from './notify.ts'

const issue = (labels: string[], over: Partial<RawIssue> = {}): RawIssue => ({
  number: 7,
  title: 'Currency picker',
  body: writeMarker('### Prompt\n\nx', { session: 'https://claude.ai/code/session_1' }),
  state: 'open',
  labels: labels.map((name) => ({ name })),
  created_at: '',
  updated_at: '',
  closed_at: null,
  html_url: 'https://github.com/x/7',
  ...over,
})

test('needs-you and failed labels push with the session link', () => {
  const n = noticeFor({ action: 'labeled', label: { name: 'status:needs-you' }, issue: issue(['kind:prompt', 'project:khiimori', 'status:needs-you']) })
  assert.deepEqual(n, { title: 'khiimori · needs you', body: 'Prompt #7', kind: 'needs-you', link: 'https://claude.ai/code/session_1', issue: 7 })
  assert.equal(noticeFor({ action: 'labeled', label: { name: 'status:failed' }, issue: issue(['kind:session', 'project:benfica']) })?.kind, 'failed')
})

test('shipped pushes; dropped, other labels and summaries do not', () => {
  assert.equal(noticeFor({ action: 'closed', issue: issue(['kind:prompt', 'project:benfica'], { state: 'closed', state_reason: 'completed' }) })?.kind, 'shipped')
  assert.equal(noticeFor({ action: 'closed', issue: issue(['kind:prompt'], { state: 'closed', state_reason: 'not_planned' }) }), null)
  assert.equal(noticeFor({ action: 'labeled', label: { name: 'status:working' }, issue: issue(['kind:prompt']) }), null)
  assert.equal(noticeFor({ action: 'closed', issue: issue(['kind:summary'], { state: 'closed' }) }), null)
  assert.equal(noticeFor({ action: 'closed', issue: issue(['kind:prompt'], { state: 'closed', body: 'never ran' }) }), null)
})

test('a muted project sends nothing, and no push carries the title', () => {
  const event = { action: 'labeled', label: { name: 'status:failed' }, issue: issue(['kind:prompt', 'project:khiimori', 'status:failed']) }
  assert.equal(noticeFor(event, { projects: { khiimori: { notify: false } } }), null)
  assert.doesNotMatch(JSON.stringify(noticeFor(event, { projects: {} })), /Currency/)
})
