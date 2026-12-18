#!/usr/bin/env python3
"""Install or update the agent kit in a code repository.

  python3 agent-kit/install.py <path-to-repo> <project-slug>

Copies the hooks and rules to <repo>/.claude/projects-dashboard/, merges the hook
config into <repo>/.claude/settings.json, imports the rules from CLAUDE.md, and
ignores the local state folder. Safe to run again to update a repo.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

KIT = Path(__file__).resolve().parent
IMPORT_LINE = "@.claude/projects-dashboard/AGENT-RULES.md"
MARK = "projects-dashboard/"


def merge_hooks(settings: dict, kit_hooks: dict) -> dict:
    hooks = settings.setdefault("hooks", {})
    for event, groups in kit_hooks["hooks"].items():
        existing = hooks.setdefault(event, [])
        # Drop earlier copies of our own entries, keep everything else the repo has.
        existing[:] = [
            g
            for g in existing
            if not any(MARK in h.get("command", "") for h in g.get("hooks", []))
        ]
        existing.extend(groups)
    return settings


def install(repo: Path, project: str) -> None:
    dest = repo / ".claude" / "projects-dashboard"
    (dest / "hooks").mkdir(parents=True, exist_ok=True)
    for f in (KIT / "hooks").glob("*.py"):
        shutil.copy2(f, dest / "hooks" / f.name)
    shutil.copy2(KIT / "AGENT-RULES.md", dest / "AGENT-RULES.md")
    (dest / "config.json").write_text(
        json.dumps({"project": project, "inbox": "gmestre98/projects-inbox"}, indent=2) + "\n"
    )

    settings_path = repo / ".claude" / "settings.json"
    settings = json.loads(settings_path.read_text()) if settings_path.exists() else {}
    merge_hooks(settings, json.loads((KIT / "settings.hooks.json").read_text()))
    settings_path.write_text(json.dumps(settings, indent=2) + "\n")

    gitignore = repo / ".gitignore"
    lines = gitignore.read_text().splitlines() if gitignore.exists() else []
    if ".claude/projects-dashboard/.state/" not in lines:
        lines += ["", "# projects-dashboard hook state (per machine)", ".claude/projects-dashboard/.state/"]
        gitignore.write_text("\n".join(lines).lstrip("\n") + "\n")

    claude_md = repo / "CLAUDE.md"
    text = claude_md.read_text() if claude_md.exists() else f"# {repo.name} — notes for Claude\n"
    if IMPORT_LINE not in text:
        text = text.rstrip() + f"\n\n## Agent rules\n\nEvery session follows the shared agent rules:\n\n{IMPORT_LINE}\n"
        claude_md.write_text(text)
    print(f"Installed agent kit in {repo} as project '{project}'.")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    install(Path(sys.argv[1]).resolve(), sys.argv[2])
