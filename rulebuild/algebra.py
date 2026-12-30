"""Generic set algebra and subsumption engine over canonical ``RuleIR``.

Provides O(1) domain/suffix lookups and O(log N) coalesced CIDR interval containment
to eliminate redundant rules within a set and shadowed rules across ordered sets.
"""

from __future__ import annotations

from bisect import bisect_right
from collections.abc import Iterable, Sequence
from fnmatch import fnmatchcase
import ipaddress

from .models import PatchEntry, RuleIR, RuleKind


def _cidr_bounds(kind: RuleKind, value: str) -> tuple[int, int, int]:
    net = ipaddress.ip_network(value, strict=False)
    return net.version, int(net.network_address), int(net.broadcast_address)


def _coalesce_intervals(intervals: list[tuple[int, int]]) -> list[tuple[int, int]]:
    if not intervals:
        return []
    merged: list[tuple[int, int]] = []
    for lo, hi in sorted(intervals):
        if merged and merged[-1][1] + 1 >= lo:
            if hi > merged[-1][1]:
                merged[-1] = (merged[-1][0], hi)
        else:
            merged.append((lo, hi))
    return merged


class RuleIndex:
    """Fast containment index answering whether an existing ruleset covers a ``RuleIR``."""

    def __init__(self, rules: Iterable[RuleIR] = ()) -> None:
        self.exact_domains: set[str] = set()
        self.suffixes: set[str] = set()
        self.keywords: tuple[str, ...] = ()
        self.wildcards_by_arity: dict[int, list[tuple[str, ...]]] = {}
        self.other_keys: set[tuple[RuleKind, str]] = set()

        kw_set: set[str] = set()
        raw_v4: list[tuple[int, int]] = []
        raw_v6: list[tuple[int, int]] = []

        for rule in rules:
            if rule.kind is RuleKind.DOMAIN:
                self.exact_domains.add(rule.value)
            elif rule.kind is RuleKind.DOMAIN_SUFFIX:
                self.suffixes.add(rule.value)
            elif rule.kind is RuleKind.DOMAIN_KEYWORD:
                kw_set.add(rule.value)
            elif rule.kind is RuleKind.DOMAIN_WILDCARD:
                self.other_keys.add(rule.key())
                pat_labels = tuple(rule.value.split("."))
                buckets = self.wildcards_by_arity.setdefault(len(pat_labels), [])
                if pat_labels not in buckets:
                    buckets.append(pat_labels)
            elif rule.kind is RuleKind.IP_CIDR:
                _, lo, hi = _cidr_bounds(rule.kind, rule.value)
                raw_v4.append((lo, hi))
            elif rule.kind is RuleKind.IP_CIDR6:
                _, lo, hi = _cidr_bounds(rule.kind, rule.value)
                raw_v6.append((lo, hi))
            else:
                self.other_keys.add(rule.key())

        self.keywords = tuple(sorted(kw_set, key=len))
        self._v4 = _coalesce_intervals(raw_v4)
        self._v4_starts = [lo for lo, _ in self._v4]
        self._v6 = _coalesce_intervals(raw_v6)
        self._v6_starts = [lo for lo, _ in self._v6]

    def _domain_covered_by_suffix(self, domain: str, *, strict_parent_only: bool = False) -> bool:
        if not self.suffixes:
            return False
        labels = domain.split(".")
        start = 1 if strict_parent_only else 0
        for idx in range(start, len(labels)):
            if ".".join(labels[idx:]) in self.suffixes:
                return True
        return False

    def _covered_by_keyword(self, text: str, *, strict_shorter_only: bool = False) -> bool:
        for kw in self.keywords:
            if strict_shorter_only and kw == text:
                continue
            if kw in text:
                return True
        return False

    def _domain_covered_by_wildcard(self, domain: str) -> bool:
        if not self.wildcards_by_arity:
            return False
        labels = domain.split(".")
        patterns = self.wildcards_by_arity.get(len(labels))
        if not patterns:
            return False
        return any(
            all(fnmatchcase(lbl, pat) for lbl, pat in zip(labels, pat_labels))
            for pat_labels in patterns
        )

    def _wildcard_covered(self, pattern: str) -> bool:
        labels = pattern.split(".")
        for pat_labels in self.wildcards_by_arity.get(len(labels), ()):
            if all(pat == "*" or pat == cand for cand, pat in zip(labels, pat_labels)):
                return True

        wildcard_seen = False
        trailing_start = len(labels)
        for idx in range(len(labels) - 1, -1, -1):
            if "*" in labels[idx] or "?" in labels[idx]:
                wildcard_seen = True
                break
            trailing_start = idx

        if not wildcard_seen:
            if pattern in self.exact_domains or self._domain_covered_by_suffix(pattern):
                return True
        elif trailing_start < len(labels):
            trailing_suffix = ".".join(labels[trailing_start:])
            if self._domain_covered_by_suffix(trailing_suffix):
                return True

        if self.keywords:
            fragments = [frag for frag in pattern.replace("?", "*").split("*") if frag]
            if any(self._covered_by_keyword(frag) for frag in fragments):
                return True
        return False

    def _cidr_covered(self, version: int, lo: int, hi: int) -> bool:
        intervals = self._v6 if version == 6 else self._v4
        starts = self._v6_starts if version == 6 else self._v4_starts
        if not intervals:
            return False
        pos = bisect_right(starts, lo) - 1
        if pos < 0:
            return False
        return intervals[pos][1] >= hi

    def subsumes(self, candidate: RuleIR) -> bool:
        """True if every connection matched by ``candidate`` is already matched by ``self``."""
        kind = candidate.kind
        val = candidate.value

        if kind is RuleKind.DOMAIN:
            return (
                val in self.exact_domains
                or self._domain_covered_by_suffix(val)
                or self._covered_by_keyword(val)
                or self._domain_covered_by_wildcard(val)
            )

        if kind is RuleKind.DOMAIN_SUFFIX:
            return self._domain_covered_by_suffix(val) or self._covered_by_keyword(val)

        if kind is RuleKind.DOMAIN_KEYWORD:
            return self._covered_by_keyword(val)

        if kind is RuleKind.DOMAIN_WILDCARD:
            return candidate.key() in self.other_keys or self._wildcard_covered(val)

        if kind in (RuleKind.IP_CIDR, RuleKind.IP_CIDR6):
            version, lo, hi = _cidr_bounds(kind, val)
            return self._cidr_covered(version, lo, hi)

        return candidate.key() in self.other_keys


def dedup_preserve_order(rules: Iterable[RuleIR]) -> list[RuleIR]:
    """Deduplicate by ``(kind, value)`` keeping the first occurrence."""
    seen: dict[tuple[RuleKind, str], RuleIR] = {}
    for rule in rules:
        key = rule.key()
        if key not in seen:
            seen[key] = rule
        elif rule.no_resolve and not seen[key].no_resolve:
            seen[key] = rule
    return list(seen.values())


def fold_internal_rules(
    rules: Sequence[RuleIR],
    *,
    pinned_keys: frozenset[tuple[RuleKind, str]] = frozenset(),
) -> tuple[list[RuleIR], int]:
    """Eliminate strictly redundant rules inside one ruleset while keeping ``pinned_keys``.

    Order-independent and O(N):
    - ``DOMAIN-KEYWORD`` covered by a shorter keyword is dropped.
    - ``DOMAIN-SUFFIX`` covered by a shorter parent suffix is dropped (never by a
      ``DOMAIN-KEYWORD``, which has lower global specificity in Quantumult X).
    - ``DOMAIN`` / ``DOMAIN-WILDCARD`` covered by any surviving ``DOMAIN-SUFFIX`` is dropped.
    - ``IP-CIDR`` / ``IP-CIDR6`` strictly inside a broader network in the set is dropped.
    """
    unique = dedup_preserve_order(rules)
    if not unique:
        return [], 0

    all_keywords = sorted(
        {r.value for r in unique if r.kind is RuleKind.DOMAIN_KEYWORD},
        key=len,
    )
    minimal_keywords: list[str] = []
    for kw in all_keywords:
        if not any(prev in kw for prev in minimal_keywords):
            minimal_keywords.append(kw)
    kept_kw_set = set(minimal_keywords)

    raw_suffixes = {r.value for r in unique if r.kind is RuleKind.DOMAIN_SUFFIX}
    kept_suffixes: set[str] = set()
    for suf in raw_suffixes:
        labels = suf.split(".")
        if any(".".join(labels[i:]) in raw_suffixes for i in range(1, len(labels))):
            continue
        kept_suffixes.add(suf)

    # For CIDRs, coalesce only larger networks or sort by span descending to drop subnets
    cidr_spans: dict[int, list[tuple[int, int, str]]] = {4: [], 6: []}
    for r in unique:
        if r.kind in (RuleKind.IP_CIDR, RuleKind.IP_CIDR6):
            ver, lo, hi = _cidr_bounds(r.kind, r.value)
            cidr_spans[ver].append((lo, hi, r.value))

    kept_cidrs: set[tuple[int, str]] = set()
    for ver in (4, 6):
        # Sort wider networks first: smaller lo first, larger hi first
        ordered_nets = sorted(cidr_spans[ver], key=lambda item: (item[0], -item[1]))
        active: list[tuple[int, int]] = []
        for lo, hi, text in ordered_nets:
            if active and active[-1][1] >= hi:
                continue
            kept_cidrs.add((ver, text))
            if active and active[-1][1] + 1 >= lo:
                active[-1] = (active[-1][0], max(active[-1][1], hi))
            else:
                active.append((lo, hi))

    domain_helper = RuleIndex(
        [RuleIR(RuleKind.DOMAIN_SUFFIX, s) for s in kept_suffixes]
    )

    folded: list[RuleIR] = []
    for r in unique:
        if r.key() in pinned_keys:
            folded.append(r)
            continue
        if r.kind is RuleKind.DOMAIN_KEYWORD:
            if r.value in kept_kw_set:
                folded.append(r)
        elif r.kind is RuleKind.DOMAIN_SUFFIX:
            if r.value in kept_suffixes:
                folded.append(r)
        elif r.kind in (RuleKind.DOMAIN, RuleKind.DOMAIN_WILDCARD):
            if not domain_helper.subsumes(r):
                folded.append(r)
        elif r.kind is RuleKind.IP_CIDR:
            if (4, r.value) in kept_cidrs:
                folded.append(r)
        elif r.kind is RuleKind.IP_CIDR6:
            if (6, r.value) in kept_cidrs:
                folded.append(r)
        else:
            folded.append(r)

    return folded, len(rules) - len(folded)


def subtract_rules(
    rules: Sequence[RuleIR],
    excluded: Sequence[RuleIR],
) -> tuple[list[RuleIR], int]:
    """Remove any rule in ``rules`` that is subsumed by ``excluded``."""
    if not excluded:
        return list(rules), 0
    ex_index = RuleIndex(excluded)
    kept = [r for r in rules if not ex_index.subsumes(r)]
    return kept, len(rules) - len(kept)


def apply_patches(
    base_rules: Sequence[RuleIR],
    patches: Sequence[PatchEntry],
) -> tuple[list[RuleIR], frozenset[tuple[RuleKind, str]], int, int]:
    """Apply ordered ``+`` / ``-`` / ``!`` patch operations to ``base_rules``.

    Explicit additions are placed ahead of upstream rules in declaration order and
    returned in ``pinned_keys`` so client-specific overrides remain intact.
    """
    if not patches:
        deduped = dedup_preserve_order(base_rules)
        return deduped, frozenset(), 0, 0

    current = dedup_preserve_order(base_rules)
    pinned: dict[tuple[RuleKind, str], RuleIR] = {}
    added_count = 0
    removed_count = 0

    for entry in patches:
        key = entry.rule.key()
        if entry.op == "add":
            already_present = any(r.key() == key for r in current) or key in pinned
            pinned[key] = entry.rule
            current = [r for r in current if r.key() != key]
            if not already_present:
                added_count += 1
        elif entry.op == "remove":
            before_len = len(current) + len(pinned)
            pinned.pop(key, None)
            current = [r for r in current if r.key() != key]
            removed_count += before_len - (len(current) + len(pinned))
        elif entry.op == "remove_subsumed":
            sub_idx = RuleIndex([entry.rule])
            before_len = len(current) + len(pinned)
            pinned = {k: v for k, v in pinned.items() if not sub_idx.subsumes(v)}
            current = [r for r in current if not sub_idx.subsumes(r)]
            removed_count += before_len - (len(current) + len(pinned))

    # Pinned custom rules come first, followed by remaining upstream rules
    pinned_keys = frozenset(pinned.keys())
    combined = list(pinned.values()) + current
    return combined, pinned_keys, added_count, removed_count
