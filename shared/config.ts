// Files in the private inbox repo that configure the dashboard.

export const INBOX_REPO = 'gmestre98/projects-inbox'

export interface Project {
  slug: string // used in the project:<slug> label
  repo: string // owner/name of the code repo
  name: string
}

/** config/projects.json */
export interface ProjectsFile {
  projects: Project[]
}

/** Per project, set by the owner in Settings. `notify: false` mutes its pushes; `off` hides and stops it. */
export interface ProjectSettings {
  weeklyTokens?: number | null
  paused?: boolean
  notify?: boolean
  off?: boolean
}

/** config/budgets.json — written only by the owner, from the app. */
export interface BudgetsFile {
  projects: Record<string, ProjectSettings>
}

export const DEFAULT_PROJECTS: ProjectsFile = {
  projects: [
    { slug: 'khiimori', repo: 'gmestre98/khiimori', name: 'khiimori' },
    { slug: 'benfica', repo: 'gmestre98/Benfica-Games-Webscrapper', name: 'Benfica-Games-Webscrapper' },
    { slug: 'workout-log', repo: 'gmestre98/workout-log', name: 'workout-log' },
    { slug: 'projects-dashboard', repo: 'gmestre98/projects-dashboard', name: 'projects-dashboard' },
  ],
}
