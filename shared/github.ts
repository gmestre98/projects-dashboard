// Minimal GitHub REST client over fetch, used by the app and the scheduler.

import type { RawIssue } from './issues.ts'

export class GitHubError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export class GitHub {
  readonly repo: string
  private token: string
  private fetcher: typeof fetch

  constructor(token: string, repo: string, fetcher: typeof fetch = (...a) => fetch(...a)) {
    this.token = token
    this.repo = repo
    this.fetcher = fetcher
  }

  async req<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetcher(path.startsWith('http') ? path : `https://api.github.com${path}`, {
      method,
      // GitHub lets browsers reuse a list for 60 s, which hid prompts just written.
      cache: 'no-cache',
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new GitHubError(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`, res.status)
    }
    if (res.status === 204) return undefined as T
    const text = await res.text()
    return (text ? JSON.parse(text) : undefined) as T
  }

  /** All issues (not PRs) matching the query, following pagination up to `max`. */
  async issues(query: Record<string, string>, max = 500): Promise<RawIssue[]> {
    const out: RawIssue[] = []
    for (let page = 1; out.length < max; page++) {
      const q = new URLSearchParams({ state: 'all', per_page: '100', ...query, page: String(page) })
      const batch = await this.req<RawIssue[]>('GET', `/repos/${this.repo}/issues?${q}`)
      out.push(...batch.filter((i) => !i.pull_request))
      if (batch.length < 100) break
    }
    return out
  }

  issue(n: number) {
    return this.req<RawIssue>('GET', `/repos/${this.repo}/issues/${n}`)
  }

  createIssue(title: string, body: string, labels: string[]) {
    return this.req<RawIssue>('POST', `/repos/${this.repo}/issues`, { title, body, labels })
  }

  updateIssue(n: number, fields: Record<string, unknown>) {
    return this.req<RawIssue>('PATCH', `/repos/${this.repo}/issues/${n}`, fields)
  }

  comment(n: number, body: string) {
    return this.req('POST', `/repos/${this.repo}/issues/${n}/comments`, { body })
  }

  comments(n: number) {
    return this.req<{ id: number; body: string; created_at: string; user: { login: string } }[]>(
      'GET',
      `/repos/${this.repo}/issues/${n}/comments?per_page=100`,
    )
  }

  async readJson<T>(path: string): Promise<{ data: T; sha: string } | null> {
    try {
      const meta = await this.req<{ content: string; sha: string }>('GET', `/repos/${this.repo}/contents/${path}`)
      const text = new TextDecoder().decode(Uint8Array.from(atob(meta.content.replace(/\n/g, '')), (c) => c.charCodeAt(0)))
      return { data: JSON.parse(text) as T, sha: meta.sha }
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null
      throw e
    }
  }

  writeJson(path: string, data: unknown, sha: string | undefined, message: string) {
    const bytes = new TextEncoder().encode(JSON.stringify(data, null, 2) + '\n')
    const content = btoa(String.fromCharCode(...bytes))
    return this.req('PUT', `/repos/${this.repo}/contents/${path}`, { message, content, sha })
  }

  startWorkflow(file: string) {
    return this.req('POST', `/repos/${this.repo}/actions/workflows/${file}/dispatches`, { ref: 'main' })
  }

  /** Deletes an issue for good (GraphQL; needs admin rights on the repo). */
  async deleteIssue(n: number) {
    const issue = await this.req<{ node_id: string }>('GET', `/repos/${this.repo}/issues/${n}`)
    const res = await this.req<{ errors?: { message: string }[] }>('POST', '/graphql', {
      query: 'mutation($id: ID!) { deleteIssue(input: { issueId: $id }) { clientMutationId } }',
      variables: { id: issue.node_id },
    })
    if (res.errors?.length) throw new GitHubError(res.errors[0].message, 403)
  }

  async ensureLabel(name: string, color: string, description: string) {
    try {
      await this.req('POST', `/repos/${this.repo}/labels`, { name, color, description })
    } catch (e) {
      if (!(e instanceof GitHubError && e.status === 422)) throw e
      await this.req('PATCH', `/repos/${this.repo}/labels/${encodeURIComponent(name)}`, { color, description })
    }
  }
}
