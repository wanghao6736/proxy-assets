"""Regression coverage for patch ordering and intentionally empty target sets."""

from pathlib import Path
import tempfile
import unittest

import yaml

from rulebuild.compiler import compile_all, sync_output_dir
from rulebuild.guards import GuardError


class CompilerRegressionTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def write_manifest(self, rulesets: list[dict[str, object]]) -> None:
        config = {
            "version": 1,
            "hosting": {"base_url": "https://example.test/rules"},
            "clients": {
                name: {"final": "PROXY", "policies": {"proxy": "PROXY"}}
                for name in ("mihomo", "quantumult-x")
            },
            "rulesets": rulesets,
        }
        (self.root / "manifest.yaml").write_text(yaml.safe_dump(config), encoding="utf-8")

    def write_patch(self, name: str, content: str, client: str | None = None) -> None:
        directory = self.root / "clients" / client if client else self.root / "shared"
        directory.mkdir(parents=True, exist_ok=True)
        (directory / f"{name}.list").write_text(content, encoding="utf-8")

    def test_exact_parent_removals_preserve_domain_and_cidr_children(self) -> None:
        self.write_manifest([{"name": "Example", "policy": "proxy", "sources": ["upstream"]}])
        self.write_patch("Example", "-DOMAIN-SUFFIX,example.com\n")
        self.write_patch("Example", "-IP-CIDR,10.0.0.0/8\n", client="mihomo")

        _, result = compile_all(self.root, prefetched={
            "upstream": (
                "DOMAIN-SUFFIX,example.com\n"
                "DOMAIN,ad.example.com\n"
                "IP-CIDR,10.0.0.0/8\n"
                "IP-CIDR,10.1.0.0/16\n"
                "DOMAIN,other.invalid\n"
            ),
        })

        mihomo = result.artifacts["mihomo"]
        self.assertEqual(mihomo.files["mihomo/rules/Example.list"].splitlines(), [
            "DOMAIN,ad.example.com",
            "IP-CIDR,10.1.0.0/16,no-resolve",
            "DOMAIN,other.invalid",
        ])
        self.assertEqual(mihomo.stats[0].upstream_raw, 5)
        self.assertEqual(mihomo.stats[0].patched_removed, 2)
        self.assertEqual(mihomo.stats[0].folded_internal, 0)
        self.assertEqual(mihomo.stats[0].final_count, 3)
        self.assertEqual(result.artifacts["quantumult-x"].stats[0].folded_internal, 1)

    def test_capability_filtered_empty_set_has_stats_but_no_file_or_binding(self) -> None:
        self.write_manifest([{"name": "DesktopApps", "policy": "proxy", "sources": ["upstream"]}])
        _, result = compile_all(self.root, prefetched={"upstream": "PROCESS-NAME,MyApp\n"})

        self.assertIn("mihomo/rules/DesktopApps.list", result.artifacts["mihomo"].files)
        qx = result.artifacts["quantumult-x"]
        self.assertNotIn("quantumult-x/rules/DesktopApps.list", qx.files)
        self.assertNotIn("DesktopApps", qx.files["quantumult-x/rulesets-quantumult-x.conf"])
        self.assertEqual(qx.stats[0].omitted_unsupported, 1)
        self.assertEqual(qx.stats[0].final_count, 0)

    def test_fully_shadowed_set_has_stats_but_no_file_or_binding(self) -> None:
        self.write_manifest([
            {"name": "Earlier", "policy": "proxy", "sources": ["earlier"]},
            {"name": "Later", "policy": "proxy", "sources": ["later"]},
        ])
        _, result = compile_all(self.root, prefetched={
            "earlier": "DOMAIN-SUFFIX,example.com\n",
            "later": "DOMAIN,child.example.com\n",
        })

        for target, artifacts in result.artifacts.items():
            with self.subTest(target=target):
                self.assertFalse(any("Later" in path for path in artifacts.files))
                self.assertFalse(any("Later" in body for body in artifacts.files.values()))
                self.assertEqual(artifacts.stats[1].pruned_shadowed, 1)
                self.assertEqual(artifacts.stats[1].final_count, 0)

    def test_client_only_patch_set_is_absent_on_other_targets(self) -> None:
        self.write_manifest([{"name": "DesktopApps", "policy": "proxy", "sources": []}])
        self.write_patch("DesktopApps", "PROCESS-NAME,MyApp\n", client="mihomo")

        _, result = compile_all(self.root, prefetched={})
        self.assertIn("mihomo/rules/DesktopApps.list", result.artifacts["mihomo"].files)
        qx = result.artifacts["quantumult-x"]
        self.assertNotIn("quantumult-x/rules/DesktopApps.list", qx.files)
        self.assertEqual(qx.stats[0].final_count, 0)
        self.assertEqual(qx.stats[0].omitted_unsupported, 0)

        _, qx_only = compile_all(self.root, targets=["quantumult-x"], prefetched={})
        self.assertEqual(qx_only.artifacts["quantumult-x"].files, qx.files)

    def test_empty_or_invalid_upstream_cannot_be_hidden_by_patch(self) -> None:
        self.write_manifest([{"name": "Example", "policy": "proxy", "sources": ["upstream"]}])
        self.write_patch("Example", "DOMAIN,local.example.com\n")
        for body in ("", "# only comments\n", "UNKNOWN-RULE,example.com\n"):
            with self.subTest(body=body), self.assertRaisesRegex(GuardError, "Upstream sources produced no accepted rules"):
                compile_all(self.root, prefetched={"upstream": body})

    def test_empty_after_exclusions_or_patches_fails_explicitly(self) -> None:
        for mechanism in ("exclusion", "patch"):
            with self.subTest(mechanism=mechanism):
                spec = {"name": "Example", "policy": "proxy", "sources": ["upstream"]}
                fetched = {"upstream": "DOMAIN,example.com\n"}
                if mechanism == "exclusion":
                    spec["exclude_sources"] = ["excluded"]
                    fetched["excluded"] = "DOMAIN,example.com\n"
                else:
                    self.write_patch("Example", "-DOMAIN,example.com\n")
                self.write_manifest([spec])
                with self.assertRaisesRegex(GuardError, "empty after source exclusions and patches"):
                    compile_all(self.root, prefetched=fetched)

    def test_sourceless_set_requires_effective_patch_rules_on_some_client(self) -> None:
        self.write_manifest([{"name": "Example", "policy": "proxy", "sources": []}])
        for patch in ("", "DOMAIN,example.com\n-DOMAIN,example.com\n"):
            with self.subTest(patch=patch):
                self.write_patch("Example", patch, client="mihomo")
                with self.assertRaisesRegex(GuardError, "no sources or effective patch rules"):
                    compile_all(self.root, prefetched={})

    def test_allow_degraded_tolerates_missing_upstream_without_hiding_bad_payloads(self) -> None:
        self.write_manifest([
            {"name": "Patched", "policy": "proxy", "sources": ["missing_a"]},
            {"name": "Unpatched", "policy": "proxy", "sources": ["missing_b"]},
        ])
        self.write_patch("Patched", "DOMAIN,fallback.example.com\n")

        _, result = compile_all(self.root, prefetched={}, strict_fetch=False)
        self.assertEqual(sorted(result.degraded_sources), ["missing_a", "missing_b"])
        self.assertIn("mihomo/rules/Patched.list", result.artifacts["mihomo"].files)
        self.assertNotIn("mihomo/rules/Unpatched.list", result.artifacts["mihomo"].files)

        # An upstream that WAS fetched with 0 valid rules still fails even under strict_fetch=False.
        with self.assertRaisesRegex(GuardError, "Upstream sources produced no accepted rules"):
            compile_all(
                self.root,
                prefetched={"missing_a": "# empty\n", "missing_b": "DOMAIN,ok.example.com\n"},
                strict_fetch=False,
            )

    def test_missing_source_does_not_hide_empty_or_invalid_fetched_sources(self) -> None:
        self.write_manifest([
            {"name": "Example", "policy": "proxy", "sources": ["missing", "fetched"]},
        ])
        self.write_patch("Example", "DOMAIN,fallback.example.com\n")

        for body in ("", "# empty\n", "UNKNOWN-RULE,example.com\n"):
            with self.subTest(body=body), self.assertRaisesRegex(
                GuardError, "Upstream sources produced no accepted rules"
            ):
                compile_all(self.root, prefetched={"fetched": body}, strict_fetch=False)

    def test_missing_source_does_not_hide_rules_emptied_by_exclusions_or_patches(self) -> None:
        for mechanism in ("exclusion", "patch"):
            with self.subTest(mechanism=mechanism):
                spec = {"name": "Example", "policy": "proxy", "sources": ["missing", "fetched"]}
                fetched = {"fetched": "DOMAIN,example.com\n"}
                self.write_patch("Example", "")
                if mechanism == "exclusion":
                    spec["exclude_sources"] = ["excluded"]
                    fetched["excluded"] = "DOMAIN,example.com\n"
                else:
                    self.write_patch("Example", "-DOMAIN,example.com\n")
                self.write_manifest([spec])
                with self.assertRaisesRegex(GuardError, "empty after source exclusions and patches"):
                    compile_all(self.root, prefetched=fetched, strict_fetch=False)

    def test_allow_degraded_keeps_aggregate_validation_for_filtered_sources(self) -> None:
        self.write_manifest([{
            "name": "Example",
            "policy": "proxy",
            "sources": [
                "missing",
                {"uri": "filtered", "include": ["DOMAIN,kept.example.com"]},
                "valid",
            ],
        }])
        _, result = compile_all(self.root, prefetched={
            "filtered": "DOMAIN,filtered.example.com\n",
            "valid": "DOMAIN,valid.example.com\n",
        }, strict_fetch=False)

        self.assertEqual(result.degraded_sources, ["missing"])
        self.assertEqual(result.artifacts["mihomo"].files["mihomo/rules/Example.list"], "valid.example.com\n")

    def test_sync_output_dir_removes_stale_target_files_only_for_built_targets(self) -> None:
        out_dir = self.root / "dist"
        sync_output_dir(
            out_dir,
            {
                "mihomo/rules/AI.list": "+.ai.example\n",
                "mihomo/rules/domain/AI.list": "+.ai.example\n",
                "mihomo/rulesets-mihomo.yaml": "rule-providers: {}\n",
                "surge/rules/AI.list": "DOMAIN-SUFFIX,ai.example\n",
            },
            targets=("mihomo", "surge"),
        )
        # Mihomo switches from domain/AI.list to classical/AI.list on a single-target rebuild:
        sync_output_dir(
            out_dir,
            {
                "mihomo/rules/AI.list": "DOMAIN-SUFFIX,ai.example\n",
                "mihomo/rules/classical/AI.list": "DOMAIN-SUFFIX,ai.example\n",
                "mihomo/rulesets-mihomo.yaml": "rule-providers: {}\n",
            },
            targets=("mihomo",),
        )
        self.assertFalse((out_dir / "mihomo/rules/domain/AI.list").exists())
        self.assertFalse((out_dir / "mihomo/rules/domain").exists())
        self.assertTrue((out_dir / "mihomo/rules/classical/AI.list").is_file())
        # Untargeted surge output is left untouched during a single-target build.
        self.assertTrue((out_dir / "surge/rules/AI.list").is_file())


if __name__ == "__main__":
    unittest.main()
