// Runs every 30 minutes in GitHub Actions. Queues due and recurring prompts, releases at
// most one queued prompt per project once its previous prompt finished, holds back
// paused or over-budget projects, warns at 80% of a budget, and writes the daily summary.
// Logs only issue numbers: this repo is public, the inbox is private.

import { DEFAULT_PROJECTS, type BudgetsFile, type ProjectsFile } from '../shared/config.ts'
import type { GitHub } from '../shared/github.ts'
import { QUEUED, RUN_LABEL, busyProjects, promptBody, sessionIn, toItem, withStatus, writeMarker, type Item, type RawIssue } from '../shared/issues.ts'
import { nextRun } from '../shared/recurrence.ts'
import { lisbonDay, lisbonParts, parseLisbon, weekStart } from '../shared/time.ts'
import { formatTokens, projectTokens, totalTokens, usageOf } from '../shared/usage.ts'
import type { StartTask, Task } from './tasks.ts'

export type Push = (title: string, body: string, kind: string, link?: string, issue?: number) => Promise<void>

export interface Inbox {
  issues: GitHub['issues']
  createIssue: GitHub['createIssue']
  updateIssue: GitHub['updateIssue']
  comment: GitHub['comment']
  ensureLabel: GitHub['ensureLabel']
  readJson: GitHub['readJson']
}

/** A run that shows no sign of life for this long has died, or never started. */
export const STALE_HOURS = 6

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
  tasks: Map<string, Task>
  startTask?: StartTask
}

/** Projects with their own Claude Code task, and how to start one. */
export interface Tasks {
  tasks: Map<string, Task>
  startTask: StartTask
}

function labelsOf(ctx: Ctx, n: number): string[] {
  return (ctx.raw.get(n)?.labels ?? []).map((l) => l.name)
}

/** Why a project may not start new runs right now, or null. */
export function blockReason(ctx: Pick<Ctx, 'budgets' | 'items' | 'now'>, project: string): string | null {
  const b = ctx.budgets.projects?.[project]
  if (b?.off) return 'the project is turned off'
  if (b?.paused) return 'the project is paused'
  if (!b?.weeklyTokens) return null
  const used = projectTokens(ctx.items, project, weekStart(ctx.now))
  return used >= b.weeklyTokens ? `the weekly budget is spent (${formatTokens(used)} of ${formatTokens(b.weeklyTokens)})` : null
}

/**
 * Marks an issue failed and tells the owner. The push is sent from here because GitHub
 * starts no workflow (Notify) for a label set by another workflow.
 */
async function fail(ctx: Ctx, item: Item, why: string) {
  await ctx.gh.comment(item.number, why)
  const updated = await ctx.gh.updateIssue(item.number, { labels: withStatus(labelsOf(ctx, item.number), 'status:failed') })
  ctx.raw.set(item.number, updated)
  if (item.project && ctx.budgets.projects?.[item.project]?.notify === false) return
  const link = typeof item.marker.session === 'string' ? item.marker.session : ''
  await ctx.push(`${item.project ?? 'project'} · failed`, `Prompt #${item.number}`, 'failed', link, item.number)
}

/** Runs that died or were never picked up would otherwise block their project for good. */
async function failStale(ctx: Ctx) {
  for (const item of ctx.items) {
    if (!item.open || !(item.running || item.status === 'working')) continue
    if (ctx.now.getTime() - new Date(item.updatedAt).getTime() < STALE_HOURS * 36e5) continue
    const why = item.running
      ? `**Failed**\n\nNo agent picked this up in ${STALE_HOURS} hours. Check its Claude task, then run it again.`
      : `**Failed**\n\nThe session stopped reporting more than ${STALE_HOURS} hours ago. Open it to see where it got to, or run it again.`
    await fail(ctx, item, why)
    ctx.log(`stale #${item.number}`)
  }
}

async function startScheduled(ctx: Ctx) {
  for (const item of ctx.items) {
    if (!item.open || item.status !== 'scheduled' || !item.project || !item.runAt) continue
    const at = parseLisbon(item.runAt)
    if (!at) {
      await fail(ctx, item, `Couldn't read the run time "${item.runAt}". Use the format 2026-12-19 08:00.`)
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
    const updated = await ctx.gh.updateIssue(item.number, { labels: withStatus(labelsOf(ctx, item.number), RUN_LABEL) })
    ctx.raw.set(item.number, updated)
    ctx.log(`released #${item.number}`)
  }
}

/**
 * Starts released prompts of projects that have their own Claude Code task, each in a new
 * session. `run:<slug>` replaces `run` first, so neither the shared runner nor the next pass
 * takes the prompt too. If the start fails, `run` comes back and the shared runner takes it.
 */
async function startReleased(ctx: Ctx) {
  if (!ctx.startTask) return
  for (const raw of [...ctx.raw.values()].sort((a, b) => a.number - b.number)) {
    const item = toItem(raw)
    const task = item.project && ctx.tasks.get(item.project)
    if (!task || !item.open || !labelsOf(ctx, item.number).includes(RUN_LABEL)) continue
    const reason = blockReason(ctx, item.project!)
    if (reason) {
      await ctx.gh.updateIssue(item.number, { labels: withStatus(labelsOf(ctx, item.number), null) })
      await ctx.gh.comment(item.number, `Not started: ${reason}.`)
      continue
    }
    const label = `${RUN_LABEL}:${item.project}`
    await ctx.gh.ensureLabel(label, 'dce1de', "Started in the project's own Claude Code task")
    await ctx.gh.updateIssue(item.number, { labels: withStatus(labelsOf(ctx, item.number), label) })
    let session: string | null
    try {
      session = sessionIn(await ctx.startTask(task, item.number, item.title))
    } catch (e) {
      const why = (e as Error).message
      ctx.log(`could not start #${item.number}: ${why}`)
      await ctx.gh.updateIssue(item.number, {
        labels: withStatus(labelsOf(ctx, item.number), RUN_LABEL),
        body: writeMarker(raw.body, { ...item.marker, startFailed: true }),
      })
      if (!item.marker.startFailed)
        await ctx.gh.comment(item.number, `Couldn't start the project's own Claude Code task (${why}). The shared runner takes this prompt instead.`)
      continue
    }
    ctx.log(`started #${item.number}`)
    // The link shows at once, before the session reports for the first time.
    if (session) await ctx.gh.updateIssue(item.number, { body: writeMarker(raw.body, { ...item.marker, session }) })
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
    if (ctx.budgets.projects?.[p.slug]?.notify === false) continue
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
  const decisions = mine.flatMap((i) =>
    (i.marker.decisions ?? []).filter((d) => d.day === day).map((d) => `- ${d.text} (#${i.number})`),
  )
  const list = (xs: Item[]) => xs.map((i) => `- ${i.title} (#${i.number})`).join('\n')
  const parts = [`**${shipped.length} shipped · ${waiting.length} waiting on you · ${failed.length} failed · ${formatTokens(tokens)} tokens**`]
  if (shipped.length) parts.push(`### Shipped\n\n${list(shipped)}`)
  if (waiting.length) parts.push(`### Waiting on you\n\n${list(waiting)}`)
  if (decisions.length) parts.push(`### Decisions asked\n\n${decisions.join('\n')}`)
  if (failed.length) parts.push(`### Failed\n\n${list(failed)}`)
  if (proposed.length) parts.push(`### Proposals to approve\n\n${list(proposed)}`)
  if (!decisions.length && !shipped.length && !waiting.length && !failed.length && !proposed.length) parts.push('No agent activity today.')
  return parts.join('\n\n') + '\n\n' + writeMarker('', { day, tokens })
}

async function dailySummaries(ctx: Ctx) {
  const t = lisbonParts(ctx.now)
  if (t.hour * 60 + t.minute < SUMMARY_AT.hour * 60 + SUMMARY_AT.minute) return
  const day = lisbonDay(ctx.now)
  for (const p of ctx.projects.projects) {
    if (ctx.budgets.projects?.[p.slug]?.off) continue
    const title = `Summary · ${p.slug} · ${day}`
    if (ctx.items.some((i) => i.kind === 'summary' && i.title === title)) continue
    const created = await ctx.gh.createIssue(title, summaryText(ctx.items, p.slug, day), ['kind:summary', `project:${p.slug}`])
    await ctx.gh.updateIssue(created.number, { state: 'closed', state_reason: 'completed' })
    ctx.log(`summary #${created.number}`)
  }
}

export async function runScheduler(gh: Inbox, now: Date, push: Push, log: (m: string) => void = () => {}, own?: Tasks) {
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
    tasks: own?.tasks ?? new Map(),
    startTask: own?.startTask,
  }
  await failStale(ctx)
  await startScheduled(ctx)
  await startRecurring(ctx)
  await releaseQueued(ctx)
  await startReleased(ctx)
  await budgetAlerts(ctx)
  await dailySummaries(ctx)
}
