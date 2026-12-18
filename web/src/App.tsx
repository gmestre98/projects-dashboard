import { useEffect, useState } from 'react'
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

export function App() {
  const hash = useHash()
  const now = useNow()
  const { api } = useStore()
  const [composer, setComposer] = useState(false)
  const project = hash.match(/^#\/p\/([^/]+)/)?.[1]
  const item = hash.match(/^#\/i\/(\d+)/)?.[1]

  let screen
  if (!api && hash !== '#/settings') {
    screen = (
      <div className="welcome">
        <h1>Projects</h1>
        <p>Add a GitHub token for your private inbox to get started.</p>
        <a className="btn-primary" href="#/settings">
          Open Settings
        </a>
      </div>
    )
  } else if (hash === '#/settings') screen = <Settings />
  else if (hash === '#/usage') screen = <Usage now={now} />
  else if (project)
    screen = (
      <ProjectScreen slug={decodeURIComponent(project)} now={now} onNew={() => setComposer(true)} />
    )
  else if (item) screen = <ItemDetail number={Number(item)} now={now} />
  else screen = <Home now={now} onNew={() => setComposer(true)} />

  return (
    <main className="app">
      {screen}
      {composer && (
        <NewPrompt defaultProject={project} now={now} onClose={() => setComposer(false)} />
      )}
    </main>
  )
}
