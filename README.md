# projects-dashboard

A phone app to run Claude agents across my GitHub projects without touching code:
see every agent session per project, keep a backlog of prompts (run now, at a time,
or on a schedule), answer the agents' decisions, read a daily summary per project,
and watch token usage against weekly budgets.

- **App:** https://gmestre98.github.io/projects-dashboard/ in the browser; the
  [Android app](https://github.com/gmestre98/projects-dashboard/releases/tag/android-latest)
  has the same screens built in. Data comes from a private inbox repo, read with the owner's GitHub sign-in.
- **Agents:** every project gets the `agent-kit`: shared rules, hooks that report status
  and token usage to the inbox, and a guard that enforces the hard limits.
- **Runs:** GitHub Actions in this repo start every prompt as its own Claude Code run with
  the owner's Claude account, one at a time per project, and write the 21:30 daily summary.
  See [docs/agents.md](docs/agents.md).

See [CLAUDE.md](CLAUDE.md) for the layout and checks, and
[docs/add-a-project.md](docs/add-a-project.md) to add a project.
