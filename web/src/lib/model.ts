// View helpers: what needs the owner, in which order, with which words.

import type { Item } from '../../../shared/issues.ts'
import { describeRule } from '../../../shared/recurrence.ts'
import { lisbonDay } from '../../../shared/time.ts'

export type Tone = 'needs' | 'working' | 'shipped' | 'quiet'

export interface View {
  label: string
  tone: Tone
  rank: number // lower = more urgent
}

export function viewOf(item: Item): View {
  if (!item.open)
    return item.closedAs === 'shipped'
      ? { label: 'Shipped', tone: 'shipped', rank: 6 }
      : { label: 'Dropped', tone: 'quiet', rank: 7 }
  if (item.status === 'needs-you') return { label: 'Needs you', tone: 'needs', rank: 0 }
  if (item.status === 'failed') return { label: 'Failed', tone: 'needs', rank: 1 }
  if (item.status === 'working') return { label: 'Working', tone: 'working', rank: 2 }
  if (item.running) return { label: 'Starting', tone: 'working', rank: 2 }
  if (item.status === 'queued') return { label: 'Queued', tone: 'working', rank: 2 }
  if (item.status === 'proposed') return { label: 'Proposed', tone: 'quiet', rank: 3 }
  if (item.status === 'scheduled')
    return { label: item.runAt ? `Scheduled · ${item.runAt}` : 'Scheduled', tone: 'quiet', rank: 4 }
  if (item.kind === 'recurring')
    return {
      label:
        item.status === 'paused' ? 'Paused' : item.repeat ? describeRule(item.repeat) : 'Recurring',
      tone: 'quiet',
      rank: 5,
    }
  return { label: 'Saved', tone: 'quiet', rank: 5 }
}

export const isWork = (i: Item) => i.kind === 'prompt' || i.kind === 'session'

/** Sessions tab: anything that ran or is running, plus scheduled prompts. */
export function sessionsOf(items: Item[], project: string): Item[] {
  return items
    .filter((i) => i.project === project && isWork(i))
    .filter((i) => !i.open || i.status || i.running)
    .filter((i) => i.status !== 'proposed')
    .sort((a, b) => viewOf(a).rank - viewOf(b).rank || b.updatedAt.localeCompare(a.updatedAt))
}

/** Backlog: open prompts that never ran; agents' proposals first. */
export function backlogOf(items: Item[], project: string): Item[] {
  return items
    .filter(
      (i) =>
        i.project === project &&
        i.kind === 'prompt' &&
        i.open &&
        !i.running &&
        (!i.status || i.status === 'proposed'),
    )
    .sort(
      (a, b) =>
        Number(b.status === 'proposed') - Number(a.status === 'proposed') ||
        b.createdAt.localeCompare(a.createdAt),
    )
}

export const recurringOf = (items: Item[], project: string) =>
  items.filter((i) => i.project === project && i.kind === 'recurring' && i.open)

export function needsYou(items: Item[]): Item[] {
  return items
    .filter((i) => i.open && isWork(i) && (i.status === 'needs-you' || i.status === 'failed'))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function counts(items: Item[], project: string, now: Date) {
  const mine = items.filter((i) => i.project === project && isWork(i))
  const today = lisbonDay(now)
  return {
    needsYou: mine.filter((i) => i.open && (i.status === 'needs-you' || i.status === 'failed'))
      .length,
    working: mine.filter((i) => i.open && (i.status === 'working' || i.running)).length,
    shippedToday: mine.filter(
      (i) => i.closedAs === 'shipped' && i.closedAt && lisbonDay(new Date(i.closedAt)) === today,
    ).length,
    queued:
      backlogOf(items, project).length +
      mine.filter((i) => i.open && i.status === 'scheduled').length,
  }
}

export function countsLine(c: ReturnType<typeof counts>): string {
  const parts: string[] = []
  if (c.needsYou) parts.push(`${c.needsYou} needs you`)
  if (c.working) parts.push(`${c.working} working`)
  if (c.shippedToday) parts.push(`${c.shippedToday} shipped today`)
  if (c.queued) parts.push(`${c.queued} queued`)
  return parts.join(' · ') || 'Nothing running'
}

export function topTone(c: ReturnType<typeof counts>): Tone {
  if (c.needsYou) return 'needs'
  if (c.working) return 'working'
  if (c.shippedToday) return 'shipped'
  return 'quiet'
}

export function summaryFor(items: Item[], project: string, day: string): Item | undefined {
  return items.find((i) => i.kind === 'summary' && i.title === `Summary · ${project} · ${day}`)
}

export function ago(iso: string, now: Date): string {
  const min = Math.round((now.getTime() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}

/** First line of a prompt, as an issue title. */
export function titleFrom(prompt: string): string {
  const first = prompt.trim().split('\n')[0].replace(/\s+/g, ' ')
  return first.length > 70 ? `${first.slice(0, 67)}…` : first || 'Untitled prompt'
}
