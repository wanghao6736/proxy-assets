"""Regression coverage for patch ordering and intentionally empty target sets."""

from pathlib import Path
import tempfile
import unittest

import yaml

from rulebuild.compiler import compile_all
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


if __name__ == "__main__":
    unittest.main()
