"""Declarative domain expectations validate final compiled routing before writes."""

from pathlib import Path
import tempfile
import unittest

import yaml

from rulebuild.cli import _cmd_build, build_parser
from rulebuild.compiler import compile_all
from rulebuild.guards import GuardError
from rulebuild.parsers import RuleParseError, load_manifest


class ExpectationTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.config = {
            "version": 1,
            "hosting": {"base_url": "https://example.test/rules"},
            "clients": {
                name: {
                    "final": "通用",
                    "policies": {
                        "proxy": "通用", "academic": "学术", "ai": "AI",
                        "direct": "DIRECT", "apple": "DIRECT", "reject": "REJECT",
                    },
                }
                for name in ("mihomo", "surge", "quantumult-x", "loon")
            },
            "rulesets": [{"name": "Example", "policy": "proxy", "sources": ["source"]}],
            "expectations": [{"host": "api.example.com", "policy": "proxy"}],
        }

    def write_manifest(self) -> Path:
        path = self.root / "manifest.yaml"
        path.write_text(yaml.safe_dump(self.config), encoding="utf-8")
        return path

    def compile(self, fetched: dict[str, str] | None = None, **kwargs):
        self.write_manifest()
        return compile_all(
            self.root,
            prefetched={"source": "DOMAIN-SUFFIX,example.com\n"} if fetched is None else fetched,
            **kwargs,
        )

    def test_optional_expectations_keep_custom_manifests_compatible(self) -> None:
        self.config.pop("expectations")
        manifest, result = self.compile({"source": "DOMAIN,unrelated.example\n"})
        self.assertEqual(manifest.expectations, ())
        self.assertEqual(len(result.artifacts), 4)

    def test_expectation_hosts_are_normalized(self) -> None:
        self.config["expectations"] = [{"host": " API.Example.COM. ", "policy": "proxy"}]
        manifest, result = self.compile()
        self.assertEqual(manifest.expectations[0].host, "api.example.com")
        self.assertEqual(len(result.artifacts), 4)

    def test_malformed_expectations_are_rejected(self) -> None:
        cases = (
            (None, "expectations.*list"),
            ({"host": "api.example.com", "policy": "proxy"}, "expectations.*list"),
            (["api.example.com"], "expectation.*mapping"),
            ([{"host": "api.example.com", "policy": "proxy", "polciy": "ai"}], "Unknown expectation keys"),
            ([{"policy": "proxy"}], "expectation.*host"),
            ([{"host": 123, "policy": "proxy"}], "expectation.*host"),
            ([{"host": "*.example.com", "policy": "proxy"}], "Invalid domain"),
            ([{"host": "https://example.com", "policy": "proxy"}], "Invalid domain"),
            ([{"host": "api.example.com"}], "expectation.*policy"),
            ([{"host": "api.example.com", "policy": 123}], "expectation.*policy"),
            ([{"host": "api.example.com", "policy": "missing"}], "unknown policy.*missing"),
        )
        for expectations, error in cases:
            with self.subTest(expectations=expectations):
                self.config["expectations"] = expectations
                with self.assertRaisesRegex(RuleParseError, error):
                    load_manifest(self.write_manifest())

    def test_duplicate_hosts_and_missing_client_policy_are_rejected(self) -> None:
        for second_policy in ("proxy", "ai"):
            with self.subTest(policy=second_policy):
                self.config["expectations"] = [
                    {"host": "api.example.com", "policy": "proxy"},
                    {"host": "API.EXAMPLE.COM.", "policy": second_policy},
                ]
                with self.assertRaisesRegex(RuleParseError, "duplicate expectation host"):
                    load_manifest(self.write_manifest())
        self.config["expectations"] = [{"host": "api.example.com", "policy": "ai"}]
        del self.config["clients"]["loon"]["policies"]["ai"]
        with self.assertRaisesRegex(RuleParseError, "unknown policy.*ai.*loon"):
            load_manifest(self.write_manifest())

    def test_broad_adblock_parent_cannot_hide_protected_host(self) -> None:
        self.config["rulesets"] = [
            {"name": "AdBlock", "policy": "reject", "sources": ["ads"]},
            {"name": "China", "policy": "direct", "sources": ["china"]},
        ]
        self.config["expectations"] = [{"host": "wxa.wxs.qq.com", "policy": "direct"}]
        shared = self.root / "shared"
        shared.mkdir()
        (shared / "AdBlock.list").write_text("!DOMAIN-SUFFIX,wxs.qq.com\n", encoding="utf-8")
        for target in self.config["clients"]:
            with self.subTest(target=target), self.assertRaisesRegex(
                GuardError, rf"{target}.*wxa\.wxs\.qq\.com.*DIRECT.*REJECT.*AdBlock.*DOMAIN-SUFFIX,qq.com"
            ):
                self.compile({"ads": "DOMAIN-SUFFIX,qq.com\n", "china": "DOMAIN-SUFFIX,wxs.qq.com\n"}, targets=[target])

    def test_earlier_academic_source_cannot_steal_github(self) -> None:
        self.config["rulesets"] = [
            {"name": "Academic", "policy": "academic", "sources": ["academic"]},
            {"name": "Proxy", "policy": "proxy", "sources": ["proxy"]},
        ]
        self.config["expectations"] = [{"host": "github.com", "policy": "proxy"}]
        with self.assertRaisesRegex(GuardError, "github.com.*通用.*学术.*Academic"):
            self.compile({"academic": "DOMAIN-SUFFIX,github.com\n", "proxy": "DOMAIN,github.com\n"})

    def test_final_policy_cannot_replace_an_explicit_domain_match(self) -> None:
        with self.assertRaisesRegex(GuardError, "api.example.com.*no explicit domain match"):
            self.compile({"source": "DOMAIN,unrelated.example\n"})

    def test_equal_effective_policies_are_allowed(self) -> None:
        self.config["rulesets"][0].update(name="China", policy="direct")
        self.config["expectations"][0]["policy"] = "apple"
        _, result = self.compile()
        self.assertEqual(len(result.artifacts), 4)

    def test_only_requested_target_is_checked_after_client_patches(self) -> None:
        self.config["rulesets"][0]["sources"] = []
        directory = self.root / "clients/surge"
        directory.mkdir(parents=True)
        (directory / "Example.list").write_text("DOMAIN,api.example.com\n", encoding="utf-8")
        _, result = self.compile({}, targets=["surge"])
        self.assertEqual(list(result.artifacts), ["surge"])
        with self.assertRaisesRegex(GuardError, "quantumult-x.*no explicit domain match"):
            self.compile({}, targets=["quantumult-x"])

    def test_base_url_override_preserves_expectations(self) -> None:
        manifest, _ = self.compile(base_url_override="https://other.test/rules")
        self.assertEqual(manifest.hosting.base_url, "https://other.test/rules")
        self.assertEqual(len(manifest.expectations), 1)
        self.config["rulesets"][0]["policy"] = "academic"
        with self.assertRaisesRegex(GuardError, "api.example.com.*学术"):
            self.compile(base_url_override="https://other.test/rules")

    def test_degraded_build_still_requires_expectations(self) -> None:
        with self.assertRaisesRegex(GuardError, "api.example.com.*no explicit domain match"):
            self.compile({}, strict_fetch=False)

    def test_guard_failure_leaves_existing_output_untouched(self) -> None:
        self.config["rulesets"][0].update(policy="academic", sources=["local:source.list"])
        self.write_manifest()
        (self.root / "source.list").write_text("DOMAIN-SUFFIX,example.com\n", encoding="utf-8")
        output = self.root / "dist"
        stale = output / "surge/rules/Old.list"
        stale.parent.mkdir(parents=True)
        stale.write_text("old rules\n", encoding="utf-8")
        (output / "MANIFEST.json").write_text("old manifest\n", encoding="utf-8")
        before = {p.relative_to(output): p.read_bytes() for p in output.rglob("*") if p.is_file()}
        args = build_parser().parse_args([
            "build", "--inputs-dir", str(self.root), "--out-dir", str(output), "--target", "surge",
        ])
        with self.assertRaisesRegex(GuardError, "surge.*api.example.com"):
            _cmd_build(args)
        self.assertEqual(before, {p.relative_to(output): p.read_bytes() for p in output.rglob("*") if p.is_file()})

    def test_qx_checks_optimized_priority_and_longest_suffix(self) -> None:
        for earlier, later in (
            ("DOMAIN-SUFFIX,example.com", "DOMAIN,api.example.com"),
            ("DOMAIN-SUFFIX,example.com", "DOMAIN-SUFFIX,api.example.com"),
            ("DOMAIN-WILDCARD,api*.example.com", "DOMAIN-SUFFIX,example.com"),
            ("DOMAIN-KEYWORD,api", "DOMAIN-WILDCARD,api*.example.com"),
        ):
            with self.subTest(earlier=earlier, later=later):
                self.config["rulesets"] = [
                    {"name": "Earlier", "policy": "proxy", "sources": ["earlier"]},
                    {"name": "Later", "policy": "ai", "sources": ["later"], "prune_shadowed": False},
                ]
                with self.assertRaisesRegex(GuardError, "quantumult-x.*optimized.*api.example.com.*AI.*Later"):
                    self.compile({"earlier": earlier + "\n", "later": later + "\n"}, targets=["quantumult-x"])

    def test_qx_checks_sequential_mode_too(self) -> None:
        self.config["expectations"][0]["policy"] = "ai"
        self.config["rulesets"] = [
            {"name": "Earlier", "policy": "proxy", "sources": ["earlier"]},
            {"name": "Later", "policy": "ai", "sources": ["later"], "prune_shadowed": False},
        ]
        with self.assertRaisesRegex(GuardError, "quantumult-x.*sequential.*api.example.com.*Earlier"):
            self.compile({"earlier": "DOMAIN-SUFFIX,example.com\n", "later": "DOMAIN,api.example.com\n"}, targets=["quantumult-x"])

    def test_wildcards_match_only_when_the_result_is_unambiguous(self) -> None:
        self.compile({"source": "DOMAIN-WILDCARD,a?i*.example.com\n"})
        self.config["expectations"][0]["host"] = "a.b.example.com"
        with self.assertRaisesRegex(GuardError, "indeterminate.*DOMAIN-WILDCARD"):
            self.compile({"source": "DOMAIN-WILDCARD,*.example.com\n"})

    def test_unrelated_wildcard_does_not_block_a_definite_match(self) -> None:
        self.compile({"source": "DOMAIN-WILDCARD,*.unrelated.example\nDOMAIN,api.example.com\n"})

    def test_preceding_regex_is_indeterminate_but_later_regex_cannot_override_match(self) -> None:
        with self.assertRaisesRegex(GuardError, "indeterminate.*DOMAIN-REGEX"):
            self.compile({"source": "DOMAIN-REGEX,^api.*\\.com$\nDOMAIN,api.example.com\n"}, targets=["mihomo"])
        self.compile({"source": "DOMAIN,api.example.com\nDOMAIN-REGEX,^api.*\\.com$\n"}, targets=["mihomo"])

    def test_unrelated_preceding_regex_blocks_only_targets_that_retain_it(self) -> None:
        source = "DOMAIN-REGEX,^unrelated\\.example$\nDOMAIN,api.example.com\n"
        for target in ("mihomo", "loon"):
            with self.subTest(target=target), self.assertRaisesRegex(
                GuardError, rf"{target}.*api\.example\.com.*indeterminate.*DOMAIN-REGEX"
            ):
                self.compile({"source": source}, targets=[target])
        for target in ("surge", "quantumult-x"):
            with self.subTest(target=target):
                _, result = self.compile({"source": source}, targets=[target])
                stats = result.artifacts[target].stats[0]
                self.assertEqual(stats.omitted_unsupported, 1)
                self.assertEqual(stats.final_count, 1)


if __name__ == "__main__":
    unittest.main()
