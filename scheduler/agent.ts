// Starts a released prompt as a run of the Agent workflow in this repo: one GitHub Actions
// job per prompt, with Claude Code signed in to the owner's Claude account.

/** Starts the run for an inbox issue; resolves to the run's link, or null when none came back. */
export type StartAgent = (issue: number, project: string) => Promise<string | null>

export const AGENT_WORKFLOW = 'agent.yml'

/** Links to an Agent run, so the app can open it like a session. */
export const RUN_RE = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+/

export function makeStartAgent(token: string, repo: string, fetcher: typeof fetch = fetch): StartAgent {
  return async (issue, project) => {
    const res = await fetcher(`https://api.github.com/repos/${repo}/actions/workflows/${AGENT_WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main', inputs: { issue: String(issue), project }, return_run_details: true }),
      signal: AbortSignal.timeout(30_000),
    })
    // The status alone: logs are public, so nothing the reply may quote goes in them.
    if (!res.ok) throw new Error(`error ${res.status}`)
    const reply = (await res.json().catch(() => null)) as { html_url?: string } | null
    return reply?.html_url?.match(RUN_RE)?.[0] ?? null
  }
}
