import { createContext, useContext } from 'react'
import type { InboxApi, Snapshot } from './api.ts'

export interface Store {
  api: InboxApi | null
  snap: Snapshot | null
  error: string | null
  refreshing: boolean
  refresh: () => Promise<void>
  /** Runs an action against the inbox, then reloads. Returns an error message or null. */
  act: (fn: (api: InboxApi) => Promise<unknown>) => Promise<string | null>
  reconnect: (token?: string | null) => Promise<void>
}

export const StoreContext = createContext<Store | null>(null)

export function useStore(): Store {
  const s = useContext(StoreContext)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}
