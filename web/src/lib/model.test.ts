import { describe, expect, it } from 'vitest'
import { changedIssue, load, createPrompt, run, approve, saveBudget, updatePrompt } from './api.ts'
import { MockInbox } from './mock.ts'
import {
  activity,
  backlogOf,
  counts,
  countsLine,
  needsYou,
  sessionsOf,
  titleFrom,
  viewOf,
} from './model.ts'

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
    expect(sessions.map((s) => s.title)).not.toContain('Budget rounding') // not started yet
    const backlog = backlogOf(snap.items, 'khiimori')
    expect(backlog.map((i) => i.title)).toEqual([
      'Dark map style', // proposals before scheduled and saved
      'Budget rounding',
      'Cache map tiles per region',
      'Add currency to day totals',
    ])
    expect(countsLine(counts(snap.items, 'khiimori', now))).toBe(
      '1 needs you · 1 working · 1 shipped today · 4 in backlog',
    )
  })

  it('shows every written prompt as backlog until it starts', async () => {
    const inbox = new MockInbox(now, false)
    const base = ['kind:prompt', 'project:benfica']
    inbox.add('Saved', 'x', base)
    inbox.add('Queued', 'x', [...base, 'status:queued'])
    inbox.add('Released', 'x', [...base, 'run'])
    inbox.add('Running', 'x', [...base, 'status:working'])
    const { items } = await load(inbox, now)
    const titles = backlogOf(items, 'benfica').map((i) => i.title)
    expect([...titles].sort()).toEqual(['Queued', 'Released', 'Saved'])
    expect(titles[2]).toBe('Saved')
    expect(backlogOf(items)).toHaveLength(3)
    expect(sessionsOf(items, 'benfica').map((i) => i.title)).toEqual(['Running'])
    expect(countsLine(counts(items, 'benfica', now))).toBe('1 working · 3 in backlog')
  })

  it('makes short titles from prompts', () => {
    expect(titleFrom('  Fix the futsal times\nmore detail')).toBe('Fix the futsal times')
    expect(titleFrom('x'.repeat(100))).toHaveLength(68)
  })
})

describe('actions', () => {
  it('keeps a prompt just written when the list does not have it yet', async () => {
    const inbox = new MockInbox(now, false)
    const created = await createPrompt(inbox, { project: 'benfica', prompt: 'New', mode: 'run' })
    inbox.issues = async () => []
    expect((await load(inbox, now)).items).toHaveLength(0)
    const snap = await load(inbox, now, changedIssue(created))
    expect(snap.items.map((i) => i.title)).toEqual(['New'])
  })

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
    expect(names(ran)).toEqual(['kind:prompt', 'project:benfica', 'run']) // the project is free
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

describe('running and editing', () => {
  const names = (i: { labels: { name: string }[] }) => i.labels.map((l) => l.name)
  const base = { project: 'benfica', prompt: 'P' }

  it('starts at once only when the project is free', async () => {
    const inbox = new MockInbox(now, false)
    const first = await createPrompt(inbox, { ...base, mode: 'run' }, now)
    const second = await createPrompt(inbox, { ...base, mode: 'run' }, now)
    const other = await createPrompt(inbox, { ...base, project: 'khiimori', mode: 'run' }, now)
    expect(names(first)).toContain('run')
    expect(names(second)).toContain('status:queued')
    expect(names(other)).toContain('run')
    inbox.files['config/budgets.json'] = { projects: { 'workout-log': { paused: true } } }
    const held = await createPrompt(inbox, { ...base, project: 'workout-log', mode: 'run' }, now)
    expect(names(held)).toContain('status:queued')
  })

  it('edits a saved prompt and turns it into a recurring one', async () => {
    const inbox = new MockInbox(now, false)
    const raw = await createPrompt(inbox, { ...base, mode: 'save' }, now)
    const item = (await load(inbox, now)).items[0]
    const edited = await updatePrompt(
      inbox,
      item,
      { ...base, prompt: 'Better words', mode: 'repeat', repeat: 'daily 08:00' },
      now,
    )
    expect(edited.number).toBe(raw.number)
    expect(names(edited)).toEqual(['kind:recurring', 'project:benfica'])
    expect(edited.body).toContain('Better words')
    expect(edited.body).toContain('"nextRun":"2026-12-19T08:00:00.000Z"')
  })

  it('refuses to edit a prompt an agent already started', async () => {
    const inbox = new MockInbox(now, false)
    const raw = await createPrompt(inbox, { ...base, mode: 'save' }, now)
    const item = (await load(inbox, now)).items[0]
    await inbox.updateIssue(raw.number, { labels: ['kind:prompt', 'status:working'] })
    await expect(updatePrompt(inbox, item, { ...base, mode: 'save' }, now)).rejects.toThrow(
      /started/,
    )
  })

  it('counts runs and shipped changes', async () => {
    const snap = await load(new MockInbox(now), now)
    expect(activity(snap.items, 'khiimori', '2026-12-18', '2026-12-18')).toEqual({
      runs: 0,
      shipped: 1,
    })
  })
})
