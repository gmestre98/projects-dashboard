# projects-dashboard — notes for Claude

The owner's phone app for running Claude agents across his GitHub projects: status of
every agent session per project, a backlog of prompts (run now, scheduled or
recurring), decisions waiting on him, daily summaries and token usage with budgets.
The spec is the "Projects dashboard — specification" doc the owner keeps with Claude;
it is the only planning document.

## Delivery flow

**Push to `main`.** No branches or PRs. `CI` runs on every push; when it passes,
`Deploy app` publishes `web/` to GitHub Pages (https://gmestre98.github.io/projects-dashboard/).
The Android app (Capacitor) carries its own copy of the screens: `Android app` builds a new
APK for every change in `web/` or `shared/`, and the app offers the update when it opens.
Check that the Pages deploy and the Android build both finished before reporting `shipped`.

## Layout

| Path | What |
| --- | --- |
| `web/` | The app: React + TypeScript + Vite PWA, Android app via Capacitor |
| `shared/` | Logic used by both the app and the scheduler (issues, recurrence, usage, Lisbon time) |
| `scheduler/` | Runs here every 5 min (`scheduler.yml`): due and recurring prompts, dead runs, budgets, daily summary; starts Agent runs |
| `agent-kit/` | Agent rules, hooks, guard and `report.py`, installed into every project with `install.py` |
| `docs/` | `agents.md` (how prompts run, one-time secrets) and `add-a-project.md` |
| `.github/workflows/agent.yml` | One Claude Code run per prompt, one at a time per project |

The data lives in the private repo `gmestre98/projects-inbox` (issues + `config/*.json`).

## Checks (what CI runs)

```bash
cd web && npm run lint && npm run format:check && npm run test && npm run build
node --test shared/shared.test.ts scheduler/scheduler.test.ts scheduler/notify.test.ts   # Node 24
python3 -m unittest discover -s agent-kit/tests
```

UI work without a token: `VITE_USE_MOCK=true npm run dev` in `web/` serves sample data.

## Standards

- Khiimori's conventions: Prettier (no semicolons, single quotes, width 100), ESLint,
  Vitest + Testing Library next to the code, tokens in `web/src/design/tokens.css` and
  `TOKENS.md`, WCAG AA contrast, 44 px tap targets, no emoji as icons, light and dark.
- `shared/` and `scheduler/` use only erasable TypeScript (no enums or parameter
  properties) so Node runs them directly.
- The app must keep working from cached data when offline.
- Lisbon time for everything the owner sees.

## Agent rules

Every session follows the shared agent rules:

@.claude/projects-dashboard/AGENT-RULES.md
