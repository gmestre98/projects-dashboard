// Starts a project's own Claude Code task through its API trigger: one new session per prompt.
// Each task's URL and token sit in an inbox secret named after the project.

const VERSION = '2023-06-01'
const BETA = 'experimental-cc-routine-2026-04-01'

export interface Task {
  id: string
  token: string
}

/** Starts a session for an inbox issue; resolves to the session link, or null when none came back. */
export type StartTask = (task: Task, issue: number, title: string) => Promise<string | null>

export const secretName = (slug: string) => `CLAUDE_TASK_${slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`

/** Reads the Fire URL and token from whatever was pasted together into the secret. */
export function readTask(secret: string | undefined): Task | null {
  const id = secret?.match(/trig_[A-Za-z0-9]+/)?.[0]
  const token = secret?.match(/sk-ant-[A-Za-z0-9_-]+/)?.[0]
  return id && token ? { id, token } : null
}

/** The projects that have their own task, by slug. */
export function tasksFrom(env: Record<string, string | undefined>, slugs: string[]): Map<string, Task> {
  const out = new Map<string, Task>()
  for (const slug of slugs) {
    const task = readTask(env[secretName(slug)])
    if (task) out.set(slug, task)
  }
  return out
}

export function makeStartTask(fetcher: typeof fetch = fetch): StartTask {
  return async (task, issue, title) => {
    const res = await fetcher(`https://api.anthropic.com/v1/claude_code/routines/${task.id}/fire`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${task.token}`,
        'anthropic-version': VERSION,
        'anthropic-beta': BETA,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: `Inbox issue #${issue}: ${title}` }),
      signal: AbortSignal.timeout(30_000),
    })
    // The status alone: logs are kept free of anything the reply may quote.
    if (!res.ok) throw new Error(`error ${res.status}`)
    const reply = (await res.json().catch(() => null)) as { claude_code_session_url?: string } | null
    return reply?.claude_code_session_url ?? null
  }
}
