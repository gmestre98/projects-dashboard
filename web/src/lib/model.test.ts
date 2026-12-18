import { describe, expect, it } from 'vitest'
import { load, createPrompt, run, approve, saveBudget } from './api.ts'
import { MockInbox } from './mock.ts'
import { backlogOf, counts, countsLine, needsYou, sessionsOf, titleFrom, viewOf } from './model.ts'

const now = new Date('2026-12-18T12:00:00Z')

describe('model', () => {
  it('orders what needs the owner first and splits sessions from backlog', async () => {
    const snap = await load(new MockInbox(now), now)
    expect(needsYou(snap.items).map((i) => i.title)).toEqual([
      'Currency picker on day totals',
      'Monthly view for stats',
    ])
    const sessions = sessionsOf(snap.items, 'khiimori')
    expect(viewOf(sessions[0]).label).toBe('Needs you')
    expect(sessions.map((s) => s.title)).toContain('Budget rounding')
    const backlog = backlogOf(snap.items, 'khiimori')
    expect(backlog[0].title).toBe('Dark map style') // proposals first
    expect(backlog).toHaveLength(3)
    expect(countsLine(counts(snap.items, 'khiimori', now))).toBe(
      '1 needs you · 1 working · 1 shipped today · 4 queued',
    )
  })

  it('makes short titles from prompts', () => {
    expect(titleFrom('  Fix the futsal times\nmore detail')).toBe('Fix the futsal times')
    expect(titleFrom('x'.repeat(100))).toHaveLength(68)
  })
})

describe('actions', () => {
  it('labels a new prompt by mode', async () => {
    const inbox = new MockInbox(now, false)
    const saved = await createPrompt(
      inbox,
      { project: 'benfica', prompt: 'Save me', mode: 'save' },
      now,
    )
    const ran = await createPrompt(
      inbox,
      { project: 'benfica', prompt: 'Run me', mode: 'run' },
      now,
    )
    const later = await createPrompt(
      inbox,
      { project: 'benfica', prompt: 'Later', mode: 'schedule', runAt: '2026-12-19 08:00' },
      now,
    )
    const rec = await createPrompt(
      inbox,
      { project: 'benfica', prompt: 'Daily', mode: 'repeat', repeat: 'weekdays 08:00' },
      now,
    )
    const names = (i: { labels: { name: string }[] }) => i.labels.map((l) => l.name)
    expect(names(saved)).toEqual(['kind:prompt', 'project:benfica'])
    expect(names(ran)).toEqual(['kind:prompt', 'project:benfica', 'status:queued'])
    expect(names(later)).toEqual(['kind:prompt', 'project:benfica', 'status:scheduled'])
    expect(later.body).toContain('### Run at\n\n2026-12-19 08:00')
    expect(names(rec)).toEqual(['kind:recurring', 'project:benfica'])
    expect(rec.body).toContain('"nextRun":"2026-12-21T08:00:00.000Z"')
    await expect(
      createPrompt(inbox, { project: 'b', prompt: 'x', mode: 'repeat', repeat: 'sometimes' }, now),
    ).rejects.toThrow(/Use "daily/)
  })

  it('runs, approves and budgets', async () => {
    const inbox = new MockInbox(now)
    const snap = await load(inbox, now)
    const proposal = snap.items.find((i) => i.status === 'proposed')!
    await approve(inbox, proposal)
    expect((await inbox.issue(proposal.number)).labels.map((l) => l.name)).toEqual([
      'kind:prompt',
      'project:khiimori',
    ])
    await run(inbox, { ...proposal, status: null })
    expect((await inbox.issue(proposal.number)).labels.map((l) => l.name)).toContain(
      'status:queued',
    )
    const budgets = await saveBudget(inbox, snap, 'benfica', { paused: true })
    expect(budgets.projects.benfica).toEqual({ weeklyTokens: 500000, paused: true })
  })
})
