// Runs in the inbox on every issue label or close event and sends the owner a push when
// an agent needs him, failed, or shipped. Pushes come only from here, so the Firebase
// key lives in one GitHub secret and never in agent sessions.

import { readFileSync } from 'node:fs'
import { readMarker, toItem, type RawIssue } from '../shared/issues.ts'
import { INBOX_REPO } from '../shared/config.ts'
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
  link: string
}

export function noticeFor(event: IssueEvent): Notice | null {
  const item = toItem(event.issue)
  if (item.kind !== 'prompt' && item.kind !== 'session') return null
  const project = item.project ?? 'project'
  const marker = readMarker(event.issue.body)
  const link = typeof marker.session === 'string' ? marker.session : event.issue.html_url
  if (event.action === 'labeled' && event.label?.name === 'status:needs-you')
    return { title: `${project} · needs you`, body: item.title, kind: 'needs-you', link }
  if (event.action === 'labeled' && event.label?.name === 'status:failed')
    return { title: `${project} · failed`, body: item.title, kind: 'failed', link }
  if (event.action === 'closed' && event.issue.state_reason !== 'not_planned' && item.marker.session !== undefined)
    return { title: `${project} · shipped`, body: item.title, kind: 'shipped', link: event.issue.html_url }
  return null
}

export async function notify(event: IssueEvent, push: PushFn) {
  const n = noticeFor(event)
  if (n) await push(n.title, n.body, n.kind, n.link)
  return n
}

if (process.argv[1]?.endsWith('notify.ts')) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as IssueEvent
  const gh = new GitHub(process.env.INBOX_TOKEN ?? '', process.env.INBOX_REPO || INBOX_REPO)
  const devices = (await gh.readJson<DevicesFile>('config/devices.json'))?.data.devices ?? []
  const sent = await notify(event, makePush(process.env.PD_FCM_SERVICE_ACCOUNT, devices.map((d) => d.token)))
  console.log(sent ? `push: ${sent.kind} #${event.issue.number}` : 'no push')
}
