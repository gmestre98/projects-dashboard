import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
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
    await userEvent.click(screen.getByRole('button', { name: 'Queue it' }))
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

  it('asks for a token when there is none', () => {
    render(
      <StoreProvider>
        <App />
      </StoreProvider>,
    )
    expect(screen.getByText(/Sign in with GitHub/)).toBeInTheDocument()
  })
})
