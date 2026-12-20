# How prompts run

Everything runs in GitHub Actions in this repo, which is public, so Actions minutes are free.

- **Scheduler** (`.github/workflows/scheduler.yml`, every 5 minutes and after every Agent
  run): queues due and recurring prompts, releases at most one prompt per project once its
  previous prompt finished, holds back paused or over-budget projects, and starts each
  released prompt as an Agent run (`run` becomes `run:<slug>`). It also writes the 21:30
  daily summary and budget warnings.
- **Agent** (`.github/workflows/agent.yml`): one job per prompt, one at a time per project.
  It checks out the inbox and the project's repo, turns on the agent kit's hooks and guard
  from the inbox's copy, and runs Claude Code with the owner's Claude account. Claude claims
  the issue, works, ships and reports with `report.py`. The issue links to the run.
  A run that ends without a report is marked failed with the last lines of Claude's output,
  in the private inbox. The public log shows only step names and the issue number.

## One-time setup (owner)

Two repository secrets in this repo, both valid for about a year:

- `CLAUDE_CODE_OAUTH_TOKEN`: run `claude setup-token` on a computer with Claude Code
  (`npx @anthropic-ai/claude-code setup-token` without it) and paste the token it prints.
- `AGENT_GITHUB_TOKEN`: a fine-grained GitHub token for all of gmestre98's repositories
  with Contents, Issues, Pull requests and Workflows read and write, and Actions read.

`PD_FCM_SERVICE_ACCOUNT` (optional) sends phone pushes from the scheduler.
