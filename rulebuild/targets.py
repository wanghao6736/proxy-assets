"""Extensible target renderer registry for Mihomo, Surge, Quantumult X, and Loon.

Every target is a pure, stateless renderer governed by a declarative capability matrix.
Adding a new proxy core requires only implementing ``TargetRenderer`` and registering it.
"""

from __future__ import annotations

import json
from typing import Protocol
from urllib.parse import quote

from .models import (
    CIDR_KINDS,
    ClientSpec,
    CompiledRuleset,
    HostingSpec,
    IP_MATCH_KINDS,
    PURE_DOMAIN_SET_KINDS,
    RuleIR,
    RuleKind,
)


class TargetRenderer(Protocol):
    """Pure rendering contract for one proxy client core."""

    name: str
    supported_kinds: frozenset[RuleKind]

    def ruleset_relpath(self, set_name: str) -> str:
        ...

    def render_ruleset(self, compiled: CompiledRuleset, client: ClientSpec) -> str:
        ...

    def render_bindings(
        self,
        compiled_sets: list[CompiledRuleset],
        client: ClientSpec,
        hosting: HostingSpec,
    ) -> dict[str, str]:
        ...


def _remote_url(hosting: HostingSpec, relpath: str) -> str:
    encoded = "/".join(quote(part, safe="") for part in relpath.split("/"))
    return f"{hosting.base_url}/{encoded}"


def _infer_mihomo_behavior(rules: tuple[RuleIR, ...]) -> str:
    if not rules:
        return "classical"
    kinds = {r.kind for r in rules}
    if kinds <= PURE_DOMAIN_SET_KINDS:
        return "domain"
    if kinds <= CIDR_KINDS:
        return "ipcidr"
    return "classical"


class MihomoTarget:
    """Mihomo / Clash Meta renderer with automatic domain/ipcidr behavior selection."""

    name = "mihomo"
    supported_kinds = frozenset({
        RuleKind.DOMAIN,
        RuleKind.DOMAIN_SUFFIX,
        RuleKind.DOMAIN_KEYWORD,
        RuleKind.DOMAIN_WILDCARD,
        RuleKind.DOMAIN_REGEX,
        RuleKind.IP_CIDR,
        RuleKind.IP_CIDR6,
        RuleKind.IP_ASN,
        RuleKind.GEOIP,
        RuleKind.PROCESS_NAME,
    })

    def ruleset_relpath(self, set_name: str) -> str:
        return f"mihomo/rules/{set_name}.list"

    def render_ruleset(self, compiled: CompiledRuleset, client: ClientSpec) -> str:
        del client
        behavior = _infer_mihomo_behavior(compiled.rules)
        lines: list[str] = []
        for rule in compiled.rules:
            if behavior == "domain":
                lines.append(f"+.{rule.value}" if rule.kind is RuleKind.DOMAIN_SUFFIX else rule.value)
            elif behavior == "ipcidr":
                lines.append(rule.value)
            else:
                guarded = rule.no_resolve or (rule.kind in IP_MATCH_KINDS and compiled.no_resolve)
                item = RuleIR(rule.kind, rule.value, no_resolve=guarded)
                lines.append(item.format_classical(include_no_resolve=True))
        return "".join(f"{line}\n" for line in lines)

    def render_bindings(
        self,
        compiled_sets: list[CompiledRuleset],
        client: ClientSpec,
        hosting: HostingSpec,
    ) -> dict[str, str]:
        yaml_lines = ["rule-providers:"]
        rule_entries: list[str] = []
        js_providers: dict[str, dict[str, object]] = {}
        format_files: dict[str, str] = {}

        for cs in compiled_sets:
            if not cs.rules:
                continue
            name = cs.spec.name
            behavior = _infer_mihomo_behavior(cs.rules)
            # A format change must not reuse a cached body of another behavior.
            relpath = f"mihomo/rules/{behavior}/{name}.list"
            url = _remote_url(hosting, relpath)
            format_files[relpath] = self.render_ruleset(cs, client)
            policy = client.resolve_policy(cs.spec.policy)

            yaml_lines.extend([
                f"  {name}:",
                "    type: http",
                f"    behavior: {behavior}",
                "    format: text",
                f"    path: ./ruleset/{behavior}/{name}.list",
                f"    url: {url}",
                f"    interval: {hosting.interval}",
            ])
            js_providers[name] = {
                "type": "http",
                "behavior": behavior,
                "format": "text",
                "url": url,
                "path": f"{behavior}/{name}.list",
                "interval": hosting.interval,
            }
            suffix = ",no-resolve" if cs.no_resolve else ""
            rule_entries.append(f"RULE-SET,{name},{policy}{suffix}")

        if client.geosite_cn:
            rule_entries.append(f"GEOSITE,CN,{client.geosite_cn}")
        if client.geoip_cn:
            rule_entries.append(f"GEOIP,CN,{client.geoip_cn},no-resolve")
        rule_entries.append(f"MATCH,{client.final}")

        yaml_lines.append("")
        yaml_lines.append("rules:")
        for entry in rule_entries:
            yaml_lines.append(f"  - {entry}")

        js_lines = ["  config[\"rule-providers\"] = {"]
        for name, pdata in js_providers.items():
            fields = (
                f'type: "{pdata["type"]}", behavior: "{pdata["behavior"]}", '
                f'format: "{pdata["format"]}", url: "{pdata["url"]}", '
                f'path: "{pdata["path"]}", interval: {pdata["interval"]}'
            )
            js_lines.append(f'    {json.dumps(name, ensure_ascii=False)}: {{ {fields} }},')
        js_lines.append("  };")
        js_lines.append("  config[\"rules\"] = [")
        for idx, entry in enumerate(rule_entries):
            comma = "," if idx + 1 < len(rule_entries) else ""
            js_lines.append(f"    {json.dumps(entry, ensure_ascii=False)}{comma}")
        js_lines.append("  ];")

        return {
            **format_files,
            "mihomo/rulesets-mihomo.yaml": "\n".join(yaml_lines) + "\n",
            "mihomo/rulesets-mihomo.js": "\n".join(js_lines) + "\n",
        }


class SurgeTarget:
    """Surge RULE-SET and [Rule] section renderer."""

    name = "surge"
    supported_kinds = frozenset({
        RuleKind.DOMAIN,
        RuleKind.DOMAIN_SUFFIX,
        RuleKind.DOMAIN_KEYWORD,
        RuleKind.DOMAIN_WILDCARD,
        RuleKind.IP_CIDR,
        RuleKind.IP_CIDR6,
        RuleKind.IP_ASN,
        RuleKind.GEOIP,
        RuleKind.PROCESS_NAME,
        RuleKind.USER_AGENT,
    })

    def ruleset_relpath(self, set_name: str) -> str:
        return f"surge/rules/{set_name}.list"

    def render_ruleset(self, compiled: CompiledRuleset, client: ClientSpec) -> str:
        del client
        lines: list[str] = []
        for rule in compiled.rules:
            guarded = rule.no_resolve or (rule.kind in IP_MATCH_KINDS and compiled.no_resolve)
            item = RuleIR(rule.kind, rule.value, no_resolve=guarded)
            lines.append(item.format_classical(include_no_resolve=True))
        return "".join(f"{line}\n" for line in lines)

    def render_bindings(
        self,
        compiled_sets: list[CompiledRuleset],
        client: ClientSpec,
        hosting: HostingSpec,
    ) -> dict[str, str]:
        lines = ["[Rule]"]
        for cs in compiled_sets:
            if not cs.rules:
                continue
            url = _remote_url(hosting, self.ruleset_relpath(cs.spec.name))
            policy = client.resolve_policy(cs.spec.policy)
            suffix = ",no-resolve" if cs.no_resolve else ""
            lines.append(f"RULE-SET,{url},{policy}{suffix},update-interval={hosting.interval}")

        if client.geoip_cn:
            lines.append(f"GEOIP,CN,{client.geoip_cn},no-resolve")
        lines.append(f"FINAL,{client.final},dns-failed")
        return {"surge/rulesets-surge.conf": "\n".join(lines) + "\n"}


QX_KIND_MAP: dict[RuleKind, str] = {
    RuleKind.DOMAIN: "host",
    RuleKind.DOMAIN_SUFFIX: "host-suffix",
    RuleKind.DOMAIN_KEYWORD: "host-keyword",
    RuleKind.DOMAIN_WILDCARD: "host-wildcard",
    RuleKind.IP_CIDR: "ip-cidr",
    RuleKind.IP_CIDR6: "ip6-cidr",
    RuleKind.IP_ASN: "ip-asn",
    RuleKind.GEOIP: "geoip",
    RuleKind.USER_AGENT: "user-agent",
}


class QuantumultXTarget:
    """Quantumult X native 3-column filter renderer (opt-parser=false)."""

    name = "quantumult-x"
    supported_kinds = frozenset(QX_KIND_MAP.keys())

    def ruleset_relpath(self, set_name: str) -> str:
        return f"quantumult-x/rules/{set_name}.list"

    def render_ruleset(self, compiled: CompiledRuleset, client: ClientSpec) -> str:
        # Never embed personal Chinese group names in public .list bodies;
        # column 3 holds only portable built-in actions (direct/reject/proxy).
        resolved = client.resolve_policy(compiled.spec.policy).lower()
        logical = compiled.spec.policy.lower()
        if resolved in {"direct", "reject"}:
            fallback = resolved
        elif logical in {"direct", "reject"}:
            fallback = logical
        else:
            fallback = "proxy"
        lines = [
            f"{QX_KIND_MAP[rule.kind]}, {rule.value}, {fallback}"
            for rule in compiled.rules
        ]
        return "".join(f"{line}\n" for line in lines)

    def render_bindings(
        self,
        compiled_sets: list[CompiledRuleset],
        client: ClientSpec,
        hosting: HostingSpec,
    ) -> dict[str, str]:
        lines = ["[filter_remote]"]
        for cs in compiled_sets:
            if not cs.rules:
                continue
            url = _remote_url(hosting, self.ruleset_relpath(cs.spec.name))
            policy = client.resolve_policy(cs.spec.policy)
            # Remote sets containing IP rules must load before [filter_local] geoip, cn
            inserted = ", inserted-resource=true" if cs.no_resolve else ""
            lines.append(
                f"{url}, tag={cs.spec.name}, force-policy={policy}{inserted}, "
                f"update-interval={hosting.interval}, opt-parser=false, enabled=true"
            )

        fallback_path = "quantumult-x/fallback-domain.list"
        lines.extend([
            # Keep the catch-all after ordinary remote rules and local overrides,
            # including when Quantumult X's match optimization is disabled.
            f"{_remote_url(hosting, fallback_path)}, tag=DomainFallback, "
            f"force-policy={client.final}, update-interval={hosting.interval}, "
            "opt-parser=false, enabled=true",
            "",
            "[filter_local]",
        ])
        if client.geoip_cn:
            lines.append(f"geoip, cn, {client.geoip_cn}")
        lines.append(f"final, {client.final}")
        return {
            "quantumult-x/rulesets-quantumult-x.conf": "\n".join(lines) + "\n",
            fallback_path: "host-keyword, ., proxy\n",
        }


class LoonTarget:
    """Loon [Remote Rule] and no-policy rule-list renderer."""

    name = "loon"
    supported_kinds = frozenset({
        RuleKind.DOMAIN,
        RuleKind.DOMAIN_SUFFIX,
        RuleKind.DOMAIN_KEYWORD,
        RuleKind.DOMAIN_WILDCARD,
        RuleKind.DOMAIN_REGEX,
        RuleKind.IP_CIDR,
        RuleKind.IP_CIDR6,
        RuleKind.IP_ASN,
        RuleKind.GEOIP,
        RuleKind.USER_AGENT,
    })

    def ruleset_relpath(self, set_name: str) -> str:
        return f"loon/rules/{set_name}.list"

    def render_ruleset(self, compiled: CompiledRuleset, client: ClientSpec) -> str:
        del client
        lines: list[str] = []
        for rule in compiled.rules:
            guarded = rule.no_resolve or (rule.kind in IP_MATCH_KINDS and compiled.no_resolve)
            item = RuleIR(rule.kind, rule.value, no_resolve=guarded)
            lines.append(item.format_classical(include_no_resolve=True))
        return "".join(f"{line}\n" for line in lines)

    def render_bindings(
        self,
        compiled_sets: list[CompiledRuleset],
        client: ClientSpec,
        hosting: HostingSpec,
    ) -> dict[str, str]:
        lines = ["[Remote Rule]"]
        for cs in compiled_sets:
            if not cs.rules:
                continue
            url = _remote_url(hosting, self.ruleset_relpath(cs.spec.name))
            policy = client.resolve_policy(cs.spec.policy)
            lines.append(f"{url}, policy={policy}, tag={cs.spec.name}, enabled=true")

        lines.extend(["", "[Rule]"])
        if client.geoip_cn:
            lines.append(f"GEOIP,CN,{client.geoip_cn},no-resolve")
        lines.append(f"FINAL,{client.final}")
        return {"loon/rulesets-loon.conf": "\n".join(lines) + "\n"}


TARGETS: dict[str, TargetRenderer] = {
    t.name: t
    for t in (
        MihomoTarget(),
        SurgeTarget(),
        QuantumultXTarget(),
        LoonTarget(),
    )
}


def resolve_target(name: str) -> TargetRenderer:
    target = TARGETS.get(name)
    if target is None:
        available = ", ".join(sorted(TARGETS))
        raise ValueError(f"Unknown target {name!r}; available: {available}")
    return target
