# Add a project

About 15 minutes. A project is any GitHub repo the agents should work on.

1. **Inbox config.** Add the project to `config/projects.json` in `gmestre98/projects-inbox`
   with a short `slug` (lowercase, dashes), its `repo` and display `name`.
2. **Inbox labels.** Create `project:<slug>` (colour `dce1de`) and `run:<slug>` (colour `2a3a8f`)
   in the inbox.
3. **Agent kit.** From a checkout of this repo:

   ```bash
   python3 agent-kit/install.py <path-to-project-repo> <slug>
   ```

   Then write the project's notes at the top of its `CLAUDE.md`: what it is, its delivery
   flow (push to `main`, or PR and merge), how to check a change is live, and anything
   agents must never do. Commit and push through the project's delivery flow.
4. **Runner task.** On claude.ai, create a cloud scheduled task named `Runner · <slug>`:
   - Repositories: the project repo **and** `gmestre98/projects-inbox` (the inbox lets the
     hooks report without a token).
   - Trigger: GitHub, repository `gmestre98/projects-inbox`, event *Issue labeled*,
     label filter `run:<slug>`.
   - Prompt: the text in [runner-prompt.md](runner-prompt.md), with `<slug>` replaced.
5. **Check.** Add a small prompt for the project in the app and tap Run. Within a few
   minutes the issue should move to Working, then to Shipped or Needs you.

To update the agent kit in every project later, run `install.py` again for each repo
and push.
