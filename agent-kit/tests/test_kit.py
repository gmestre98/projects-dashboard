import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

KIT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(KIT / "hooks"))

import guard  # noqa: E402
import hook  # noqa: E402
import pd_common  # noqa: E402
import report  # noqa: E402
import usage  # noqa: E402


class FakeGitHub:
    """In-memory stand-in for the inbox API used by the hooks."""

    def __init__(self, files=None):
        self.issues = {}
        self.comments_by = {}
        self.files = files or {}
        self.next = 1

    def _labels(self, names):
        return [{"name": n} for n in names]

    def issue(self, n):
        return self.issues[n]

    def create_issue(self, title, body, labels):
        n = self.next
        self.next += 1
        self.issues[n] = {
            "number": n,
            "title": title,
            "body": body,
            "labels": self._labels(labels),
            "state": "open",
            "user": {"login": "gmestre98"},
            "html_url": f"https://github.com/x/{n}",
        }
        return self.issues[n]

    def update_issue(self, n, **fields):
        if "labels" in fields:
            fields["labels"] = self._labels(fields["labels"])
        self.issues[n].update(fields)
        return self.issues[n]

    def comment(self, n, body):
        self.comments_by.setdefault(n, []).append(body)

    def comments(self, n, last=10):
        return [{"user": {"login": "x"}, "created_at": "t", "body": b} for b in self.comments_by.get(n, [])]

    def list_issues(self, labels, since=None, state="all"):
        return [
            i
            for i in self.issues.values()
            if labels in [l["name"] for l in i["labels"]] and state in ("all", i["state"])
        ]

    def file_json(self, path):
        return self.files.get(path)

    set_status = pd_common.GitHub.set_status
    release_next = pd_common.GitHub.release_next
    update_marker = pd_common.GitHub.update_marker

    def labels(self, n):
        return sorted(l["name"] for l in self.issues[n]["labels"])


def transcript(lines):
    f = tempfile.NamedTemporaryFile("w", suffix=".jsonl", delete=False)
    for line in lines:
        f.write(json.dumps(line) + "\n")
    f.close()
    return f.name


def assistant(mid, ts, inp, out, cr=0, cw=0, model="claude-opus-5-5"):
    return {
        "type": "assistant",
        "timestamp": ts,
        "message": {
            "id": mid,
            "model": model,
            "usage": {
                "input_tokens": inp,
                "output_tokens": out,
                "cache_read_input_tokens": cr,
                "cache_creation_input_tokens": cw,
            },
        },
    }


class KitTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.kit_dir = Path(self.tmp.name) / ".claude" / "projects-dashboard"
        self.kit_dir.mkdir(parents=True)
        (self.kit_dir / "config.json").write_text(json.dumps({"project": "benfica"}))
        self.patches = [
            mock.patch.object(pd_common, "KIT_DIR", self.kit_dir),
            mock.patch.dict(os.environ, {"CLAUDE_PROJECT_DIR": self.tmp.name}, clear=False),
            mock.patch.object(pd_common, "send_push", return_value=True),
        ]
        for p in self.patches:
            p.start()
        os.environ.pop("CLAUDE_CODE_REMOTE_SESSION_ID", None)
        os.environ.pop("PD_SESSION_URL", None)
        os.environ.pop("PD_SESSION_ID", None)
        os.environ.pop("CLAUDE_CODE_SESSION_ID", None)
        self.gh = FakeGitHub()
        pd_common.mark_guard("s1")
        self.gh_patch = mock.patch.object(pd_common.GitHub, "from_env", return_value=self.gh)
        self.gh_patch.start()
        self.pushes = []
        self.push_patch = mock.patch.object(hook, "send_push", side_effect=lambda *a: self.pushes.append(a))
        self.push_patch.start()

    def tearDown(self):
        for p in self.patches + [self.gh_patch, self.push_patch]:
            p.stop()
        self.tmp.cleanup()

    # --- marker ---------------------------------------------------------------
    def test_marker_round_trip_keeps_text(self):
        body = pd_common.write_marker("### Prompt\nDo it", {"a": 1})
        self.assertIn("### Prompt\nDo it", body)
        body = pd_common.write_marker(body, {"a": 2, "b": [1]})
        self.assertEqual(pd_common.read_marker(body), {"a": 2, "b": [1]})
        self.assertEqual(body.count("projects-dashboard:"), 1)

    def test_agent_run_link_is_the_session_link(self):
        run = "https://github.com/gmestre98/projects-dashboard/actions/runs/42"
        with mock.patch.dict(os.environ, {"PD_SESSION_URL": run}):
            self.assertEqual(pd_common.session_link(), run)
        self.assertEqual(pd_common.read_marker(pd_common.write_marker("b", {"session": run})), {"session": run})

    def test_marker_stores_the_session_id_and_reads_the_link(self):
        link = "https://claude.ai/code/session_1"
        body = pd_common.write_marker("b", {"session": link})
        self.assertNotIn("https://", body)  # nothing for the cloud proxy to rewrite
        self.assertEqual(pd_common.read_marker(body), {"session": link})

    def test_damaged_markers_are_read_and_merged_on_the_next_write(self):
        link = "https://claude.ai/code/session_1"
        self.gh.create_issue(
            "p",
            "### Prompt\nDo it\n\n"
            + f'<!-- projects-dashboard: {{"session":"` {link}","usage":{{"d":{{"m":[1,0,0,0]}}}}}} ` -->\n\n'
            + '<!-- projects-dashboard: {"usage":{"d":{"m":[2,0,0,0]}}} -->',
            [],
        )
        self.gh.update_marker(1, {"branch": "main"})
        body = self.gh.issue(1)["body"]
        self.assertEqual(body.count("projects-dashboard:"), 1)
        self.assertTrue(body.startswith("### Prompt\nDo it\n"))
        self.assertEqual(
            pd_common.read_marker(body),
            {"session": link, "usage": {"d": {"m": [2, 0, 0, 0]}}, "branch": "main"},
        )

    # --- usage ----------------------------------------------------------------
    def test_usage_dedupes_split_messages_and_buckets_by_lisbon_day(self):
        path = transcript(
            [
                {"type": "user", "message": {"content": "hi"}},
                assistant("m1", "2026-12-18T10:00:00Z", 10, 5, 100, 20),
                assistant("m1", "2026-12-18T10:00:01Z", 10, 5, 100, 20),  # same message, split line
                assistant("m2", "2026-12-18T23:30:00Z", 1, 1),  # still the 18th in Lisbon (UTC+0)
                assistant("m3", "2026-12-19T00:10:00Z", 2, 2),
                "not json at all",
            ]
        )
        u = usage.collect(path)
        self.assertEqual(u["2026-12-18"]["claude-opus-5-5"], [11, 6, 100, 20])
        self.assertEqual(u["2026-12-19"]["claude-opus-5-5"], [2, 2, 0, 0])
        self.assertEqual(usage.total(u), 141)
        self.assertEqual(usage.total(u, since_day="2026-12-19"), 4)

    def test_usage_none_when_nothing_parsable(self):
        self.assertIsNone(usage.collect(transcript([{"type": "user"}])))
        self.assertIsNone(usage.collect("/does/not/exist.jsonl"))

    # --- hooks ------------------------------------------------------------------
    def run_hook(self, event, payload):
        payload = {"session_id": "s1", **payload}
        with mock.patch.object(sys, "argv", ["hook.py", event]), mock.patch.object(
            sys, "stdin", io.StringIO(json.dumps(payload))
        ):
            self.assertEqual(hook.main(), 0)

    def test_manual_session_gets_issue_on_stop_without_push(self):
        self.run_hook("SessionStart", {})
        self.run_hook("UserPromptSubmit", {"prompt": "Fix the futsal times"})
        path = transcript([assistant("m1", "2026-12-18T10:00:00Z", 10, 5)])
        self.run_hook("Stop", {"transcript_path": path})
        issue = self.gh.issues[1]
        self.assertEqual(issue["title"], "Session: Fix the futsal times")
        self.assertIn("status:needs-you", self.gh.labels(1))
        self.assertIn("project:benfica", self.gh.labels(1))
        self.assertEqual(pd_common.read_marker(issue["body"])["usage"]["2026-12-18"]["claude-opus-5-5"], [10, 5, 0, 0])
        self.assertEqual(self.pushes, [])

    def test_claimed_run_ships_and_closes(self):
        self.gh.create_issue("Add futsal", "### Prompt\nAdd futsal", ["kind:prompt", "project:benfica", "run"])
        self.run_hook("SessionStart", {})
        with redirect_stdout(io.StringIO()):
            self.assertEqual(report.main(["report.py", "claim", "1"]), 0)
        self.assertEqual(self.gh.labels(1), ["kind:prompt", "project:benfica", "status:working"])
        with redirect_stdout(io.StringIO()):
            report.main(["report.py", "shipped", "Futsal games now appear in the calendar."])
        self.run_hook("Stop", {"transcript_path": "/nope"})
        self.assertEqual(self.gh.issues[1]["state"], "closed")
        self.assertEqual(self.gh.labels(1), ["kind:prompt", "project:benfica"])
        self.assertIn("Futsal games now appear", self.gh.comments_by[1][-1])
        self.assertEqual(self.pushes[-1][3], "shipped")
        self.assertEqual(pd_common.read_marker(self.gh.issues[1]["body"])["usage"], "unknown")

    def test_decision_sets_needs_you_and_pushes(self):
        self.gh.create_issue("Q", "b", ["kind:prompt", "project:benfica"])
        self.run_hook("SessionStart", {})
        with redirect_stdout(io.StringIO()):
            report.main(["report.py", "claim", "1"])
            report.main(["report.py", "decision", "One calendar or one per sport?"])
        self.run_hook("Stop", {})
        self.assertIn("status:needs-you", self.gh.labels(1))
        self.assertEqual(self.pushes[-1][3], "needs-you")
        self.run_hook("UserPromptSubmit", {"prompt": "one per sport"})
        self.assertIn("status:working", self.gh.labels(1))

    def test_permission_request_pushes(self):
        self.run_hook("SessionStart", {})
        self.run_hook("PermissionRequest", {"tool_name": "Edit", "tool_input": {"file_path": ".github/workflows/x.yml"}})
        self.assertIn("status:needs-you", self.gh.labels(1))
        self.assertEqual(len(self.pushes), 1)

    def test_hook_never_raises(self):
        with mock.patch.object(pd_common.GitHub, "from_env", side_effect=pd_common.GitHubError("no token")):
            self.run_hook("PermissionRequest", {"tool_name": "Bash"})
        self.assertIn("no token", (self.kit_dir / ".state" / "errors.log").read_text())

    # --- claim refusals -----------------------------------------------------------
    def claim(self, n):
        out = io.StringIO()
        with redirect_stdout(out):
            code = report.main(["report.py", "claim", str(n)])
        return code, out.getvalue()

    def test_claim_refuses_proposal_other_project_and_paused(self):
        self.run_hook("SessionStart", {})
        self.gh.create_issue("p", "b", ["kind:prompt", "project:benfica", "status:proposed"])
        self.gh.create_issue("o", "b", ["kind:prompt", "project:khiimori"])
        self.assertEqual(self.claim(1)[0], 3)
        self.assertEqual(self.claim(2)[0], 3)
        self.gh.files["config/budgets.json"] = {"projects": {"benfica": {"paused": True}}}
        self.gh.create_issue("ok", "b", ["kind:prompt", "project:benfica"])
        code, out = self.claim(3)
        self.assertEqual(code, 3)
        self.assertIn("paused", out)

    def test_inbox_copy_claims_any_project_and_reports_it(self):
        (self.kit_dir / "config.json").write_text(json.dumps({"project": "*"}))
        self.run_hook("SessionStart", {})
        self.gh.create_issue("w", "b", ["kind:prompt", "project:workout-log"])
        self.assertEqual(self.claim(1)[0], 0)
        with redirect_stdout(io.StringIO()):
            report.main(["report.py", "decision", "Weekly or monthly?"])
        self.run_hook("Stop", {})
        self.assertIn("status:needs-you", self.gh.labels(1))
        self.assertTrue(self.pushes[-1][0].startswith("workout-log"))

    def test_claim_refuses_when_weekly_budget_spent(self):
        self.run_hook("SessionStart", {})
        week = report.week_start()
        self.gh.create_issue(
            "old", pd_common.write_marker("", {"usage": {week: {"m": [600, 400, 0, 0]}}}), ["kind:session", "project:benfica"]
        )
        self.gh.files["config/budgets.json"] = {"projects": {"benfica": {"weeklyTokens": 1000}}}
        self.gh.create_issue("new", "b", ["kind:prompt", "project:benfica"])
        code, out = self.claim(2)
        self.assertEqual(code, 3)
        self.assertIn("budget", out)
        self.gh.files["config/budgets.json"] = {"projects": {"benfica": {"weeklyTokens": 5000}}}
        self.assertEqual(self.claim(2)[0], 0)


    def test_claim_refuses_without_the_guard(self):
        self.run_hook("SessionStart", {})
        (self.kit_dir / ".state" / "s1.guard").unlink()
        self.gh.create_issue("p", "b", ["kind:prompt", "project:benfica", "run"])
        code, out = self.claim(1)
        self.assertEqual(code, 3)
        self.assertIn("guard", out)
        self.assertIn("run", self.gh.labels(1))

    def test_claim_refuses_a_prompt_another_session_works_on(self):
        self.run_hook("SessionStart", {})
        body = pd_common.write_marker("b", {"session": "https://claude.ai/code/other"})
        self.gh.create_issue("p", body, ["kind:prompt", "project:benfica", "status:working"])
        self.assertEqual(self.claim(1)[0], 3)

    def test_shipping_releases_the_next_queued_prompt(self):
        self.run_hook("SessionStart", {})
        base = ["kind:prompt", "project:benfica"]
        self.gh.create_issue("a", "b", [*base, "run"])
        self.gh.create_issue("b", "b", [*base, "status:queued"])
        self.gh.create_issue("c", "b", [*base, "status:queued"])
        self.claim(1)
        with redirect_stdout(io.StringIO()):
            report.main(["report.py", "shipped", "Done."])
        self.run_hook("Stop", {})
        self.assertIn("run", self.gh.labels(2))
        self.assertIn("status:queued", self.gh.labels(3))
        # A later reply in the finished session changes nothing.
        self.run_hook("UserPromptSubmit", {"prompt": "thanks"})
        self.run_hook("Stop", {})
        self.assertEqual(self.gh.labels(1), sorted(base))

    def test_waiting_for_review_stays_working(self):
        self.run_hook("SessionStart", {})
        self.gh.create_issue("a", "b", ["kind:prompt", "project:benfica", "run"])
        self.claim(1)
        with redirect_stdout(io.StringIO()):
            report.main(["report.py", "waiting", "PR 7"])
        self.run_hook("Stop", {})
        self.assertIn("status:working", self.gh.labels(1))
        self.assertEqual(self.pushes, [])

    def test_decision_is_kept_for_the_summary(self):
        self.run_hook("SessionStart", {})
        self.gh.create_issue("a", "b", ["kind:prompt", "project:benfica", "run"])
        self.claim(1)
        with redirect_stdout(io.StringIO()):
            report.main(["report.py", "decision", "One or two?\n\n1. One"])
        self.run_hook("Stop", {})
        kept = pd_common.read_marker(self.gh.issues[1]["body"])["decisions"]
        self.assertEqual([d["text"] for d in kept], ["One or two?"])

    def test_activate_points_the_parent_folder_at_this_kit(self):
        self.run_hook("SessionStart", {})
        kit_settings = {"hooks": json.loads((KIT / "settings.hooks.json").read_text())["hooks"]}
        root = Path(self.tmp.name) / "root"
        kit = root / "inbox" / ".claude" / "projects-dashboard"
        kit.mkdir(parents=True)
        (root / "inbox" / ".claude" / "settings.json").write_text(json.dumps(kit_settings))
        (root / ".claude").mkdir()
        (root / ".claude" / "settings.json").write_text(json.dumps({"model": "x"}))
        os.environ["PD_SESSION_ID"] = "s1"
        with mock.patch.object(pd_common, "KIT_DIR", kit), redirect_stdout(io.StringIO()):
            self.assertEqual(report.main(["report.py", "activate"]), 0)
            self.assertEqual(report.main(["report.py", "activate"]), 0)
        written = json.loads((root / ".claude" / "settings.json").read_text())
        self.assertEqual(written["model"], "x")
        self.assertEqual(len(written["hooks"]["PreToolUse"]), 1)
        command = written["hooks"]["PreToolUse"][0]["hooks"][0]["command"]
        self.assertEqual(command, f'python3 "{kit}/hooks/guard.py"')
        pd_common.save_state("s1", {"session": "s1", "runner": True})
        self.run_hook("Stop", {})  # claimed nothing: no stray session in the app
        self.assertEqual(self.gh.issues, {})

    def test_guard_leaves_proof_it_ran(self):
        payload = {"session_id": "s9", "tool_name": "Bash", "tool_input": {"command": "ls"}}
        with mock.patch.object(sys, "stdin", io.StringIO(json.dumps(payload))):
            self.assertEqual(guard.main(), 0)
        self.assertTrue(pd_common.guard_active("s9"))


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(os.environ, {"CLAUDE_PROJECT_DIR": self.tmp.name})
        self.env.start()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def bash(self, cmd):
        v = guard.decide({"tool_name": "Bash", "tool_input": {"command": cmd}})
        return v[0] if v else None

    def test_denies_hard_limits(self):
        for cmd in [
            "git push --force origin main",
            "git push -f",
            "git push origin +main",
            "git push origin --delete feature",
            "git push origin :feature",
            "rm -rf /",
            "rm -rf ~/projects",
            "rm -rf ../other",
            "rm -fr .",
            "gh api -X PUT repos/gmestre98/projects-inbox/contents/config/budgets.json",
            "gh repo delete gmestre98/x",
        ]:
            self.assertEqual(self.bash(cmd), "deny", cmd)

    def test_allows_normal_work(self):
        for cmd in [
            "git push origin main",
            "git push -u origin claude/feature",
            "rm -rf node_modules dist",
            "python3 .claude/projects-dashboard/hooks/report.py claim 4",
            "npm test",
            "cat .github/workflows/ci.yml",
        ]:
            self.assertIsNone(self.bash(cmd), cmd)

    def test_asks_for_protected_files(self):
        for path in [".github/workflows/ci.yml", ".claude/settings.json", ".claude/projects-dashboard/AGENT-RULES.md"]:
            v = guard.decide({"tool_name": "Edit", "tool_input": {"file_path": os.path.join(self.tmp.name, path)}})
            self.assertEqual(v[0], "ask", path)
        self.assertEqual(self.bash("sed -i s/a/b/ .github/workflows/ci.yml"), "ask")
        self.assertIsNone(guard.decide({"tool_name": "Write", "tool_input": {"file_path": os.path.join(self.tmp.name, "main.py")}}))


class InstallTest(unittest.TestCase):
    def test_install_is_idempotent_and_keeps_repo_settings(self):
        sys.path.insert(0, str(KIT))
        import install

        with tempfile.TemporaryDirectory() as d:
            repo = Path(d)
            (repo / ".claude").mkdir()
            (repo / ".claude" / "settings.json").write_text(
                json.dumps({"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "echo mine"}]}]}, "model": "x"})
            )
            with redirect_stdout(io.StringIO()):
                install.install(repo, "benfica")
                install.install(repo, "benfica")
            settings = json.loads((repo / ".claude" / "settings.json").read_text())
            self.assertEqual(settings["model"], "x")
            self.assertEqual(len(settings["hooks"]["Stop"]), 2)
            self.assertEqual(len(settings["hooks"]["PreToolUse"]), 1)
            self.assertEqual((repo / "CLAUDE.md").read_text().count("AGENT-RULES.md"), 1)
            self.assertEqual((repo / ".gitignore").read_text().count(".state/"), 1)
            self.assertTrue((repo / ".claude/projects-dashboard/hooks/hook.py").exists())


if __name__ == "__main__":
    unittest.main()
