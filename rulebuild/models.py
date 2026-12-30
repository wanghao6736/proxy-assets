"""Core immutable models for the rulebuild pipeline.

All models are target-agnostic and free of business-ruleset assumptions.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Literal


class RuleKind(StrEnum):
    """Canonical rule predicate types across supported proxy cores."""

    DOMAIN = "DOMAIN"
    DOMAIN_SUFFIX = "DOMAIN-SUFFIX"
    DOMAIN_KEYWORD = "DOMAIN-KEYWORD"
    DOMAIN_WILDCARD = "DOMAIN-WILDCARD"
    DOMAIN_REGEX = "DOMAIN-REGEX"
    IP_CIDR = "IP-CIDR"
    IP_CIDR6 = "IP-CIDR6"
    IP_ASN = "IP-ASN"
    GEOIP = "GEOIP"
    PROCESS_NAME = "PROCESS-NAME"
    USER_AGENT = "USER-AGENT"


DOMAIN_KINDS: frozenset[RuleKind] = frozenset({
    RuleKind.DOMAIN,
    RuleKind.DOMAIN_SUFFIX,
    RuleKind.DOMAIN_KEYWORD,
    RuleKind.DOMAIN_WILDCARD,
    RuleKind.DOMAIN_REGEX,
})

PURE_DOMAIN_SET_KINDS: frozenset[RuleKind] = frozenset({
    RuleKind.DOMAIN,
    RuleKind.DOMAIN_SUFFIX,
})

CIDR_KINDS: frozenset[RuleKind] = frozenset({
    RuleKind.IP_CIDR,
    RuleKind.IP_CIDR6,
})

IP_MATCH_KINDS: frozenset[RuleKind] = frozenset({
    RuleKind.IP_CIDR,
    RuleKind.IP_CIDR6,
    RuleKind.IP_ASN,
    RuleKind.GEOIP,
})

PatchOp = Literal["add", "remove", "remove_subsumed"]


@dataclass(frozen=True, slots=True)
class RuleIR:
    """Canonical intermediate representation of a single routing predicate."""

    kind: RuleKind
    value: str
    no_resolve: bool = False

    def key(self) -> tuple[RuleKind, str]:
        """Identity key ignoring inline options."""
        return (self.kind, self.value)

    def format_classical(self, *, include_no_resolve: bool = True) -> str:
        """Render as standard classical syntax: TYPE,VALUE[,no-resolve]."""
        if include_no_resolve and self.no_resolve and self.kind in IP_MATCH_KINDS:
            return f"{self.kind.value},{self.value},no-resolve"
        return f"{self.kind.value},{self.value}"


@dataclass(frozen=True, slots=True)
class PatchEntry:
    """A single declarative modification (+add, -remove, !remove_subsumed)."""

    op: PatchOp
    rule: RuleIR


@dataclass(frozen=True, slots=True)
class SourceSpec:
    """A remote URL or local source specification."""

    uri: str
    format: str = "auto"
    include: tuple[str, ...] = ()
    exclude: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class RulesetSpec:
    """Declarative specification for one logical ruleset."""

    name: str
    policy: str
    sources: tuple[SourceSpec, ...]
    exclude_sources: tuple[SourceSpec, ...] = ()
    allow_kinds: frozenset[RuleKind] | None = None
    no_resolve: bool | None = None
    fold_internal: bool = True
    prune_shadowed: bool = True


@dataclass(frozen=True, slots=True)
class HostingSpec:
    """Remote publication URL configuration."""

    base_url: str
    interval: int = 86400


@dataclass(frozen=True, slots=True)
class ClientSpec:
    """Policy group mapping and fallback configuration for one client core."""

    name: str
    final: str
    geoip_cn: str | None
    geosite_cn: str | None
    policies: dict[str, str]

    def resolve_policy(self, logical_policy: str) -> str:
        if logical_policy not in self.policies:
            raise KeyError(
                f"Client '{self.name}' has no mapping for logical policy '{logical_policy}'"
            )
        return self.policies[logical_policy]


@dataclass(frozen=True, slots=True)
class DomainExpectation:
    """An explicit domain route required to resolve to a logical policy."""

    host: str
    policy: str


@dataclass(frozen=True, slots=True)
class Manifest:
    """Complete parsed inputs/manifest.yaml model."""

    version: int
    hosting: HostingSpec
    clients: dict[str, ClientSpec]
    rulesets: tuple[RulesetSpec, ...]
    expectations: tuple[DomainExpectation, ...] = ()


@dataclass(slots=True)
class RulesetStats:
    """Diagnostic counters for one compiled ruleset on one target."""

    name: str
    policy_key: str
    upstream_raw: int = 0
    excluded_by_source: int = 0
    folded_internal: int = 0
    patched_added: int = 0
    patched_removed: int = 0
    pruned_shadowed: int = 0
    omitted_unsupported: int = 0
    final_count: int = 0
    no_resolve: bool = False


@dataclass(slots=True)
class CompiledRuleset:
    """Target-ready ruleset paired with its resolved metadata."""

    spec: RulesetSpec
    rules: tuple[RuleIR, ...]
    no_resolve: bool
    stats: RulesetStats


@dataclass(slots=True)
class TargetArtifacts:
    """Rendered text files for one target client."""

    target: str
    files: dict[str, str] = field(default_factory=dict)
    stats: list[RulesetStats] = field(default_factory=list)


@dataclass(slots=True)
class BuildResult:
    """Full multi-target compilation output and diagnostics."""

    artifacts: dict[str, TargetArtifacts]
    degraded_sources: list[str] = field(default_factory=list)
    skipped_upstream_lines: dict[str, int] = field(default_factory=dict)
    specificity_warnings: list[str] = field(default_factory=list)
