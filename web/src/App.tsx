import { useEffect, useRef, useState } from 'react'
import type { Item } from '../../shared/issues.ts'
import { registerDevice } from './lib/api.ts'
import { note } from './lib/diag.ts'
import { parentOf } from './lib/model.ts'
import { listenForBack, rememberPush, renewedPushToken } from './lib/native.ts'
import { findUpdate, type Update } from './lib/update.ts'
import { useStore } from './lib/storeContext.ts'
import { Home } from './screens/Home.tsx'
import { ItemDetail } from './screens/ItemDetail.tsx'
import { NewPrompt } from './screens/NewPrompt.tsx'
import { ProjectScreen } from './screens/Project.tsx'
import { Settings } from './screens/Settings.tsx'
import { Usage } from './screens/Usage.tsx'

function useHash() {
  const [hash, setHash] = useState(() => location.hash || '#/')
  useEffect(() => {
    const on = () => {
      setHash(location.hash || '#/')
      window.scrollTo?.(0, 0)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])
  return now
}

/** Looks for a newer Android build when the app opens or comes back. */
function useUpdate() {
  const [update, setUpdate] = useState<Update | null>(null)
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible')
        findUpdate().then(setUpdate, (e: Error) => note(`update check: ${e.message}`))
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  return update
}

export function App() {
  const hash = useHash()
  const now = useNow()
  const { api, snap } = useStore()
  const [composer, setComposer] = useState<true | Item | null>(null)
  const update = useUpdate()
  const project = hash.match(/^#\/p\/([^/]+)/)?.[1]
  const item = hash.match(/^#\/i\/(\d+)/)?.[1]

  const goBack = useRef<() => boolean>(() => false)
  useEffect(() => {
    goBack.current = () => {
      if (composer) {
        setComposer(null)
        return true
      }
      const owner = snap?.items.find((i) => i.number === Number(item))?.project ?? null
      const up = parentOf(hash, owner)
      if (up) location.hash = up
      return up !== null
    }
  }, [composer, hash, item, snap])
  useEffect(() => listenForBack(() => goBack.current()), [])

  useEffect(() => {
    if (!api) return
    renewedPushToken()
      .then(async (token) => {
        if (!token) return
        await registerDevice(api, token)
        rememberPush(token)
      })
      .catch((e: Error) => note(`push token: ${e.message}`))
  }, [api])

  let screen
  if (!api && hash !== '#/settings') {
    screen = (
      <div className="welcome">
        <h1>Projects</h1>
        <p>Sign in with GitHub to see your projects.</p>
        <a className="btn-primary" href="#/settings">
          Sign in
        </a>
      </div>
    )
  } else if (hash === '#/settings') screen = <Settings />
  else if (hash === '#/usage') screen = <Usage now={now} />
  else if (project)
    screen = (
      <ProjectScreen slug={decodeURIComponent(project)} now={now} onNew={() => setComposer(true)} />
    )
  else if (item) screen = <ItemDetail number={Number(item)} now={now} onEdit={setComposer} />
  else screen = <Home now={now} onNew={() => setComposer(true)} update={update} />

  return (
    <main className="app">
      {screen}
      {composer && (
        <NewPrompt
          defaultProject={project}
          edit={composer === true ? undefined : composer}
          now={now}
          onClose={() => setComposer(null)}
        />
      )}
    </main>
  )
}
