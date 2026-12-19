# Add a project

About 15 minutes. A project is any GitHub repo the agents should work on.

1. **Inbox config.** Add the project to `config/projects.json` in `gmestre98/projects-inbox`
   with a short `slug` (lowercase, dashes), its `repo` and display `name`.
2. **Inbox label.** Create `project:<slug>` (colour `dce1de`) in the inbox.
3. **Agent kit.** From a checkout of this repo:

   ```bash
   python3 agent-kit/install.py <path-to-project-repo> <slug>
   ```

   Then write the project's notes at the top of its `CLAUDE.md`: what it is, its delivery
   flow (push to `main`, or PR and merge), how to check a change is live, and anything
   agents must never do. Commit and push through the project's delivery flow.
4. **Runner task.** On claude.ai, open the `Projects runner` scheduled task and add the
   project repo to its repositories. (One runner serves every project; its prompt is in
   [runner-prompt.md](runner-prompt.md).)
   To run its prompts in Claude Code sessions of their own, also follow
   [project-task.md](project-task.md).
5. **Check.** Add a small prompt for the project in the app and tap Run. Within the
   hour the issue should move to Working, then to Shipped or Needs you.

To update the agent kit in every project later, run `install.py` again for each repo
and push.
