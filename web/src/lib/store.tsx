import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { changedIssue, load, makeInbox, readCache, type InboxApi, type Snapshot } from './api.ts'
import type { RawIssue } from '../../../shared/issues.ts'
import { MockInbox } from './mock.ts'
import { note } from './diag.ts'
import { getToken } from './settings.ts'
import { StoreContext } from './storeContext.ts'

const REFRESH_MS = 60_000
const mockMode = () => import.meta.env.VITE_USE_MOCK === 'true'

export function StoreProvider({ children, inbox }: { children: ReactNode; inbox?: InboxApi }) {
  const [api, setApi] = useState<InboxApi | null>(
    () => inbox ?? (mockMode() ? new MockInbox() : null),
  )
  // Last data shown at once on open (offline too), then refreshed.
  const [snap, setSnap] = useState<Snapshot | null>(() =>
    inbox || mockMode() ? null : readCache(),
  )
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const reconnect = useCallback(
    async (fresh?: string | null) => {
      if (inbox || mockMode()) return
      const token = fresh !== undefined ? fresh : await getToken()
      setApi(token ? makeInbox(token) : null)
    },
    [inbox],
  )

  const reload = useCallback(
    async (changed?: RawIssue) => {
      if (!api) return
      setRefreshing(true)
      try {
        setSnap(await load(api, new Date(), changed))
        setError(null)
      } catch (e) {
        setError((e as Error).message)
      } finally {
        setRefreshing(false)
      }
    },
    [api],
  )
  const refresh = useCallback(() => reload(), [reload])

  const act = useCallback(
    async (fn: (api: InboxApi) => Promise<unknown>) => {
      if (!api) return 'Add your GitHub token in Settings first.'
      try {
        await reload(changedIssue(await fn(api)))
        return null
      } catch (e) {
        return (e as Error).message
      }
    },
    [api, reload],
  )

  useEffect(() => {
    getToken().then(
      (token) => {
        if (!inbox && !mockMode()) setApi(token ? makeInbox(token) : null)
      },
      () => undefined,
    )
  }, [inbox])

  useEffect(() => {
    if (!api) return
    let live = true
    load(api).then(
      (s) => {
        note(`inbox loaded: ${s.projects.length} projects`)
        if (live) {
          setSnap(s)
          setError(null)
        }
      },
      (e: Error) => {
        note(`inbox failed: ${e.message}`)
        if (live) setError(e.message)
      },
    )
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, REFRESH_MS)
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [api, refresh])

  const value = useMemo(
    () => ({ api, snap, error, refreshing, refresh, act, reconnect }),
    [api, snap, error, refreshing, refresh, act, reconnect],
  )
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}
