"""Security, anti-poisoning, specificity-parity, and drift stability guards."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from fnmatch import fnmatchcase
import ipaddress
from pathlib import Path
import re

from .algebra import RuleIndex
from .models import DOMAIN_KINDS, ClientSpec, CompiledRuleset, DomainExpectation, RuleIR, RuleKind

PRIVATE_LEAK_RE = re.compile(
    r"""/(?:Users|home|private/var|var/folders|tmp)/|file://|-----BEGIN [^\n]*PRIVATE KEY"""
    r"""|(?:https?://|\b(?:ss|ssr|vmess|vless|trojan)://)[^\s/]+@"""
    r"""|\b(?:ss|ssr|vmess|vless|trojan|hysteria2)://"""
    r"""|(?:[?&]|^|[\s,{])["']?(?:token|password|passphrase|uuid|secret|p12|"""
    r"""api[-_]?key|external-controller-access|ca-passphrase|ca-p12)["']?\s*[:=]"""
    r"""|\[(?:server_remote|server_local|mitm)\]|sub\.store/download/""",
    re.IGNORECASE | re.MULTILINE,
)

FORBIDDEN_TLDS = frozenset({
    "com",
    "net",
    "org",
    "io",
    "co",
    "edu",
    "gov",
    "mil",
    "int",
    "arpa",
    "app",
    "dev",
    "ai",
    "cloud",
    "xyz",
    "top",
    "info",
    "me",
})


class GuardError(RuntimeError):
    """Raised when a privacy or safety invariant is violated."""


def check_privacy(relpath: str, content: str) -> None:
    """Block any artifact carrying local paths, credentials, or node URIs."""
    if not content.strip():
        raise GuardError(f"{relpath}: artifact is empty")
    if PRIVATE_LEAK_RE.search(relpath) or PRIVATE_LEAK_RE.search(content):
        raise GuardError(f"{relpath}: blocked potential private path or credential leak")
    if relpath.endswith(".list") and re.search(r"(?i)https?://|^\s*<", content, re.MULTILINE):
        raise GuardError(f"{relpath}: unexpected URL or HTML markup inside rule list")


def check_broad_poison(ruleset_name: str, rules: Sequence[RuleIR]) -> None:
    """Reject dangerously broad rules that could hijack global traffic on upstream poison."""
    for rule in rules:
        if rule.kind is RuleKind.DOMAIN_SUFFIX and rule.value in FORBIDDEN_TLDS:
            raise GuardError(
                f"[{ruleset_name}] Poison guard blocked broad TLD suffix: {rule.value!r}"
            )
        if rule.kind is RuleKind.DOMAIN_KEYWORD and len(rule.value) < 2:
            raise GuardError(
                f"[{ruleset_name}] Poison guard blocked 1-char keyword: {rule.value!r}"
            )
        if rule.kind is RuleKind.DOMAIN_WILDCARD and rule.value.strip("*.") == "":
            raise GuardError(
                f"[{ruleset_name}] Poison guard blocked catch-all wildcard: {rule.value!r}"
            )
        if rule.kind in (RuleKind.IP_CIDR, RuleKind.IP_CIDR6):
            net = ipaddress.ip_network(rule.value, strict=False)
            if net.prefixlen == 0:
                raise GuardError(
                    f"[{ruleset_name}] Poison guard blocked /0 catch-all route: {rule.value!r}"
                )


QX_HOST_TIER: dict[RuleKind, int] = {
    RuleKind.DOMAIN: 0,
    RuleKind.DOMAIN_SUFFIX: 1,
    RuleKind.DOMAIN_WILDCARD: 2,
    RuleKind.DOMAIN_KEYWORD: 3,
}


def _expectation_host_match(rule: RuleIR, host: str) -> bool | None:
    """Return None when client-dependent pattern semantics prevent a definite answer."""
    if rule.kind is RuleKind.DOMAIN:
        return host == rule.value
    if rule.kind is RuleKind.DOMAIN_SUFFIX:
        return host == rule.value or host.endswith("." + rule.value)
    if rule.kind is RuleKind.DOMAIN_KEYWORD:
        return rule.value in host
    if rule.kind is RuleKind.DOMAIN_WILDCARD:
        across_labels = fnmatchcase(host, rule.value)
        labels, patterns = host.split("."), rule.value.split(".")
        within_labels = len(labels) == len(patterns) and all(
            fnmatchcase(label, pattern) for label, pattern in zip(labels, patterns)
        )
        return across_labels if across_labels == within_labels else None
    # Python's regex engine cannot stand in for the different client engines.
    return None


def check_domain_expectations(
    compiled_sets: Sequence[CompiledRuleset],
    client: ClientSpec,
    expectations: Sequence[DomainExpectation],
) -> None:
    """Check explicit domain routes, without DNS, process data, or FINAL fallback.

    Quantumult X must satisfy both sequential and specificity-optimized ordering.
    Ambiguous wildcard/regex rules encountered before a definite match fail closed.
    """
    if not expectations:
        return
    domain_rules = [
        (cs, rule)
        for cs in compiled_sets
        for rule in cs.rules
        if rule.kind in DOMAIN_KINDS
    ]
    orders = [("sequential", domain_rules)]
    if client.name == "quantumult-x":
        orders.append(("optimized", sorted(domain_rules, key=lambda item: (
            QX_HOST_TIER.get(item[1].kind, -1),
            -len(item[1].value) if item[1].kind is RuleKind.DOMAIN_SUFFIX else 0,
        ))))
    for expectation in expectations:
        expected = client.resolve_policy(expectation.policy)
        for mode, ordered in orders:
            context = (
                f"[{client.name}/{mode}] expectation {expectation.host}: "
                f"expected {expectation.policy} ({expected})"
            )
            for cs, rule in ordered:
                matched = _expectation_host_match(rule, expectation.host)
                if matched is False:
                    continue
                actual = client.resolve_policy(cs.spec.policy)
                origin = f"{cs.spec.name}: {rule.format_classical(include_no_resolve=False)}"
                if matched is None:
                    raise GuardError(f"{context}; actual indeterminate at {origin} ({actual})")
                if actual != expected:
                    raise GuardError(f"{context}; actual {cs.spec.policy} ({actual}) from {origin}")
                break
            else:
                raise GuardError(
                    f"{context}; actual no explicit domain match (ruleset=<none>, rule=<none>); "
                    f"FINAL {client.final!r} is not accepted"
                )


def _host_patterns_overlap(left: str, right: str) -> bool:
    """Intersect literal/``*``/``?`` patterns accepted by the rule parser.

    Treat wildcards as spanning dots to retain conflicts in clients that match
    across labels. Each pair of pattern positions is visited at most once.
    """
    if "*" not in right and "?" not in right:
        return fnmatchcase(right, left)
    pending = [(0, 0)]
    seen: set[tuple[int, int]] = set()
    while pending:
        i, j = pending.pop()
        if (i, j) in seen:
            continue
        seen.add((i, j))
        if i == len(left) and j == len(right):
            return True
        if i < len(left) and left[i] == "*":
            pending.append((i + 1, j))
        if j < len(right) and right[j] == "*":
            pending.append((i, j + 1))
        if i < len(left) and j < len(right):
            if left[i] in "*?" or right[j] in "*?" or left[i] == right[j]:
                pending.append((i if left[i] == "*" else i + 1, j if right[j] == "*" else j + 1))
    return False


def _host_patterns(rule: RuleIR) -> tuple[str, ...]:
    if rule.kind is RuleKind.DOMAIN_SUFFIX:
        return rule.value, f"?*.{rule.value}"
    if rule.kind is RuleKind.DOMAIN_KEYWORD:
        return (f"*{rule.value}*",)
    return (rule.value,)


def _qx_effective_policy(cs: CompiledRuleset, client: ClientSpec | None) -> str:
    return client.resolve_policy(cs.spec.policy) if client is not None else cs.spec.policy


def audit_qx_specificity_parity(
    compiled_sets: list[CompiledRuleset],
    client: ClientSpec | None = None,
) -> list[str]:
    """Verify Quantumult X specificity matching agrees with sequential manifest order.

    Under ``filter_match_optimization = true``, QX matches ``host`` > ``host-suffix``
    (longest first) > ``host-wildcard`` > ``host-keyword`` regardless of list order. If a
    lower-priority set still contains a rule subsumed by a higher-priority set with a
    different policy, or if a higher-priority set relies on ``DOMAIN-WILDCARD`` /
    ``DOMAIN-KEYWORD`` while a lower-priority set with a different policy holds a
    higher-specificity host rule, QX would route intersecting domains differently from
    Mihomo/Surge/Loon.
    """
    warnings: list[str] = []
    prior_sets: list[tuple[CompiledRuleset, RuleIndex]] = []
    lower_tier_kinds = frozenset({RuleKind.DOMAIN_WILDCARD, RuleKind.DOMAIN_KEYWORD})

    for current in compiled_sets:
        host_rules = [r for r in current.rules if r.kind in QX_HOST_TIER]
        current_policy = _qx_effective_policy(current, client)
        for earlier, index in prior_sets:
            if _qx_effective_policy(earlier, client) == current_policy:
                continue
            for rule in current.rules:
                if index.subsumes(rule):
                    warnings.append(
                        f"QX specificity conflict: {current.spec.name} ({current.spec.policy}) "
                        f"retains {rule.format_classical(include_no_resolve=False)} which is "
                        f"subsumed by earlier {earlier.spec.name} ({earlier.spec.policy})"
                    )
                    break
            else:
                overlap = next(
                    (
                        (r, later)
                        for r in earlier.rules
                        if r.kind in lower_tier_kinds
                        for later in host_rules
                        if QX_HOST_TIER[r.kind] > QX_HOST_TIER[later.kind]
                        and any(
                            _host_patterns_overlap(left, right)
                            for left in _host_patterns(r)
                            for right in _host_patterns(later)
                        )
                    ),
                    None,
                )
                if overlap is not None:
                    weaker_rule, stronger_rule = overlap
                    warnings.append(
                        f"QX specificity conflict: earlier {earlier.spec.name} "
                        f"({earlier.spec.policy}) uses {weaker_rule.format_classical(include_no_resolve=False)} "
                        f"which overlaps higher-specificity {stronger_rule.format_classical(include_no_resolve=False)} in later "
                        f"{current.spec.name} ({current.spec.policy})"
                    )
        prior_sets.append((current, RuleIndex(current.rules)))

    return warnings


@dataclass(slots=True)
class FileDrift:
    relpath: str
    old_lines: int
    new_lines: int
    added: int
    removed: int
    flags: list[str] = field(default_factory=list)


@dataclass(slots=True)
class DriftReport:
    clean: bool
    files: list[FileDrift] = field(default_factory=list)
    degraded_sources: list[str] = field(default_factory=list)

    def to_markdown(self) -> str:
        status = "✅ Clean (auto-publish eligible)" if self.clean else "⚠️ Review Required"
        lines = [
            f"### Rulebuild Stability Report — {status}",
            "",
        ]
        if self.degraded_sources:
            lines.append("**Degraded Upstream Sources:**")
            for src in self.degraded_sources:
                lines.append(f"- `{src}`")
            lines.append("")

        changed = [f for f in self.files if f.added or f.removed or f.flags]
        if not changed:
            lines.append("No ruleset line changes relative to baseline.")
            return "\n".join(lines) + "\n"

        lines.extend([
            "| Artifact | Old | New | +Added | -Removed | Flags |",
            "|---|---:|---:|---:|---:|---|",
        ])
        for item in changed:
            flag_text = ", ".join(item.flags) if item.flags else "ok"
            lines.append(
                f"| `{item.relpath}` | {item.old_lines} | {item.new_lines} | "
                f"+{item.added} | -{item.removed} | {flag_text} |"
            )
        return "\n".join(lines) + "\n"


def evaluate_drift(
    new_files: dict[str, str],
    baseline_dir: Path | None,
    *,
    degraded_sources: list[str] | None = None,
) -> DriftReport:
    """Compare newly rendered `.list` artifacts against a previous baseline directory."""
    degraded = list(degraded_sources or [])
    if baseline_dir is None or not baseline_dir.is_dir():
        return DriftReport(clean=not degraded, degraded_sources=degraded)

    file_reports: list[FileDrift] = []
    any_flagged = bool(degraded)

    old_paths = {
        path.relative_to(baseline_dir).as_posix()
        for path in baseline_dir.rglob("*.list")
        if path.is_file()
    }
    new_paths = {relpath for relpath in new_files if relpath.endswith(".list")}
    for relpath in sorted(old_paths | new_paths):
        old_path = baseline_dir / relpath
        new_set = set(new_files.get(relpath, "").splitlines())
        if not old_path.is_file():
            file_reports.append(
                FileDrift(
                    relpath=relpath,
                    old_lines=0,
                    new_lines=len(new_set),
                    added=len(new_set),
                    removed=0,
                )
            )
            continue

        old_set = set(old_path.read_text(encoding="utf-8").splitlines())
        added = len(new_set - old_set)
        removed = len(old_set - new_set)
        flags: list[str] = [] if relpath in new_files else ["deleted"]

        if old_set:
            if 10 * len(new_set) < 7 * len(old_set):
                flags.append("shrink>30%")
            if len(old_set) >= 20 and 10 * len(new_set) > 14 * len(old_set):
                flags.append("growth>40%")
            if len(old_set) >= 20 and 4 * removed > len(old_set):
                flags.append("churn>25%")

        if flags:
            any_flagged = True
        file_reports.append(
            FileDrift(
                relpath=relpath,
                old_lines=len(old_set),
                new_lines=len(new_set),
                added=added,
                removed=removed,
                flags=flags,
            )
        )

    return DriftReport(clean=not any_flagged, files=file_reports, degraded_sources=degraded)
