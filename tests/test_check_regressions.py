"""Regression coverage for offline source exclusion and poison checks."""

import argparse
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import yaml

from rulebuild.cli import _cmd_check
from rulebuild.compiler import compile_all
from rulebuild.guards import GuardError


class CheckRegressionTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.ruleset = {
            "name": "Example",
            "policy": "proxy",
            "sources": ["local:included.list"],
            "exclude_sources": ["local:excluded.list"],
        }
        (self.root / "included.list").write_text(
            "DOMAIN-SUFFIX,com\nDOMAIN-SUFFIX,example.org\n", encoding="utf-8"
        )
        (self.root / "excluded.list").write_text("DOMAIN-SUFFIX,com\n", encoding="utf-8")

    def write_manifest(self) -> None:
        manifest = {
            "version": 1,
            "hosting": {"base_url": "https://example.test/rules"},
            "clients": {"surge": {"final": "PROXY", "policies": {"proxy": "PROXY"}}},
            "rulesets": [self.ruleset],
        }
        (self.root / "manifest.yaml").write_text(yaml.safe_dump(manifest), encoding="utf-8")

    def check(self) -> int:
        return _cmd_check(argparse.Namespace(inputs_dir=self.root))

    def test_local_exclusion_removes_poison_before_check_and_build(self) -> None:
        self.write_manifest()
        self.assertEqual(self.check(), 0)
        _, result = compile_all(self.root)
        self.assertEqual(
            result.artifacts["surge"].files["surge/rules/Example.list"],
            "DOMAIN-SUFFIX,example.org\n",
        )

    def test_exclusion_filters_apply_without_ruleset_allow_kinds(self) -> None:
        self.ruleset["allow_kinds"] = ["DOMAIN-SUFFIX"]
        self.ruleset["exclude_sources"] = [{
            "uri": "local:excluded.list",
            "include": ["DOMAIN-KEYWORD,com"],
        }]
        (self.root / "excluded.list").write_text(
            "DOMAIN-KEYWORD,com\nDOMAIN-SUFFIX,example.org\n", encoding="utf-8"
        )
        self.write_manifest()
        self.assertEqual(self.check(), 0)
        _, result = compile_all(self.root)
        self.assertEqual(
            result.artifacts["surge"].files["surge/rules/Example.list"],
            "DOMAIN-SUFFIX,example.org\n",
        )

    def test_filtered_out_exclusion_does_not_hide_poison(self) -> None:
        self.ruleset["exclude_sources"] = [{
            "uri": "local:excluded.list",
            "exclude": ["DOMAIN-SUFFIX,com"],
        }]
        self.write_manifest()
        with self.assertRaisesRegex(GuardError, "broad TLD suffix"):
            self.check()
        with self.assertRaisesRegex(GuardError, "broad TLD suffix"):
            compile_all(self.root)

    def test_remote_exclusion_is_not_fetched_or_assumed_effective(self) -> None:
        self.ruleset["exclude_sources"] = ["https://example.test/excluded.list"]
        self.write_manifest()
        with patch("rulebuild.fetcher._fetch_one", side_effect=AssertionError("offline check")) as fetch:
            with self.assertRaisesRegex(GuardError, "broad TLD suffix"):
                self.check()
            fetch.assert_not_called()

    def test_patch_cannot_reintroduce_poison_removed_by_source_exclusion(self) -> None:
        self.write_manifest()
        shared = self.root / "shared"
        shared.mkdir()
        (shared / "Example.list").write_text("DOMAIN-SUFFIX,com\n", encoding="utf-8")
        with self.assertRaisesRegex(GuardError, r"surge/Example.*broad TLD suffix"):
            self.check()


if __name__ == "__main__":
    unittest.main()
