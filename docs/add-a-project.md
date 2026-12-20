# Add a project

A project is any GitHub repo the agents should work on. Claude can do every step; nothing
needs claude.ai.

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
4. **Check.** Add a small prompt for the project in the app and tap Run. Within a few
   minutes the issue should move to Working, then to Shipped or Needs you.

No other setup: the `AGENT_GITHUB_TOKEN` secret covers all of the owner's repositories, new
ones included.

To update the agent kit, run `install.py` again for each repo and push, and copy
`agent-kit/hooks/` to the inbox's `.claude/projects-dashboard/hooks/`: Agent runs use the
inbox's copy.
