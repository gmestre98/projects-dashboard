// Runs every 30 minutes in GitHub Actions. Queues due and recurring prompts, releases at
// most one queued prompt per project once its previous prompt finished, holds back
// paused or over-budget projects, warns at 80% of a budget, and writes the daily summary.
// Logs only issue numbers: this repo is public, the inbox is private.

import { DEFAULT_PROJECTS, type BudgetsFile, type ProjectsFile } from '../shared/config.ts'
import type { GitHub } from '../shared/github.ts'
import { QUEUED, RUN_LABEL, promptBody, toItem, withStatus, writeMarker, type Item, type RawIssue } from '../shared/issues.ts'
import { nextRun } from '../shared/recurrence.ts'
import { lisbonDay, lisbonParts, parseLisbon, weekStart } from '../shared/time.ts'
import { formatTokens, projectTokens, totalTokens, usageOf } from '../shared/usage.ts'

export type Push = (title: string, body: string, kind: string) => Promise<void>

export interface Inbox {
  issues: GitHub['issues']
  createIssue: GitHub['createIssue']
  updateIssue: GitHub['updateIssue']
  comment: GitHub['comment']
  readJson: GitHub['readJson']
}

export const SUMMARY_AT = { hour: 21, minute: 30 }

interface Ctx {
  gh: Inbox
  now: Date
  push: Push
  log: (msg: string) => void
  raw: Map<number, RawIssue>
  items: Item[]
  budgets: BudgetsFile
  projects: ProjectsFile
}

function labelsOf(ctx: Ctx, n: number): string[] {
  return (ctx.raw.get(n)?.labels ?? []).map((l) => l.name)
}

/** Why a project may not start new runs right now, or null. */
export function blockReason(ctx: Pick<Ctx, 'budgets' | 'items' | 'now'>, project: string): string | null {
  const b = ctx.budgets.projects?.[project]
  if (b?.paused) return 'the project is paused'
  if (!b?.weeklyTokens) return null
  const used = projectTokens(ctx.items, project, weekStart(ctx.now))
  return used >= b.weeklyTokens ? `the weekly budget is spent (${formatTokens(used)} of ${formatTokens(b.weeklyTokens)})` : null
}

async function startScheduled(ctx: Ctx) {
  for (const item of ctx.items) {
    if (!item.open || item.status !== 'scheduled' || !item.project || !item.runAt) continue
    const at = parseLisbon(item.runAt)
    if (!at) {
      await ctx.gh.comment(item.number, `Couldn't read the run time "${item.runAt}". Use the format 2026-12-19 08:00.`)
      await ctx.gh.updateIssue(item.number, { labels: withStatus(labelsOf(ctx, item.number), 'status:failed') })
      continue
    }
    if (at > ctx.now) continue
    const reason = blockReason(ctx, item.project)
    if (reason) {
      if (!item.marker.heldFor) {
        await ctx.gh.comment(item.number, `Held back: ${reason}. It starts once that changes.`)
        const raw = ctx.raw.get(item.number)!
        await ctx.gh.updateIssue(item.number, { body: writeMarker(raw.body, { ...item.marker, heldFor: reason }) })
      }
      continue
    }
    await ctx.gh.updateIssue(item.number, { labels: withStatus(labelsOf(ctx, item.number), QUEUED) })
    ctx.log(`queued scheduled #${item.number}`)
  }
}

async function startRecurring(ctx: Ctx) {
  for (const t of ctx.items) {
    if (!t.open || t.kind !== 'recurring' || t.status === 'paused' || !t.project || !t.repeat) continue
    const raw = ctx.raw.get(t.number)!
    let next: Date | null
    try {
      next = t.marker.nextRun ? new Date(t.marker.nextRun) : nextRun(t.repeat, new Date(t.createdAt))
    } catch (e) {
      await ctx.gh.comment(t.number, `Couldn't read the repeat rule: ${(e as Error).message}.`)
      await ctx.gh.updateIssue(t.number, { labels: withStatus(labelsOf(ctx, t.number), 'status:paused') })
      continue
    }
    if (!next || next > ctx.now) {
      if (next && !t.marker.nextRun) await ctx.gh.updateIssue(t.number, { body: writeMarker(raw.body, { ...t.marker, nextRun: next.toISOString() }) })
      continue
    }
    const following = nextRun(t.repeat, ctx.now)?.toISOString()
    const previous = typeof t.marker.lastRun === 'number' ? ctx.items.find((i) => i.number === t.marker.lastRun) : undefined
    const reason = previous?.open ? `run #${previous.number} is still open` : blockReason(ctx, t.project)
    if (reason) {
      await ctx.gh.comment(t.number, `Skipped the run due ${next.toISOString().slice(0, 16)}Z: ${reason}.`)
      await ctx.gh.updateIssue(t.number, { body: writeMarker(raw.body, { ...t.marker, nextRun: following }) })
      continue
    }
    const runs = (t.marker.runs ?? 0) + 1
    const created = await ctx.gh.createIssue(
      `${t.title} · run ${runs}`,
      writeMarker(promptBody(t.prompt), { template: t.number }),
      ['kind:prompt', `project:${t.project}`, QUEUED],
    )
    await ctx.gh.updateIssue(t.number, {
      body: writeMarker(raw.body, { ...t.marker, nextRun: following, runs, lastRun: created.number }),
    })
    ctx.log(`opened run #${created.number} from recurring #${t.number}`)
  }
}

/** A project is busy while a prompt of it is released, running or waiting on the owner. */
export function busyProjects(items: Item[]): Set<string> {
  const busy = new Set<string>()
  for (const i of items)
    if (i.open && i.project && (i.running || i.status === 'working' || i.status === 'needs-you')) busy.add(i.project)
  return busy
}

/** Releases the oldest queued prompt of every free project to the runner. */
async function releaseQueued(ctx: Ctx) {
  const open = (await ctx.gh.issues({ state: 'open' })).map((r) => {
    ctx.raw.set(r.number, r)
    return toItem(r)
  })
  const busy = busyProjects(open)
  const queued = open.filter((i) => i.status === 'queued' && i.project).sort((a, b) => a.number - b.number)
  for (const item of queued) {
    const project = item.project!
    if (busy.has(project)) continue
    busy.add(project)
    const reason = blockReason(ctx, project)
    if (reason) {
      if (!item.marker.heldFor) {
        await ctx.gh.comment(item.number, `Held back: ${reason}. It starts once that changes.`)
        await ctx.gh.updateIssue(item.number, { body: writeMarker(ctx.raw.get(item.number)!.body, { ...item.marker, heldFor: reason }) })
      }
      continue
    }
    await ctx.gh.updateIssue(item.number, { labels: withStatus(labelsOf(ctx, item.number), RUN_LABEL) })
    ctx.log(`released #${item.number}`)
  }
}

async function budgetAlerts(ctx: Ctx) {
  const week = weekStart(ctx.now)
  for (const p of ctx.projects.projects) {
    const limit = ctx.budgets.projects?.[p.slug]?.weeklyTokens
    if (!limit) continue
    const used = projectTokens(ctx.items, p.slug, week)
    if (used < 0.8 * limit) continue
    const title = `Budget 80% · ${p.slug} · week of ${week}`
    if (ctx.items.some((i) => i.kind === 'alert' && i.title === title)) continue
    const created = await ctx.gh.createIssue(
      title,
      `${p.name} has used ${formatTokens(used)} of its ${formatTokens(limit)} weekly tokens. New runs stop at 100%.`,
      ['kind:alert', `project:${p.slug}`],
    )
    await ctx.gh.updateIssue(created.number, { state: 'closed', state_reason: 'completed' })
    await ctx.push(`${p.slug} · budget at 80%`, `${formatTokens(used)} of ${formatTokens(limit)} tokens this week`, 'budget')
  }
}

export function summaryText(items: Item[], project: string, day: string): string {
  const mine = items.filter((i) => i.project === project && i.kind !== 'summary' && i.kind !== 'alert')
  const onDay = (ts: string | null) => !!ts && lisbonDay(new Date(ts)) === day
  const shipped = mine.filter((i) => i.closedAs === 'shipped' && onDay(i.closedAt))
  const failed = mine.filter((i) => i.open && i.status === 'failed')
  const waiting = mine.filter((i) => i.open && i.status === 'needs-you')
  const proposed = mine.filter((i) => i.open && i.status === 'proposed')
  const tokens = mine.reduce((n, i) => n + totalTokens(usageOf(i), day, day), 0)
  const list = (xs: Item[]) => xs.map((i) => `- ${i.title} (#${i.number})`).join('\n')
  const parts = [`**${shipped.length} shipped · ${waiting.length} waiting on you · ${failed.length} failed · ${formatTokens(tokens)} tokens**`]
  if (shipped.length) parts.push(`### Shipped\n\n${list(shipped)}`)
  if (waiting.length) parts.push(`### Waiting on you\n\n${list(waiting)}`)
  if (failed.length) parts.push(`### Failed\n\n${list(failed)}`)
  if (proposed.length) parts.push(`### Proposals to approve\n\n${list(proposed)}`)
  if (!shipped.length && !waiting.length && !failed.length && !proposed.length) parts.push('No agent activity today.')
  return parts.join('\n\n') + '\n\n' + writeMarker('', { day, tokens })
}

async function dailySummaries(ctx: Ctx) {
  const t = lisbonParts(ctx.now)
  if (t.hour * 60 + t.minute < SUMMARY_AT.hour * 60 + SUMMARY_AT.minute) return
  const day = lisbonDay(ctx.now)
  for (const p of ctx.projects.projects) {
    const title = `Summary · ${p.slug} · ${day}`
    if (ctx.items.some((i) => i.kind === 'summary' && i.title === title)) continue
    const created = await ctx.gh.createIssue(title, summaryText(ctx.items, p.slug, day), ['kind:summary', `project:${p.slug}`])
    await ctx.gh.updateIssue(created.number, { state: 'closed', state_reason: 'completed' })
    ctx.log(`summary #${created.number}`)
  }
}

export async function runScheduler(gh: Inbox, now: Date, push: Push, log: (m: string) => void = () => {}) {
  const since = `${weekStart(now)}T00:00:00Z`
  const [open, recent, budgets, projects] = await Promise.all([
    gh.issues({ state: 'open' }),
    gh.issues({ state: 'all', since }),
    gh.readJson<BudgetsFile>('config/budgets.json'),
    gh.readJson<ProjectsFile>('config/projects.json'),
  ])
  const raw = new Map<number, RawIssue>()
  for (const i of [...recent, ...open]) raw.set(i.number, i)
  const ctx: Ctx = {
    gh,
    now,
    push,
    log,
    raw,
    items: [...raw.values()].map(toItem),
    budgets: budgets?.data ?? { projects: {} },
    projects: projects?.data ?? DEFAULT_PROJECTS,
  }
  await startScheduled(ctx)
  await startRecurring(ctx)
  await releaseQueued(ctx)
  await budgetAlerts(ctx)
  await dailySummaries(ctx)
}
