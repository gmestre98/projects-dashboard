// Runs in the inbox on every issue label or close event and sends the owner a push when
// an agent needs him, failed, or shipped; started by hand from Settings it sends a test.
// A push carries the project, the issue number and the session link, never prompt text.

import { readFileSync } from 'node:fs'
import { readMarker, toItem, type RawIssue } from '../shared/issues.ts'
import { INBOX_REPO, type BudgetsFile } from '../shared/config.ts'
import { GitHub } from '../shared/github.ts'
import { makePush, type DevicesFile, type PushFn } from './push.ts'

interface IssueEvent {
  action: string
  label?: { name: string }
  issue: RawIssue
}

export interface Notice {
  title: string
  body: string
  kind: string
  link: string // the session, or empty: the app then opens the prompt itself
  issue: number
}

export function noticeFor(event: IssueEvent, budgets?: BudgetsFile): Notice | null {
  const item = toItem(event.issue)
  if (item.kind !== 'prompt' && item.kind !== 'session') return null
  if (item.project && budgets?.projects?.[item.project]?.notify === false) return null
  const project = item.project ?? 'project'
  const marker = readMarker(event.issue.body)
  const link = typeof marker.session === 'string' ? marker.session : ''
  const body = `${item.kind === 'prompt' ? 'Prompt' : 'Session'} #${item.number}`
  const issue = item.number
  if (event.action === 'labeled' && event.label?.name === 'status:needs-you')
    return { title: `${project} · needs you`, body, kind: 'needs-you', link, issue }
  if (event.action === 'labeled' && event.label?.name === 'status:failed')
    return { title: `${project} · failed`, body, kind: 'failed', link, issue }
  if (event.action === 'closed' && event.issue.state_reason !== 'not_planned' && item.marker.session !== undefined)
    return { title: `${project} · shipped`, body, kind: 'shipped', link: '', issue }
  return null
}

export async function notify(event: IssueEvent, push: PushFn, budgets?: BudgetsFile) {
  const n = noticeFor(event, budgets)
  if (n) await push(n.title, n.body, n.kind, n.link, n.issue)
  return n
}

if (process.argv[1]?.endsWith('notify.ts')) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as Partial<IssueEvent>
  const gh = new GitHub(process.env.INBOX_TOKEN ?? '', process.env.INBOX_REPO || INBOX_REPO)
  const devices = (await gh.readJson<DevicesFile>('config/devices.json'))?.data.devices ?? []
  const key = process.env.PD_FCM_SERVICE_ACCOUNT
  const push = makePush(key, devices.map((d) => d.token))
  if (event.issue) {
    const budgets = (await gh.readJson<BudgetsFile>('config/budgets.json'))?.data
    const sent = await notify(event as IssueEvent, push, budgets)
    console.log(sent ? `push: ${sent.kind} #${event.issue.number}` : 'no push')
  } else {
    if (!key) throw new Error('The Firebase key (PD_FCM_SERVICE_ACCOUNT) is not set in this repository.')
    if (!devices.length) throw new Error('No phone is registered. Turn notifications on in the app first.')
    await push('Projects', 'Notifications work on this phone.', 'test')
    console.log(`test push to ${devices.length} phone(s)`)
  }
}
