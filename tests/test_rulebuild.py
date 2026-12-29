"""Unit and integration tests for ``rulebuild``."""

from __future__ import annotations

import argparse
from pathlib import Path
import tempfile
import unittest

from rulebuild.algebra import RuleIndex, apply_patches, fold_internal_rules
from rulebuild.cli import _cmd_check
from rulebuild.compiler import compile_all
from rulebuild.guards import (
    GuardError,
    audit_qx_specificity_parity,
    check_broad_poison,
    check_privacy,
    evaluate_drift,
)
from rulebuild.models import (
    CompiledRuleset,
    PatchEntry,
    RuleIR,
    RuleKind,
    RulesetSpec,
    RulesetStats,
    SourceSpec,
)
from rulebuild.parsers import RuleParseError, parse_patch_file, parse_rule_line, parse_source_rules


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

            _, result = compile_all(root, prefetched=prefetched)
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

            # 5. Surge includes dns-failed on FINAL; QX includes inserted-resource on LAN
            surge_conf = result.artifacts["surge"].files["surge/rulesets-surge.conf"]
            self.assertIn("FINAL,FinalGroup,dns-failed", surge_conf)
            qx_conf = result.artifacts["quantumult-x"].files["quantumult-x/rulesets-quantumult-x.conf"]
            self.assertIn("tag=LAN, force-policy=direct, inserted-resource=true", qx_conf)
            self.assertIn("host-keyword, ., 通用\ngeoip, cn, direct\nfinal, 通用", qx_conf)
            self.assertIn("224.0.0.0/24", result.artifacts["quantumult-x"].files["quantumult-x/rules/LAN.list"])
            self.assertNotIn("224.0.0.0/3", result.artifacts["quantumult-x"].files["quantumult-x/rules/LAN.list"])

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


if __name__ == "__main__":
    unittest.main()
