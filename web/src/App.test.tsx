import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'
import { MockInbox } from './lib/mock.ts'
import { StoreProvider } from './lib/store.tsx'

describe('App', () => {
  beforeEach(() => {
    location.hash = '#/'
    localStorage.clear()
  })

  it('shows what needs you and starts a new prompt from the sheet', async () => {
    const inbox = new MockInbox()
    render(
      <StoreProvider inbox={inbox}>
        <App />
      </StoreProvider>,
    )
    expect(await screen.findByText('Needs you · 2')).toBeInTheDocument()
    expect(screen.getByText('Benfica-Games-Webscrapper')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /New prompt/ }))
    await userEvent.type(
      screen.getByPlaceholderText(/What should the agent do/),
      'Add the rugby games',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Run it' }))
    await waitFor(() =>
      expect([...inbox.store.values()].some((i) => i.title === 'Add the rugby games')),
    )
    const created = [...inbox.store.values()].find((i) => i.title === 'Add the rugby games')!
    expect(created.labels.map((l) => l.name)).toEqual([
      'kind:prompt',
      'project:khiimori',
      'status:queued',
    ])
    expect(await screen.findByText('Add the rugby games')).toBeInTheDocument()
    expect(screen.getByText(/khiimori · Queued, runs when the project is free/)).toBeInTheDocument()
  })

  it('offers the Claude session of a prompt, even when only its timeline has the link', async () => {
    const inbox = new MockInbox()
    const issue = await inbox.createIssue('Lost link', '### Prompt\n\nHi', [
      'kind:prompt',
      'project:khiimori',
      'status:needs-you',
    ])
    inbox.notes.set(issue.number, [
      {
        id: 1,
        body: 'Started: https://claude.ai/code/session_9',
        created_at: new Date().toISOString(),
        user: { login: 'x' },
      },
    ])
    location.hash = `#/i/${issue.number}`
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    render(
      <StoreProvider inbox={inbox}>
        <App />
      </StoreProvider>,
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Open in Claude' }))
    expect(open.mock.calls[0][0]).toBe('https://claude.ai/code/session_9')
    open.mockRestore()
  })

  it('asks for a token when there is none', () => {
    render(
      <StoreProvider>
        <App />
      </StoreProvider>,
    )
    expect(screen.getByText(/Sign in with GitHub/)).toBeInTheDocument()
  })
})
