"""Unit and integration tests for ``rulebuild``."""

from __future__ import annotations

import argparse
import ipaddress
import json
from pathlib import Path
import tempfile
import unittest

import yaml

from rulebuild.algebra import RuleIndex, apply_patches, fold_internal_rules
from rulebuild.cli import _cmd_check
from rulebuild.compiler import build_manifest_json, compile_all
from rulebuild.guards import (
    GuardError,
    audit_qx_specificity_parity,
    check_broad_poison,
    check_privacy,
    evaluate_drift,
)
from rulebuild.models import (
    CompiledRuleset,
    ClientSpec,
    HostingSpec,
    PatchEntry,
    RuleIR,
    RuleKind,
    RulesetSpec,
    RulesetStats,
    SourceSpec,
)
from rulebuild.parsers import RuleParseError, load_manifest, parse_patch_file, parse_rule_line, parse_source_rules
from rulebuild.targets import MihomoTarget, QuantumultXTarget, resolve_target


class FormatAdapterTests(unittest.TestCase):
    def test_heterogeneous_syntaxes_normalize_to_identical_ir(self) -> None:
        r_meta = parse_rule_line("+.OpenAI.com.")
        r_surge = parse_rule_line("DOMAIN-SUFFIX, openai.com, PureNode")
        r_qx = parse_rule_line("host-suffix, OPENAI.COM, proxy, force-remote-dns")
        r_adblock = parse_rule_line("||openai.com^$third-party")

        expected = RuleIR(RuleKind.DOMAIN_SUFFIX, "openai.com", no_resolve=False)
        self.assertEqual(r_meta, expected)
        self.assertEqual(r_surge, expected)
        self.assertEqual(r_qx, expected)
        self.assertEqual(r_adblock, expected)

    def test_cidr_canonicalization_and_no_resolve(self) -> None:
        bare_v4 = parse_rule_line("91.108.4.5/22")
        self.assertEqual(bare_v4, RuleIR(RuleKind.IP_CIDR, "91.108.4.0/22", no_resolve=False))

        qx_v6 = parse_rule_line("ip6-cidr, 2001:db8::1/32, direct, no-resolve")
        self.assertEqual(qx_v6, RuleIR(RuleKind.IP_CIDR6, "2001:db8::/32", no_resolve=True))

        asn = parse_rule_line("IP-ASN, AS0132203, DIRECT, no-resolve")
        self.assertEqual(asn, RuleIR(RuleKind.IP_ASN, "132203", no_resolve=True))

    def test_clash_yaml_and_html_rejection(self) -> None:
        yaml_doc = "payload:\n  - '+.scholar.google.com'\n  - 'scholar.google.ae' # inline\n"
        rules, skipped = parse_source_rules(yaml_doc, SourceSpec("https://example.com/a.yaml"))
        self.assertEqual(skipped, 0)
        self.assertEqual(
            rules,
            [
                RuleIR(RuleKind.DOMAIN_SUFFIX, "scholar.google.com"),
                RuleIR(RuleKind.DOMAIN, "scholar.google.ae"),
            ],
        )

        with self.assertRaises(RuleParseError):
            parse_source_rules("<!DOCTYPE html><html>502 Bad Gateway</html>", SourceSpec("u"))

    def test_hosts_adapter(self) -> None:
        hosts = "127.0.0.1 localhost\n0.0.0.0 Ads.Example.com\n"
        rules, skipped = parse_source_rules(hosts, SourceSpec("u", format="hosts"))
        self.assertEqual(skipped, 1)
        self.assertEqual(rules, [RuleIR(RuleKind.DOMAIN, "ads.example.com")])

    def test_domain_regex_with_comma_quantifiers(self) -> None:
        r_with_policy = parse_rule_line(r"DOMAIN-REGEX,^foo\.[a-z]{1,3}\.com$,PROXY")
        self.assertEqual(r_with_policy, RuleIR(RuleKind.DOMAIN_REGEX, r"^foo\.[a-z]{1,3}\.com$"))

        r_bare = parse_rule_line(r"DOMAIN-REGEX,^bar-[0-9]{2,4}\.net$")
        self.assertEqual(r_bare, RuleIR(RuleKind.DOMAIN_REGEX, r"^bar-[0-9]{2,4}\.net$"))

        with self.assertRaises(RuleParseError):
            parse_rule_line("DOMAIN-REGEX,[unclosed")


class AlgebraAndSubsumptionTests(unittest.TestCase):
    def test_coalesced_cidr_and_domain_containment(self) -> None:
        idx = RuleIndex([
            RuleIR(RuleKind.DOMAIN_SUFFIX, "wiley.com"),
            RuleIR(RuleKind.DOMAIN, "exact.only.org"),
            RuleIR(RuleKind.DOMAIN_KEYWORD, "spotify"),
            RuleIR(RuleKind.DOMAIN_WILDCARD, "*.cdn.example.net"),
            # Two adjacent /9 blocks coalesce to cover the entire 10.0.0.0/8
            RuleIR(RuleKind.IP_CIDR, "10.0.0.0/9"),
            RuleIR(RuleKind.IP_CIDR, "10.128.0.0/9"),
        ])

        self.assertTrue(idx.subsumes(RuleIR(RuleKind.DOMAIN, "images.publishing.wiley.com")))
        self.assertTrue(idx.subsumes(RuleIR(RuleKind.DOMAIN_SUFFIX, "onlinelibrary.wiley.com")))
        # Exact host does NOT cover its entire suffix
        self.assertFalse(idx.subsumes(RuleIR(RuleKind.DOMAIN_SUFFIX, "exact.only.org")))
        self.assertTrue(idx.subsumes(RuleIR(RuleKind.DOMAIN, "exact.only.org")))
        # Keyword covers suffix containing it
        self.assertTrue(idx.subsumes(RuleIR(RuleKind.DOMAIN_SUFFIX, "spotifycdn.com")))
        # Suffix covers wildcard beneath it, while exact host does not
        self.assertTrue(idx.subsumes(RuleIR(RuleKind.DOMAIN_WILDCARD, "*.wiley.com")))
        self.assertFalse(idx.subsumes(RuleIR(RuleKind.DOMAIN_WILDCARD, "*.exact.only.org")))
        # Wildcard covers single-label domain/narrower wildcard across all 4 cores, not multi-label
        self.assertTrue(idx.subsumes(RuleIR(RuleKind.DOMAIN, "edge1.cdn.example.net")))
        self.assertTrue(idx.subsumes(RuleIR(RuleKind.DOMAIN_WILDCARD, "edge*.cdn.example.net")))
        self.assertFalse(idx.subsumes(RuleIR(RuleKind.DOMAIN, "a.b.cdn.example.net")))
        self.assertFalse(idx.subsumes(RuleIR(RuleKind.DOMAIN, "cdn.example.net")))
        # Coalesced CIDR check
        self.assertTrue(idx.subsumes(RuleIR(RuleKind.IP_CIDR, "10.0.0.0/8")))
        self.assertFalse(idx.subsumes(RuleIR(RuleKind.IP_CIDR, "192.168.0.0/16")))

    def test_fold_internal_and_pinned_preservation(self) -> None:
        raw = [
            RuleIR(RuleKind.DOMAIN, "wxa.wxs.qq.com"),
            RuleIR(RuleKind.DOMAIN, "sub.wxs.qq.com"),
            RuleIR(RuleKind.DOMAIN_SUFFIX, "wxs.qq.com"),
            RuleIR(RuleKind.IP_CIDR, "10.1.0.0/16"),
            RuleIR(RuleKind.IP_CIDR, "10.0.0.0/8"),
        ]
        pinned = frozenset({(RuleKind.DOMAIN, "wxa.wxs.qq.com")})
        folded, dropped = fold_internal_rules(raw, pinned_keys=pinned)
        self.assertEqual(dropped, 2)
        self.assertEqual(
            folded,
            [
                RuleIR(RuleKind.DOMAIN, "wxa.wxs.qq.com"),
                RuleIR(RuleKind.DOMAIN_SUFFIX, "wxs.qq.com"),
                RuleIR(RuleKind.IP_CIDR, "10.0.0.0/8"),
            ],
        )

    def test_fold_internal_preserves_domain_and_suffix_alongside_keyword(self) -> None:
        raw = [
            RuleIR(RuleKind.DOMAIN, "youtubei.googleapis.com"),
            RuleIR(RuleKind.DOMAIN_SUFFIX, "youtube.com"),
            RuleIR(RuleKind.DOMAIN_KEYWORD, "youtube"),
        ]
        folded, dropped = fold_internal_rules(raw)
        self.assertEqual(dropped, 0)
        self.assertEqual(folded, raw)

    def test_patch_add_remove_and_subtree_bang(self) -> None:
        base = [
            RuleIR(RuleKind.IP_CIDR, "198.18.0.0/15"),
            RuleIR(RuleKind.IP_CIDR, "224.0.0.0/3"),
            RuleIR(RuleKind.DOMAIN_SUFFIX, "wxa.wxs.qq.com"),
            RuleIR(RuleKind.DOMAIN, "vd.l.qq.com"),
            RuleIR(RuleKind.DOMAIN, "real-ad.example.com"),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            pfile = Path(tmp) / "patch.list"
            pfile.write_text(
                "!IP-CIDR,198.18.0.0/15\n"
                "!IP-CIDR,224.0.0.0/3\n"
                "+IP-CIDR,224.0.0.0/24\n"
                "!DOMAIN-SUFFIX,wxs.qq.com\n"
                "-DOMAIN,vd.l.qq.com\n",
                encoding="utf-8",
            )
            patches = parse_patch_file(pfile)

        out, pinned, added, removed = apply_patches(base, patches)
        self.assertEqual(added, 1)
        self.assertEqual(removed, 4)
        self.assertIn((RuleKind.IP_CIDR, "224.0.0.0/24"), pinned)
        self.assertEqual(
            out,
            [
                RuleIR(RuleKind.IP_CIDR, "224.0.0.0/24"),
                RuleIR(RuleKind.DOMAIN, "real-ad.example.com"),
            ],
        )

        # Re-pinning an upstream rule and later removing it counts as 1 logical removal, not 2.
        base_dup = [RuleIR(RuleKind.DOMAIN, "dup.example.com")]
        patches_dup = [
            PatchEntry("add", RuleIR(RuleKind.DOMAIN, "dup.example.com")),
            PatchEntry("remove", RuleIR(RuleKind.DOMAIN, "dup.example.com")),
        ]
        out_dup, pinned_dup, add_dup, rem_dup = apply_patches(base_dup, patches_dup)
        self.assertEqual((out_dup, pinned_dup, add_dup, rem_dup), ([], frozenset(), 0, 1))


class PipelineAndGuardsTests(unittest.TestCase):
    def test_multi_target_pipeline_and_qx_specificity_parity(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "shared").mkdir()
            (root / "clients" / "mihomo").mkdir(parents=True)
            (root / "clients" / "quantumult-x").mkdir(parents=True)

            (root / "manifest.yaml").write_text(
                """
version: 1
hosting:
  base_url: https://example.com/rules
  interval: 86400
clients:
  mihomo:
    final: FinalGroup
    geoip_cn: DIRECT
    geosite_cn: DIRECT
    policies: {direct: DIRECT, reject: REJECT, academic: Academic, streaming: Media, apple: Apple, proxy: Proxy}
  surge:
    final: FinalGroup
    geoip_cn: DIRECT
    policies: {direct: DIRECT, reject: REJECT, academic: Academic, streaming: Media, apple: Apple, proxy: Proxy}
  quantumult-x:
    final: 通用
    geoip_cn: direct
    policies: {direct: direct, reject: reject, academic: 学术, streaming: 流媒体, apple: direct, proxy: 通用}
  loon:
    final: PROXY
    geoip_cn: DIRECT
    policies: {direct: DIRECT, reject: REJECT, academic: 学术, streaming: 流媒体, apple: 苹果, proxy: PROXY}
rulesets:
  - name: LAN
    policy: direct
    sources: [https://up.test/lan.list]
  - name: Academic
    policy: academic
    sources: [https://up.test/academic.list]
    exclude_sources: [https://up.test/scholar-blocked.list]
  - name: AdBlock
    policy: reject
    sources: [https://up.test/ads.list]
  - name: Streaming
    policy: streaming
    sources: [https://up.test/media.list]
  - name: Apple
    policy: apple
    sources: [https://up.test/apple.list]
  - name: Proxy
    policy: proxy
    sources: [https://up.test/scholar-blocked.list, https://up.test/proxy.list]
""",
                encoding="utf-8",
            )

            # Desktop-only process rule & QX-only multicast override
            (root / "clients" / "mihomo" / "Proxy.list").write_text(
                "+PROCESS-NAME,Claude\n", encoding="utf-8"
            )
            (root / "clients" / "quantumult-x" / "LAN.list").write_text(
                "!IP-CIDR,224.0.0.0/3\n+IP-CIDR,224.0.0.0/24\n", encoding="utf-8"
            )
            (root / "shared" / "AdBlock.list").write_text(
                "!DOMAIN-SUFFIX,wxs.qq.com\n", encoding="utf-8"
            )

            prefetched = {
                "https://up.test/lan.list": "10.0.0.0/8\n224.0.0.0/3\n+.local\n",
                "https://up.test/academic.list": "+.wiley.com\n+.sci-hub.se\n",
                "https://up.test/scholar-blocked.list": "+.sci-hub.se\n",
                "https://up.test/ads.list": (
                    "+.images.publishing.wiley.com\n"
                    "+.wxa.wxs.qq.com\n"
                    "+.doubleclick.net\n"
                ),
                "https://up.test/media.list": "+.tv.apple.com\n",
                "https://up.test/apple.list": "+.apple.com\n+.tv.apple.com\n",
                "https://up.test/proxy.list": "+.google.com\n+.tv.apple.com\n",
            }

            manifest, result = compile_all(root, prefetched=prefetched)
            self.assertEqual(result.specificity_warnings, [])

            # 1. Academic excluded sci-hub.se, while Proxy kept sci-hub.se
            self.assertNotIn("sci-hub.se", result.artifacts["surge"].files["surge/rules/Academic.list"])
            self.assertIn("DOMAIN-SUFFIX,sci-hub.se", result.artifacts["surge"].files["surge/rules/Proxy.list"])

            # 2. AdBlock lost both wiley.com child (via Academic priority) and wxa.wxs.qq.com (via !patch)
            qx_ads = result.artifacts["quantumult-x"].files["quantumult-x/rules/AdBlock.list"]
            self.assertEqual(qx_ads.strip(), "host-suffix, doubleclick.net, reject")

            # 3. Streaming owns tv.apple.com; Apple keeps apple.com (narrow child does not erase parent!)
            qx_apple = result.artifacts["quantumult-x"].files["quantumult-x/rules/Apple.list"]
            self.assertEqual(qx_apple.strip(), "host-suffix, apple.com, direct")

            # 4. Mihomo pure-domain sets automatically upgrade to `behavior: domain`
            mihomo_yaml = result.artifacts["mihomo"].files["mihomo/rulesets-mihomo.yaml"]
            self.assertIn("  Apple:\n    type: http\n    behavior: domain", mihomo_yaml)
            self.assertIn("PROCESS-NAME,Claude", result.artifacts["mihomo"].files["mihomo/rules/Proxy.list"])
            self.assertNotIn("Claude", result.artifacts["quantumult-x"].files["quantumult-x/rules/Proxy.list"])

            # 5. QX loads business resources before its local DNS-saving fallback.
            surge_conf = result.artifacts["surge"].files["surge/rulesets-surge.conf"]
            self.assertIn("FINAL,FinalGroup,dns-failed", surge_conf)
            qx_conf = result.artifacts["quantumult-x"].files["quantumult-x/rulesets-quantumult-x.conf"]
            self.assertIn("tag=LAN, force-policy=direct, inserted-resource=true", qx_conf)
            self.assertEqual(qx_conf.count("inserted-resource=true"), 6)
            self.assertIn("host-keyword, ., 通用\ngeoip, cn, direct\nfinal, 通用", qx_conf)
            self.assertNotIn("quantumult-x/fallback-domain.list", result.artifacts["quantumult-x"].files)
            self.assertIn("224.0.0.0/24", result.artifacts["quantumult-x"].files["quantumult-x/rules/LAN.list"])
            self.assertNotIn("224.0.0.0/3", result.artifacts["quantumult-x"].files["quantumult-x/rules/LAN.list"])

            # Additional Mihomo format copies are files, not new business sets.
            published = json.loads(build_manifest_json(manifest, result, repo_dir=root))
            self.assertEqual(published["counts"]["mihomo_rulesets"], 6)
            self.assertEqual(published["counts"]["mihomo_rule_files"], 12)
            self.assertEqual(published["counts"]["quantumult-x_rulesets"], 6)
            self.assertEqual(published["counts"]["quantumult-x_rule_files"], 6)
            self.assertIn("mihomo/rules/domain/Apple.list", published["files"])
            self.assertNotIn("quantumult-x/fallback-domain.list", published["files"])

    def test_qx_specificity_guard_catches_keyword_before_suffix(self) -> None:
        earlier = CompiledRuleset(
            spec=RulesetSpec(name="Streaming", policy="streaming", sources=()),
            rules=(RuleIR(RuleKind.DOMAIN_KEYWORD, "youtube"),),
            no_resolve=False,
            stats=RulesetStats(name="Streaming", policy_key="streaming"),
        )
        later = CompiledRuleset(
            spec=RulesetSpec(name="Proxy", policy="proxy", sources=()),
            rules=(RuleIR(RuleKind.DOMAIN_SUFFIX, "googleapis.com"),),
            no_resolve=False,
            stats=RulesetStats(name="Proxy", policy_key="proxy"),
        )
        warnings = audit_qx_specificity_parity([earlier, later])
        self.assertEqual(len(warnings), 1)
        self.assertIn("DOMAIN-KEYWORD,youtube", warnings[0])

        # Disjoint exact domains are safe; a keyword can still match a wildcard's free label.
        wc_earlier = CompiledRuleset(
            spec=RulesetSpec(name="Streaming", policy="streaming", sources=()),
            rules=(RuleIR(RuleKind.DOMAIN_WILDCARD, "*.googlevideo.com"),),
            no_resolve=False,
            stats=RulesetStats(name="Streaming", policy_key="streaming"),
        )
        exact_later = CompiledRuleset(
            spec=RulesetSpec(name="Proxy", policy="proxy", sources=()),
            rules=(RuleIR(RuleKind.DOMAIN, "other.example.com"),),
            no_resolve=False,
            stats=RulesetStats(name="Proxy", policy_key="proxy"),
        )
        wc_later = CompiledRuleset(
            spec=RulesetSpec(name="ProxyWildcard", policy="proxy", sources=()),
            rules=(RuleIR(RuleKind.DOMAIN_WILDCARD, "*.googleapis.com"),),
            no_resolve=False,
            stats=RulesetStats(name="ProxyWildcard", policy_key="proxy"),
        )
        self.assertEqual(audit_qx_specificity_parity([wc_earlier, exact_later]), [])
        self.assertEqual(len(audit_qx_specificity_parity([earlier, wc_later])), 1)

        # Logical policies that resolve to the same QX target policy do not conflict.
        qx_client = ClientSpec(
            "quantumult-x", "通用", "direct", None, {"apple": "direct", "direct": "direct"}
        )
        apple_set = CompiledRuleset(
            spec=RulesetSpec(name="Apple", policy="apple", sources=()),
            rules=(RuleIR(RuleKind.DOMAIN_KEYWORD, "apple"),),
            no_resolve=False,
            stats=RulesetStats(name="Apple", policy_key="apple"),
        )
        china_set = CompiledRuleset(
            spec=RulesetSpec(name="China", policy="direct", sources=()),
            rules=(RuleIR(RuleKind.DOMAIN_SUFFIX, "cn"),),
            no_resolve=False,
            stats=RulesetStats(name="China", policy_key="direct"),
        )
        self.assertEqual(audit_qx_specificity_parity([apple_set, china_set], qx_client), [])

    def test_qx_specificity_guard_checks_host_intersections(self) -> None:
        cases = (
            ("DOMAIN-WILDCARD", "*.googlevideo.com", "DOMAIN", "other.example.com", False),
            ("DOMAIN-KEYWORD", "youtube", "DOMAIN", "other.example.com", False),
            ("DOMAIN-WILDCARD", "*.googlevideo.com", "DOMAIN", "edge.googlevideo.com", True),
            ("DOMAIN-WILDCARD", "*.googlevideo.com", "DOMAIN", "cdn.a.googlevideo.com", True),
            ("DOMAIN-KEYWORD", "youtube", "DOMAIN", "youtube.googleapis.com", True),
            ("DOMAIN-WILDCARD", "*.googlevideo.com", "DOMAIN-SUFFIX", "googleapis.com", False),
            ("DOMAIN-WILDCARD", "?example.com", "DOMAIN-SUFFIX", "example.com", False),
            ("DOMAIN-WILDCARD", "??.example.com", "DOMAIN-SUFFIX", "example.com", True),
            ("DOMAIN-WILDCARD", "*.googlevideo.com", "DOMAIN-SUFFIX", "googlevideo.com", True),
            ("DOMAIN-WILDCARD", "api.*", "DOMAIN-SUFFIX", "example.com", True),
            ("DOMAIN-WILDCARD", "example.*", "DOMAIN-SUFFIX", "example.com", True),
            ("DOMAIN-KEYWORD", "youtube", "DOMAIN-SUFFIX", "googleapis.com", True),
            ("DOMAIN-KEYWORD", "youtube", "DOMAIN-WILDCARD", "*.googleapis.com", True),
            ("DOMAIN-KEYWORD", "youtube", "DOMAIN-WILDCARD", "??.example.com", False),
            ("DOMAIN-KEYWORD", "apple", "DOMAIN-WILDCARD", "a?ple.example.com", True),
            ("DOMAIN-KEYWORD", "apple", "DOMAIN-WILDCARD", "app*le.example.com", True),
        )
        for earlier_kind, earlier_value, later_kind, later_value, conflict in cases:
            with self.subTest(earlier=earlier_value, later=(later_kind, later_value)):
                sets = [
                    CompiledRuleset(
                        spec=RulesetSpec(name=name, policy=policy, sources=()),
                        rules=(RuleIR(RuleKind(kind), value),),
                        no_resolve=False,
                        stats=RulesetStats(name=name, policy_key=policy),
                    )
                    for name, policy, kind, value in (
                        ("Earlier", "streaming", earlier_kind, earlier_value),
                        ("Later", "proxy", later_kind, later_value),
                    )
                ]
                self.assertEqual(len(audit_qx_specificity_parity(sets)), int(conflict))
                # An unrelated exact rule must not hide an overlap with a later suffix/wildcard.
                sets[1].rules += (RuleIR(RuleKind.DOMAIN, "unrelated.invalid"),)
                self.assertEqual(len(audit_qx_specificity_parity(sets)), int(conflict))

    def test_qx_disjoint_rules_survive_compilation_and_shadowed_exact_rules_are_pruned(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "manifest.yaml").write_text(yaml.safe_dump({
                "version": 1,
                "hosting": {"base_url": "https://example.com/rules"},
                "clients": {
                    name: {"final": "Proxy", "policies": {"streaming": "Streaming", "proxy": "Proxy"}}
                    for name in ("mihomo", "surge", "quantumult-x", "loon")
                },
                "rulesets": [
                    {"name": "Earlier", "policy": "streaming", "sources": ["earlier"]},
                    {"name": "Later", "policy": "proxy", "sources": ["later"]},
                ],
            }), encoding="utf-8")
            for domain, pruned in (("other.example.com", 0), ("edge.googlevideo.com", 1)):
                with self.subTest(domain=domain):
                    _, result = compile_all(root, prefetched={
                        "earlier": "DOMAIN-WILDCARD,*.googlevideo.com\n",
                        "later": f"DOMAIN,{domain}\n",
                    })
                    self.assertEqual(result.specificity_warnings, [])
                    for bundle in result.artifacts.values():
                        self.assertEqual(bundle.stats[1].pruned_shadowed, pruned)
                        self.assertEqual(bundle.stats[1].final_count, 1 - pruned)

    def test_security_and_poison_guards(self) -> None:
        with self.assertRaises(GuardError):
            check_privacy("surge/rules/AI.list", "DOMAIN,a.com\n# /Users/alice/secret\n")
        with self.assertRaises(GuardError):
            check_privacy("mihomo/rulesets.yaml", "url: https://sub.store/download/collection/x")
        with self.assertRaises(GuardError):
            check_broad_poison("Proxy", [RuleIR(RuleKind.DOMAIN_SUFFIX, "com")])
        with self.assertRaises(GuardError):
            check_broad_poison("LAN", [RuleIR(RuleKind.IP_CIDR, "0.0.0.0/0")])

    def test_drift_guard_flags_large_shrink(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "surge" / "rules").mkdir(parents=True)
            old_body = "\n".join(f"DOMAIN,host{i}.example.com" for i in range(50)) + "\n"
            (base / "surge" / "rules" / "AI.list").write_text(old_body, encoding="utf-8")

            shrunk = "\n".join(f"DOMAIN,host{i}.example.com" for i in range(10)) + "\n"
            report = evaluate_drift({"surge/rules/AI.list": shrunk}, base)
            self.assertFalse(report.clean)
            self.assertIn("shrink>30%", report.files[0].flags)

    def test_cli_check_validates_local_domain_modules_and_orphans(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "domains").mkdir()
            (root / "domains" / "ScholarOversea.list").write_text(
                "DOMAIN-SUFFIX,overleaf.com\n", encoding="utf-8"
            )
            (root / "manifest.yaml").write_text(
                """
version: 1
hosting:
  base_url: https://example.com/rules
  interval: 86400
clients:
  surge:
    final: Final
    policies: {academic: Academic}
rulesets:
  - name: Academic
    policy: academic
    sources: [local:domains/ScholarOversea.list]
""",
                encoding="utf-8",
            )
            self.assertEqual(_cmd_check(argparse.Namespace(inputs_dir=root)), 0)

            # Unreferenced file in domains/ must be caught as orphan
            (root / "domains" / "Unused.list").write_text("DOMAIN,a.com\n", encoding="utf-8")
            with self.assertRaises(RuleParseError):
                _cmd_check(argparse.Namespace(inputs_dir=root))
            (root / "domains" / "Unused.list").unlink()

            # Offline check also enforces allow_kinds and poison guards on custom patches
            (root / "manifest.yaml").write_text(
                (root / "manifest.yaml").read_text(encoding="utf-8")
                + "    allow_kinds: [DOMAIN, DOMAIN-SUFFIX]\n",
                encoding="utf-8",
            )
            (root / "shared").mkdir()
            (root / "shared" / "Academic.list").write_text(
                "DOMAIN-KEYWORD,overleaf\n", encoding="utf-8"
            )
            with self.assertRaisesRegex(ValueError, "violates allow_kinds"):
                _cmd_check(argparse.Namespace(inputs_dir=root))

            (root / "shared" / "Academic.list").write_text(
                "DOMAIN-SUFFIX,com\n", encoding="utf-8"
            )
            with self.assertRaisesRegex(GuardError, "broad TLD suffix"):
                _cmd_check(argparse.Namespace(inputs_dir=root))


class ResourceBindingTests(unittest.TestCase):
    def test_shared_protections_cover_upstream_rule_variants(self) -> None:
        inputs_root = Path(__file__).resolve().parents[1] / "inputs"
        shared = inputs_root / "shared"
        protected_hosts = (
            "fairplay.l.qq.com",
            "livew.l.qq.com",
            "vd.l.qq.com",
            "vi.l.qq.com",
            "sdkapp.uve.weibo.com",
            "wxa.wxs.qq.com",
            "gvideo.qpic.cn",
            "wx.qlogo.cn",
            "servicewechat.com",
        )
        upstream_ads = [
            *(RuleIR(RuleKind.DOMAIN, h) for h in protected_hosts),
            *(RuleIR(RuleKind.DOMAIN_SUFFIX, h) for h in protected_hosts),
            RuleIR(RuleKind.DOMAIN, "l.qq.com"),
            RuleIR(RuleKind.DOMAIN_SUFFIX, "l.qq.com"),
            RuleIR(RuleKind.DOMAIN_SUFFIX, "c.l.qq.com"),
            RuleIR(RuleKind.DOMAIN_SUFFIX, "doubleclick.net"),
        ]
        ads, _, _, _ = apply_patches(upstream_ads, parse_patch_file(shared / "AdBlock.list"))
        self.assertEqual(
            ads,
            [
                RuleIR(RuleKind.DOMAIN_SUFFIX, "c.l.qq.com"),
                RuleIR(RuleKind.DOMAIN_SUFFIX, "doubleclick.net"),
            ],
        )

        # scite.ai is routed uniformly via shared Proxy rather than Academic or per-client DNS hacks.
        scholar_oversea = (inputs_root / "domains" / "ScholarOversea.list").read_text(encoding="utf-8")
        self.assertNotIn("scite.ai", scholar_oversea)
        proxy_patches = parse_patch_file(shared / "Proxy.list")
        self.assertIn(PatchEntry("add", RuleIR(RuleKind.DOMAIN_SUFFIX, "scite.ai")), proxy_patches)

        lan, _, _, _ = apply_patches([
            RuleIR(RuleKind.IP_CIDR, "198.18.0.0/15"),
            RuleIR(RuleKind.IP_CIDR, "198.19.0.0/16"),
            RuleIR(RuleKind.IP_CIDR, "10.0.0.0/8"),
        ], parse_patch_file(shared / "LAN.list"))
        index = RuleIndex(lan)
        self.assertFalse(index.subsumes(RuleIR(RuleKind.IP_CIDR, "198.18.0.1/32")))
        self.assertFalse(index.subsumes(RuleIR(RuleKind.IP_CIDR, "198.19.0.1/32")))
        self.assertTrue(index.subsumes(RuleIR(RuleKind.IP_CIDR, "10.1.2.3/32")))

    def test_mihomo_behavior_change_uses_distinct_url_and_cache_path(self) -> None:
        target = MihomoTarget()
        client = ClientSpec("mihomo", "Final", None, None, {"streaming": "Media"})
        hosting = HostingSpec("https://example.com/rules")
        variants = {
            "domain": (RuleIR(RuleKind.DOMAIN_SUFFIX, "netflix.com"),),
            "ipcidr": (RuleIR(RuleKind.IP_CIDR, "192.0.2.0/24"),),
            "classical": (RuleIR(RuleKind.DOMAIN_KEYWORD, "netflix"),),
        }
        urls, paths = set(), set()
        for behavior, rules in variants.items():
            with self.subTest(behavior=behavior):
                compiled = CompiledRuleset(
                    RulesetSpec("Streaming", "streaming", ()), rules, False,
                    RulesetStats("Streaming", "streaming"),
                )
                files = target.render_bindings([compiled], client, hosting)
                provider = yaml.safe_load(files["mihomo/rulesets-mihomo.yaml"])["rule-providers"]["Streaming"]
                relpath = provider["url"].removeprefix(hosting.base_url + "/")
                self.assertEqual(provider["behavior"], behavior)
                self.assertEqual(files[relpath], target.render_ruleset(compiled, client))
                urls.add(provider["url"])
                paths.add(provider["path"])
        self.assertEqual(len(urls), 3)
        self.assertEqual(len(paths), 3)

        # A content-only update keeps its cache identity stable.
        updated = CompiledRuleset(
            RulesetSpec("Streaming", "streaming", ()),
            (RuleIR(RuleKind.DOMAIN_SUFFIX, "youtube.com"),), False,
            RulesetStats("Streaming", "streaming"),
        )
        provider = yaml.safe_load(target.render_bindings([updated], client, hosting)["mihomo/rulesets-mihomo.yaml"])["rule-providers"]["Streaming"]
        self.assertIn(provider["url"], urls)
        self.assertIn(provider["path"], paths)

    def test_qx_business_order_precedes_local_fallback_in_both_modes(self) -> None:
        target = QuantumultXTarget()
        hosting = HostingSpec("https://example.com/rules")
        client = ClientSpec("quantumult-x", "通用", "direct", None, {
            "direct": "direct", "ai": "AI", "streaming": "流媒体", "reject": "reject",
            "academic": "学术", "residential": "家宽", "telegram": "Telegram", "proxy": "通用",
        })
        definitions = [
            ("LAN", "direct", "lan", True),
            ("AdBlock", "reject", "ads.example.cn", False),
            ("Academic", "academic", "papers.example", False),
            ("AI", "ai", "ai.example", False),
            ("Residential", "residential", "pay.example", False),
            ("Streaming", "streaming", "tv.apple.com", False),
            ("Apple", "direct", "apple.com", False),
            ("Telegram", "telegram", "tg.example", True),
            ("Proxy", "proxy", "proxy.example", False),
            ("China", "direct", "cn", False),
        ]
        extra_rules = {
            "LAN": (RuleIR(RuleKind.IP_CIDR, "10.0.0.0/8"),),
            "AI": (RuleIR(RuleKind.DOMAIN_SUFFIX, "shared.example"),),
            # Deliberate same-precision overlap detects Telegram being loaded early.
            "Telegram": (RuleIR(RuleKind.DOMAIN_SUFFIX, "shared.example"),
                         RuleIR(RuleKind.IP_CIDR, "149.154.160.0/20")),
        }
        compiled = [CompiledRuleset(
            RulesetSpec(name, policy, ()),
            (RuleIR(RuleKind.DOMAIN_SUFFIX, domain),) + extra_rules.get(name, ()), no_resolve,
            RulesetStats(name, policy),
        ) for name, policy, domain, no_resolve in definitions]
        files = {target.ruleset_relpath(cs.spec.name): target.render_ruleset(cs, client) for cs in compiled}
        files.update(target.render_bindings(compiled, client, hosting))
        inserted, ordinary, names = [], [], []
        bindings = files["quantumult-x/rulesets-quantumult-x.conf"]
        self.assertNotIn("quantumult-x/fallback-domain.list", files)
        for line in bindings.splitlines():
            if not line.startswith(hosting.base_url):
                continue
            fields = [f.strip() for f in line.split(",")]
            names.append(next(f.split("=", 1)[1] for f in fields if f.startswith("tag=")))
            policy = next(f.split("=", 1)[1] for f in fields if f.startswith("force-policy="))
            bucket = inserted if "inserted-resource=true" in fields else ordinary
            for rule in files[fields[0].removeprefix(hosting.base_url + "/")].splitlines():
                kind, value, _ = [f.strip() for f in rule.split(",")]
                bucket.append((kind, value, policy))

        self.assertEqual(names, [d[0] for d in definitions])
        self.assertEqual(ordinary, [])
        local = [tuple(f.strip() for f in line.split(","))
                 for line in bindings.split("[filter_local]\n", 1)[1].splitlines()]
        self.assertEqual(local, [("host-keyword", ".", "通用"), ("geoip", "cn", "direct"), ("final", "通用")])
        # QX evaluates host rules first; pure IP requests skip that phase.
        ordered = inserted + local
        host_rules = [r for r in ordered if r[0].startswith("host")]
        samples = {
            "router.lan": "direct", "ads.example.cn": "reject",
            "api.ai.example": "AI", "shared.example": "AI", "api.tg.example": "Telegram",
            "papers.example": "学术", "pay.example": "家宽", "proxy.example": "通用",
            "tv.apple.com": "流媒体", "www.apple.com": "direct",
            "www.example.cn": "direct", "unknown.example": "通用",
        }
        for optimized in (False, True):
            # Independent model of documented host / suffix / keyword precedence.
            candidates = sorted(host_rules, key=lambda r: (
                {"host": 0, "host-suffix": 1, "host-keyword": 2}[r[0]],
                -len(r[1]) if r[0] == "host-suffix" else 0,
            )) if optimized else host_rules
            for host, expected in samples.items():
                with self.subTest(optimized=optimized, host=host):
                    matched = next(policy for kind, value, policy in candidates if (
                        kind == "host" and host == value
                        or kind == "host-suffix" and (host == value or host.endswith("." + value))
                        or kind == "host-keyword" and value in host
                    ))
                    self.assertEqual(matched, expected)

        for host, expected in {"10.1.2.3": "direct", "149.154.167.51": "Telegram",
                               "1.0.1.1": "direct", "8.8.8.8": "通用"}.items():
            address = ipaddress.ip_address(host)
            # A fixed CN fixture isolates ordering from external GeoIP databases.
            matched = next(r[-1] for r in ordered if (
                r[0] == "ip-cidr" and address in ipaddress.ip_network(r[1])
                or r[0] == "geoip" and address in ipaddress.ip_network("1.0.1.0/24")
                or r[0] == "final"
            ))
            self.assertEqual(matched, expected)

    def test_project_bindings_share_business_order_without_duplicate_cn_fallback(self) -> None:
        manifest = load_manifest(Path(__file__).resolve().parents[1] / "inputs" / "manifest.yaml")
        expected = ["LAN", "AdBlock", "Academic", "AI", "Residential", "Streaming", "Apple", "Telegram", "Proxy", "China"]
        self.assertEqual([spec.name for spec in manifest.rulesets], expected)
        china = next(spec for spec in manifest.rulesets if spec.name == "China")
        self.assertIn("https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/geosite/cn.list", [s.uri for s in china.sources])
        self.assertIsNone(manifest.clients["mihomo"].geosite_cn)
        compiled = [CompiledRuleset(spec, (RuleIR(RuleKind.DOMAIN_SUFFIX, spec.name.lower() + ".example"),),
                                    False, RulesetStats(spec.name, spec.policy)) for spec in manifest.rulesets]
        for name, client in manifest.clients.items():
            target = resolve_target(name)
            files = target.render_bindings(compiled, client, manifest.hosting)
            if name == "mihomo":
                rules = yaml.safe_load(files["mihomo/rulesets-mihomo.yaml"])["rules"]
                actual = [r.split(",")[1] for r in rules if r.startswith("RULE-SET,")]
                self.assertEqual(rules[-2:], ["GEOIP,CN,DIRECT,no-resolve", "MATCH,通用"])
            else:
                config = files[f"{name}/rulesets-{name}.conf"]
                actual = [line.split(".list", 1)[0].rsplit("/", 1)[1]
                          for line in config.splitlines() if "/rules/" in line]
                guard = "AND,((PROTOCOL,TCP),(DEST-PORT,53)),REJECT"
                if name == "surge":
                    rules = config.splitlines()[1:]
                    self.assertEqual(rules.count(guard), 1)
                    self.assertIn("/rules/LAN.list,", rules[0])
                    self.assertEqual(rules[1], guard)
                    template = (Path(__file__).resolve().parents[1] / "surge" / "profile.example.conf").read_text()
                    template_rules = template.split("[Rule]\n", 1)[1].splitlines()
                    self.assertIn("/rules/LAN.list,", template_rules[0])
                    self.assertEqual(template_rules[1], guard)
                    self.assertEqual(template_rules.count(guard), 1)
                    self.assertIn("*.edu.cn = server:system", template)
                    self.assertIn("*.lan = server:system", template)
                    self.assertIn("*.home.arpa = server:system", template)
                else:
                    self.assertNotIn(guard, config)
            with self.subTest(target=name):
                self.assertEqual(actual, expected)


if __name__ == "__main__":
    unittest.main()
