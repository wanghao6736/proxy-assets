"""Regression coverage for drift gates and the actual publishing workflow shell."""

from __future__ import annotations

import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import yaml

from rulebuild.guards import evaluate_drift


WORKFLOW = Path(__file__).resolve().parents[1] / ".github/workflows/build-rules.yml"


class DriftRegressionTests(unittest.TestCase):
    def test_deleted_ruleset_is_reported_even_when_other_files_are_unchanged(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            baseline = Path(tmp)
            rules = baseline / "surge/rules"
            rules.mkdir(parents=True)
            (rules / "AI.list").write_text("DOMAIN,example.com\n", encoding="utf-8")
            (rules / "Empty.list").write_text("", encoding="utf-8")
            (rules / "Proxy.list").write_text("DOMAIN,proxy.example\n", encoding="utf-8")
            report = evaluate_drift({"surge/rules/Proxy.list": "DOMAIN,proxy.example\n"}, baseline)

        self.assertFalse(report.clean)
        files = {item.relpath: item for item in report.files}
        deleted = files["surge/rules/AI.list"]
        self.assertEqual((deleted.old_lines, deleted.new_lines, deleted.removed), (1, 0, 1))
        self.assertIn("deleted", deleted.flags)
        self.assertIn("shrink>30%", deleted.flags)
        self.assertIn("deleted", files["surge/rules/Empty.list"].flags)
        self.assertEqual(files["surge/rules/Proxy.list"].flags, [])


class WorkflowRegressionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        # BaseLoader keeps GitHub's YAML 1.2 `on` key a string under PyYAML.
        cls.workflow = yaml.load(WORKFLOW.read_text(encoding="utf-8"), Loader=yaml.BaseLoader)
        cls.steps = cls.workflow["jobs"]["build"]["steps"]

    def run_step(self, command: str, root: Path, **env: str) -> subprocess.CompletedProcess[str]:
        bin_dir = root / "bin"
        bin_dir.mkdir(exist_ok=True)
        fake_git = bin_dir / "git"
        fake_git.write_text(
            '#!/bin/sh\n'
            'printf "%s\\n" "$*" >> "$GIT_CALL_LOG"\n'
            'case "$1" in\n'
            '  ls-remote) exit "${GIT_QUERY_STATUS:-0}" ;;\n'
            '  fetch) exit "${GIT_FETCH_STATUS:-0}" ;;\n'
            '  worktree) mkdir "$3"; printf "gitdir: fake\\n" > "$3/.git" ;;\n'
            '  init|config|add|commit|push) exit 0 ;;\n'
            '  *) exit 99 ;;\n'
            'esac\n',
            encoding="utf-8",
        )
        fake_git.chmod(0o755)
        shell = next(step["run"] for step in self.steps if command in step.get("run", ""))
        return subprocess.run(
            ["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", shell],
            cwd=root,
            env={
                **os.environ,
                "PATH": str(bin_dir) + os.pathsep + os.environ.get("PATH", ""),
                "GIT_CALL_LOG": str(root / "git.log"),
                "SOURCE_SHA": "0123456789abcdef",
                "GITHUB_TOKEN": "test-token",
                "GITHUB_REPOSITORY": "example/repository",
                **env,
            },
            capture_output=True,
            text=True,
            timeout=10,
        )

    def test_baseline_bootstraps_only_when_branch_is_missing(self) -> None:
        for query_status, expected_status in ((2, 0), (128, 128), (1, 1)):
            with self.subTest(query_status=query_status), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                result = self.run_step("git ls-remote", root, GIT_QUERY_STATUS=str(query_status))
                self.assertEqual(result.returncode, expected_status, result.stderr)
                self.assertFalse((root / "_baseline").exists())
                self.assertNotIn("fetch ", (root / "git.log").read_text())

    def test_existing_baseline_requires_successful_fetch(self) -> None:
        for fetch_status in (0, 128):
            with self.subTest(fetch_status=fetch_status), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                result = self.run_step("git ls-remote", root, GIT_FETCH_STATUS=str(fetch_status))
                self.assertEqual(result.returncode, fetch_status, result.stderr)
                self.assertEqual((root / "_baseline/.git").is_file(), fetch_status == 0)

    def test_noop_publish_ignores_worktree_metadata_but_detects_artifact_changes(self) -> None:
        for change in ("none", "added", "removed", "modified"):
            with self.subTest(change=change), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                baseline, dist = root / "_baseline", root / "dist"
                baseline.mkdir()
                dist.mkdir()
                (baseline / ".git").write_text("gitdir: fake\n", encoding="utf-8")
                for directory in (baseline, dist):
                    (directory / "AI.list").write_text("DOMAIN,example.com\n", encoding="utf-8")
                    (directory / "MANIFEST.json").write_text(directory.name, encoding="utf-8")
                if change == "added":
                    (dist / "Proxy.list").write_text("DOMAIN,proxy.example\n", encoding="utf-8")
                elif change == "removed":
                    (dist / "AI.list").unlink()
                elif change == "modified":
                    (dist / "AI.list").write_text("DOMAIN,changed.example\n", encoding="utf-8")

                result = self.run_step("git push", root)
                self.assertEqual(result.returncode, 0, result.stderr)
                log = (root / "git.log").read_text() if (root / "git.log").is_file() else ""
                self.assertEqual(any(call.startswith("push ") for call in log.splitlines()), change != "none")

    def test_pull_request_reports_drift_without_blocking_while_publish_events_gate(self) -> None:
        cases = (
            ("pull_request", "0", False),
            ("push", "0", True),
            ("schedule", "0", True),
            ("workflow_dispatch", "0", True),
            ("workflow_dispatch", "1", False),
        )
        for event_name, force_publish, expect_fail_flag in cases:
            with self.subTest(event=event_name, force=force_publish), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                (root / "_baseline").mkdir()
                bin_dir = root / "bin"
                bin_dir.mkdir()
                fake_rulebuild = bin_dir / "rulebuild"
                fake_rulebuild.write_text(
                    '#!/bin/sh\n'
                    'printf "%s\\n" "$*" > "$RULEBUILD_LOG"\n'
                    'mkdir -p _report\n'
                    'printf "### Summary\\n" > _report/report.md\n'
                    'for arg in "$@"; do\n'
                    '  if [ "$arg" = "--fail-on-drift" ]; then exit 2; fi\n'
                    'done\n'
                    'exit 0\n',
                    encoding="utf-8",
                )
                fake_rulebuild.chmod(0o755)
                summary = root / "summary.md"
                result = self.run_step(
                    "--report-md _report/report.md",
                    root,
                    EVENT_NAME=event_name,
                    FORCE_PUBLISH=force_publish,
                    RULEBUILD_LOG=str(root / "rulebuild.log"),
                    GITHUB_STEP_SUMMARY=str(summary),
                )
                args_logged = (root / "rulebuild.log").read_text(encoding="utf-8")
                self.assertIn("--baseline-dir _baseline", args_logged)
                self.assertEqual("--fail-on-drift" in args_logged, expect_fail_flag)
                self.assertEqual(result.returncode, 2 if expect_fail_flag else 0)
                self.assertIn("### Summary", summary.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
