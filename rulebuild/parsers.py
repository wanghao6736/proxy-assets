"""Universal format adapters, patch parser, and manifest loader.

Parses heterogeneous upstream formats (Clash YAML, Classical/Surge/Loon lists,
Quantumult X lists, MetaCubeX domain/ipcidr sets, hosts, and AdBlock domain rules)
into canonical ``RuleIR`` objects without any ruleset-specific special cases.
"""

from __future__ import annotations

import ipaddress
import re
from fnmatch import fnmatchcase
from pathlib import Path

import yaml

from .models import (
    ClientSpec,
    DomainExpectation,
    HostingSpec,
    IP_MATCH_KINDS,
    Manifest,
    PatchEntry,
    PatchOp,
    RuleIR,
    RuleKind,
    RulesetSpec,
    SourceSpec,
)

YAML_LOADER = getattr(yaml, "CSafeLoader", yaml.SafeLoader)

SUPPORTED_FORMATS = frozenset({
    "auto",
    "classical",
    "clash-yaml",
    "quantumult-x",
    "domain",
    "ipcidr",
    "hosts",
    "adblock",
})

KIND_ALIASES: dict[str, RuleKind] = {
    "DOMAIN": RuleKind.DOMAIN,
    "HOST": RuleKind.DOMAIN,
    "DOMAIN-SUFFIX": RuleKind.DOMAIN_SUFFIX,
    "HOST-SUFFIX": RuleKind.DOMAIN_SUFFIX,
    "DOMAIN-KEYWORD": RuleKind.DOMAIN_KEYWORD,
    "HOST-KEYWORD": RuleKind.DOMAIN_KEYWORD,
    "DOMAIN-WILDCARD": RuleKind.DOMAIN_WILDCARD,
    "HOST-WILDCARD": RuleKind.DOMAIN_WILDCARD,
    "DOMAIN-REGEX": RuleKind.DOMAIN_REGEX,
    "IP-CIDR": RuleKind.IP_CIDR,
    "IP-CIDR6": RuleKind.IP_CIDR6,
    "IP6-CIDR": RuleKind.IP_CIDR6,
    "IP-ASN": RuleKind.IP_ASN,
    "GEOIP": RuleKind.GEOIP,
    "PROCESS-NAME": RuleKind.PROCESS_NAME,
    "USER-AGENT": RuleKind.USER_AGENT,
}

# Known rule prefixes that exist in upstream classical lists but are intentionally
# outside cross-client portable routing (e.g. URL-REGEX, DST-PORT, AND/OR/NOT).
KNOWN_UNSUPPORTED_KINDS = frozenset({
    "URL-REGEX",
    "SRC-IP-CIDR",
    "SRC-IP-SUFFIX",
    "SRC-IP-ASN",
    "IP-SUFFIX",
    "SRC-PORT",
    "DST-PORT",
    "IN-PORT",
    "IN-TYPE",
    "IN-USER",
    "IN-NAME",
    "PROCESS-PATH",
    "PROCESS-NAME-REGEX",
    "PROCESS-PATH-REGEX",
    "NETWORK",
    "DSCP",
    "UID",
    "AND",
    "OR",
    "NOT",
    "RULE-SET",
    "GEOSITE",
    "SUB-RULE",
    "MATCH",
    "FINAL",
    "DEST-PORT",
    "PROTOCOL",
})

COMMENT_PREFIXES = ("#", ";", "//", "!")
DOMAIN_LABEL_RE = re.compile(r"^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$")
KEYWORD_RE = re.compile(r"^[a-z0-9_.-]+$")
WILDCARD_RE = re.compile(r"^[a-z0-9*?._-]+$")
SAFE_TOKEN_RE = re.compile(r"^[^\r\n,]+$")
TRAILING_OPT_RE = re.compile(r"^[A-Za-z0-9_\u4e00-\u9fff -]+$")
ADBLOCK_DOMAIN_RE = re.compile(r"^\|\|([a-zA-Z0-9_.-]+)\^(?:\$(?:important|third-party))?$")


class RuleParseError(ValueError):
    """Raised when a rule line or manifest structure is malformed."""


class UnsupportedRuleKindError(RuleParseError):
    """Raised when a line uses a known non-portable rule type."""


def strip_inline_comment(line: str) -> str:
    """Remove trailing spaced comments while preserving valid payload characters."""
    for marker in (" #", "\t#", " //", "\t//", " ;", "\t;"):
        if marker in line:
            line = line.split(marker, 1)[0]
    return line.strip()


def extract_raw_lines(text: str, fmt: str = "auto") -> list[str]:
    """Extract clean payload strings from plain text or Clash YAML documents."""
    cleaned = text.lstrip("\ufeff")
    stripped_head = cleaned.lstrip()
    if stripped_head.startswith("<"):
        raise RuleParseError("Received HTML/XML markup instead of a rule list")

    is_yaml = fmt == "clash-yaml" or (
        fmt == "auto" and bool(re.search(r"^payload\s*:", cleaned, re.MULTILINE))
    )
    if is_yaml:
        try:
            doc = yaml.load(cleaned, Loader=YAML_LOADER)
        except yaml.YAMLError as exc:
            raise RuleParseError(f"Invalid Clash payload YAML: {exc}") from None
        payload = doc.get("payload") if isinstance(doc, dict) else None
        if not isinstance(payload, list) or any(not isinstance(x, str) for x in payload):
            raise RuleParseError("Clash YAML 'payload' must be a list of strings")
        return [strip_inline_comment(item.strip()) for item in payload if item.strip()]

    rows: list[str] = []
    for raw in cleaned.splitlines():
        line = raw.strip()
        if not line:
            continue
        # In AdBlock syntax '!' is a comment; in standard lists '#', ';', '//' are comments.
        if line.startswith(("#", ";", "//")) or (fmt == "adblock" and line.startswith("!")):
            continue
        line = strip_inline_comment(line).strip("'\"")
        if line:
            rows.append(line)
    return rows


def validate_domain(domain: str) -> str:
    """Normalize and validate a DNS hostname or suffix."""
    normalized = domain.strip().lower().removesuffix(".")
    if not normalized or len(normalized) > 253 or ".." in normalized:
        raise RuleParseError(f"Invalid domain: {domain!r}")
    labels = normalized.split(".")
    if not all(DOMAIN_LABEL_RE.match(label) for label in labels):
        raise RuleParseError(f"Invalid domain label in: {domain!r}")
    return normalized


def build_rule_ir(kind: RuleKind, raw_value: str, options: list[str]) -> RuleIR:
    """Validate and canonicalize a parsed (kind, value, options) tuple into ``RuleIR``."""
    value = raw_value.strip()
    if not value:
        raise RuleParseError(f"Empty value for {kind.value}")

    if kind in (RuleKind.DOMAIN, RuleKind.DOMAIN_SUFFIX):
        value = validate_domain(value)
    elif kind is RuleKind.DOMAIN_KEYWORD:
        value = value.lower()
        if not KEYWORD_RE.match(value):
            raise RuleParseError(f"Invalid domain keyword: {raw_value!r}")
    elif kind is RuleKind.DOMAIN_WILDCARD:
        value = value.lower().removesuffix(".")
        if not WILDCARD_RE.match(value):
            raise RuleParseError(f"Invalid domain wildcard: {raw_value!r}")
    elif kind in (RuleKind.IP_CIDR, RuleKind.IP_CIDR6):
        try:
            net = ipaddress.ip_network(value, strict=False)
        except ValueError:
            raise RuleParseError(f"Invalid CIDR network: {raw_value!r}") from None
        expected_version = 6 if kind is RuleKind.IP_CIDR6 else 4
        if net.version != expected_version:
            kind = RuleKind.IP_CIDR6 if net.version == 6 else RuleKind.IP_CIDR
        value = str(net)
    elif kind is RuleKind.IP_ASN:
        cleaned = value.upper().removeprefix("AS").lstrip("0") or "0"
        if not cleaned.isascii() or not cleaned.isdecimal() or cleaned == "0":
            raise RuleParseError(f"Invalid ASN: {raw_value!r}")
        value = cleaned
    elif kind is RuleKind.GEOIP:
        value = value.upper()
        if not re.fullmatch(r"[A-Z]{2}", value):
            raise RuleParseError(f"Invalid GEOIP code: {raw_value!r}")
    elif kind in (RuleKind.PROCESS_NAME, RuleKind.USER_AGENT):
        if not SAFE_TOKEN_RE.match(value):
            raise RuleParseError(f"Invalid {kind.value} value: {raw_value!r}")
    elif kind is RuleKind.DOMAIN_REGEX:
        if "\r" in value or "\n" in value:
            raise RuleParseError(f"Invalid newline in {kind.value}: {raw_value!r}")
        try:
            re.compile(value)
        except re.error as exc:
            raise RuleParseError(f"Invalid {kind.value} pattern {raw_value!r}: {exc}") from None

    lowered_opts = [opt.strip().lower() for opt in options if opt.strip()]
    no_resolve = "no-resolve" in lowered_opts and kind in IP_MATCH_KINDS
    return RuleIR(kind=kind, value=value, no_resolve=no_resolve)


def _split_regex_payload(rest: str) -> tuple[str, list[str]]:
    """Split trailing comma-separated options/policies from a DOMAIN-REGEX without breaking `{m,n}`."""
    top_level_commas: list[int] = []
    brace_depth = 0
    bracket_depth = 0
    escaped = False
    for idx, ch in enumerate(rest):
        if escaped:
            escaped = False
            continue
        if ch == "\\":
            escaped = True
            continue
        if ch == "[":
            bracket_depth += 1
        elif ch == "]" and bracket_depth > 0:
            bracket_depth -= 1
        elif not bracket_depth:
            if ch == "{":
                brace_depth += 1
            elif ch == "}" and brace_depth > 0:
                brace_depth -= 1
            elif ch == "," and brace_depth == 0:
                top_level_commas.append(idx)

    options: list[str] = []
    end = len(rest)
    for comma_pos in reversed(top_level_commas):
        candidate = rest[comma_pos + 1 : end].strip()
        if candidate and TRAILING_OPT_RE.match(candidate):
            options.append(candidate)
            end = comma_pos
        else:
            break
    options.reverse()
    return rest[:end].strip(), options


def parse_rule_line(line: str, fmt: str = "auto") -> RuleIR:
    """Parse one stripped rule string from any supported format into ``RuleIR``."""
    if fmt not in SUPPORTED_FORMATS:
        raise RuleParseError(f"Unknown source format: {fmt!r}")

    if fmt == "hosts":
        parts = line.split()
        if len(parts) >= 2 and parts[0] in {"0.0.0.0", "127.0.0.1", "::", "::1"}:
            host = parts[1].lower()
            if host in {"localhost", "localhost.localdomain", "broadcasthost", "local"}:
                raise UnsupportedRuleKindError("loopback hosts header")
            return build_rule_ir(RuleKind.DOMAIN, host, [])
        raise UnsupportedRuleKindError("non-blocking hosts line")

    if fmt == "adblock" or (fmt == "auto" and line.startswith("||")):
        match = ADBLOCK_DOMAIN_RE.match(line)
        if not match:
            raise UnsupportedRuleKindError("non-domain adblock rule")
        return build_rule_ir(RuleKind.DOMAIN_SUFFIX, match.group(1), [])

    # Comma-separated classical / Surge / Quantumult X / Loon syntax
    if "," in line:
        prefix, _, rest = line.partition(",")
        upper_prefix = prefix.strip().upper()
        kind = KIND_ALIASES.get(upper_prefix)
        if kind is None:
            if upper_prefix in KNOWN_UNSUPPORTED_KINDS:
                raise UnsupportedRuleKindError(f"Unsupported rule type: {upper_prefix}")
            raise RuleParseError(f"Unrecognized rule type {upper_prefix!r} in {line!r}")
        if kind is RuleKind.DOMAIN_REGEX:
            raw_val, options = _split_regex_payload(rest)
            return build_rule_ir(kind, raw_val, options)
        fields = [part.strip() for part in rest.split(",")]
        raw_val = fields[0] if fields else ""
        # Strip any trailing policy column (e.g. DIRECT, REJECT, proxy) while keeping options
        options = fields[1:]
        return build_rule_ir(kind, raw_val, options)

    # Bare payloads: MetaCubeX / Clash domainset / ipcidr / plain domain lists
    if fmt == "ipcidr" or (fmt == "auto" and "/" in line):
        family = RuleKind.IP_CIDR6 if ":" in line else RuleKind.IP_CIDR
        return build_rule_ir(family, line, [])

    if line.startswith("+."):
        return build_rule_ir(RuleKind.DOMAIN_SUFFIX, line[2:], [])
    if line.startswith("*."):
        return build_rule_ir(RuleKind.DOMAIN_WILDCARD, line, [])
    if line.startswith("."):
        return build_rule_ir(RuleKind.DOMAIN_SUFFIX, line[1:], [])
    if "*" in line or "?" in line:
        return build_rule_ir(RuleKind.DOMAIN_WILDCARD, line, [])

    return build_rule_ir(RuleKind.DOMAIN, line, [])


def parse_source_rules(
    text: str,
    spec: SourceSpec,
    *,
    strict: bool = False,
    allow_kinds: frozenset[RuleKind] | None = None,
) -> tuple[list[RuleIR], int]:
    """Parse an entire upstream text body and apply source-level filters.

    Returns ``(accepted_rules, skipped_unsupported_count)``.
    """
    raw_lines = extract_raw_lines(text, spec.format)
    accepted: list[RuleIR] = []
    skipped = 0

    for line_no, raw in enumerate(raw_lines, 1):
        try:
            rule = parse_rule_line(raw, spec.format)
        except UnsupportedRuleKindError:
            skipped += 1
            continue
        except RuleParseError as exc:
            if strict:
                raise RuleParseError(f"{spec.uri}:{line_no}: {exc}") from None
            skipped += 1
            continue

        if allow_kinds is not None and rule.kind not in allow_kinds:
            skipped += 1
            continue

        rendered = rule.format_classical(include_no_resolve=False)
        if spec.include and not any(fnmatchcase(rendered, pat) for pat in spec.include):
            continue
        if spec.exclude and any(fnmatchcase(rendered, pat) for pat in spec.exclude):
            continue

        accepted.append(rule)

    return accepted, skipped


def parse_patch_file(path: Path) -> list[PatchEntry]:
    """Parse a local custom/patch file supporting ``+`` (add), ``-`` (remove), ``!`` (subtree)."""
    if not path.is_file():
        return []
    text = path.read_text(encoding="utf-8").lstrip("\ufeff")
    entries: list[PatchEntry] = []

    for line_no, raw_line in enumerate(text.splitlines(), 1):
        line = raw_line.strip()
        if not line or line.startswith(("#", ";", "//")):
            continue
        line = strip_inline_comment(line)
        if not line:
            continue

        op: PatchOp = "add"
        body = line
        if line[0] == "+":
            op = "add"
            body = line[1:].strip()
        elif line[0] == "-":
            op = "remove"
            body = line[1:].strip()
        elif line[0] == "!":
            op = "remove_subsumed"
            body = line[1:].strip()

        try:
            rule = parse_rule_line(body, fmt="auto")
        except RuleParseError as exc:
            raise RuleParseError(f"{path}:{line_no}: {exc}") from None
        entries.append(PatchEntry(op=op, rule=rule))

    return entries


def _parse_source_spec(raw: object) -> SourceSpec:
    if isinstance(raw, str) and raw.strip():
        return SourceSpec(uri=raw.strip())
    if not isinstance(raw, dict):
        raise RuleParseError(f"Expected URL string or mapping for source, got {raw!r}")
    unknown = raw.keys() - {"url", "uri", "format", "include", "exclude"}
    if unknown:
        raise RuleParseError(f"Unknown source keys: {sorted(unknown)}")
    uri = str(raw.get("url") or raw.get("uri") or "").strip()
    if not uri:
        raise RuleParseError("Source mapping requires a non-empty 'url'")
    fmt = str(raw.get("format", "auto")).strip().lower()
    if fmt not in SUPPORTED_FORMATS:
        raise RuleParseError(f"Unsupported format {fmt!r} for source {uri}")
    include = tuple(str(x).strip() for x in raw.get("include", []) if str(x).strip())
    exclude = tuple(str(x).strip() for x in raw.get("exclude", []) if str(x).strip())
    return SourceSpec(uri=uri, format=fmt, include=include, exclude=exclude)


def load_manifest(path: Path) -> Manifest:
    """Load and validate ``inputs/manifest.yaml``."""
    raw = yaml.load(path.read_text(encoding="utf-8"), Loader=YAML_LOADER)
    if not isinstance(raw, dict):
        raise RuleParseError(f"{path}: manifest root must be a YAML mapping")

    version = int(raw.get("version", 1))
    if version != 1:
        raise RuleParseError(f"{path}: unsupported manifest version {version}")

    hosting_raw = raw.get("hosting") or {}
    if not isinstance(hosting_raw, dict) or not str(hosting_raw.get("base_url") or "").strip():
        raise RuleParseError(f"{path}: 'hosting.base_url' is required")
    hosting = HostingSpec(
        base_url=str(hosting_raw["base_url"]).strip().rstrip("/"),
        interval=int(hosting_raw.get("interval", 86400)),
    )
    if hosting.interval <= 0:
        raise RuleParseError(f"{path}: 'hosting.interval' must be positive")

    clients_raw = raw.get("clients")
    if not isinstance(clients_raw, dict) or not clients_raw:
        raise RuleParseError(f"{path}: 'clients' mapping is required")

    clients: dict[str, ClientSpec] = {}
    for client_name, cfg in clients_raw.items():
        if not isinstance(cfg, dict):
            raise RuleParseError(f"{path}: client '{client_name}' must be a mapping")
        final = str(cfg.get("final") or "").strip()
        if not final:
            raise RuleParseError(f"{path}: client '{client_name}' requires 'final'")
        geoip_cn = str(cfg["geoip_cn"]).strip() if cfg.get("geoip_cn") else None
        geosite_cn = str(cfg["geosite_cn"]).strip() if cfg.get("geosite_cn") else None
        policies_raw = cfg.get("policies")
        if not isinstance(policies_raw, dict) or not policies_raw:
            raise RuleParseError(f"{path}: client '{client_name}' requires 'policies'")
        policies = {str(k).strip(): str(v).strip() for k, v in policies_raw.items()}
        clients[str(client_name).strip()] = ClientSpec(
            name=str(client_name).strip(),
            final=final,
            geoip_cn=geoip_cn,
            geosite_cn=geosite_cn,
            policies=policies,
        )

    expectations_raw = raw.get("expectations", [])
    if not isinstance(expectations_raw, list):
        raise RuleParseError(f"{path}: 'expectations' must be a list")
    expectations: list[DomainExpectation] = []
    seen_hosts: set[str] = set()
    for idx, entry in enumerate(expectations_raw, 1):
        context = f"{path}: expectation #{idx}"
        if not isinstance(entry, dict):
            raise RuleParseError(f"{context} must be a mapping")
        unknown = entry.keys() - {"host", "policy"}
        if unknown:
            raise RuleParseError(f"{context}: Unknown expectation keys: {sorted(map(str, unknown))}")
        host = entry.get("host")
        if not isinstance(host, str) or not host.strip():
            raise RuleParseError(f"{context} requires a non-empty string 'host'")
        try:
            host = validate_domain(host)
        except RuleParseError as exc:
            raise RuleParseError(f"{context}: {exc}") from None
        policy = entry.get("policy")
        if not isinstance(policy, str) or not policy.strip():
            raise RuleParseError(f"{context} requires a non-empty string 'policy'")
        policy = policy.strip()
        for client in clients.values():
            if policy not in client.policies:
                raise RuleParseError(f"{context}: unknown policy {policy!r} for client {client.name!r}")
        if host in seen_hosts:
            raise RuleParseError(f"{context}: duplicate expectation host {host!r}")
        seen_hosts.add(host)
        expectations.append(DomainExpectation(host, policy))

    rulesets_raw = raw.get("rulesets")
    if not isinstance(rulesets_raw, list) or not rulesets_raw:
        raise RuleParseError(f"{path}: 'rulesets' must be a non-empty list")

    seen_names: set[str] = set()
    rulesets: list[RulesetSpec] = []
    for idx, entry in enumerate(rulesets_raw, 1):
        if not isinstance(entry, dict):
            raise RuleParseError(f"{path}: ruleset #{idx} must be a mapping")
        name = str(entry.get("name") or "").strip()
        if not name or any(c in name for c in "/\\,\r\n ") or name in {".", ".."}:
            raise RuleParseError(f"{path}: invalid ruleset name {name!r}")
        if name in seen_names:
            raise RuleParseError(f"{path}: duplicate ruleset name {name!r}")
        seen_names.add(name)

        policy = str(entry.get("policy") or "").strip()
        if not policy:
            raise RuleParseError(f"{path}: ruleset '{name}' requires 'policy'")
        for client in clients.values():
            client.resolve_policy(policy)

        sources = tuple(_parse_source_spec(s) for s in (entry.get("sources") or []))
        exclude_sources = tuple(_parse_source_spec(s) for s in (entry.get("exclude_sources") or []))

        allow_kinds: frozenset[RuleKind] | None = None
        if entry.get("allow_kinds") is not None:
            raw_kinds = entry["allow_kinds"]
            if not isinstance(raw_kinds, list) or not raw_kinds:
                raise RuleParseError(f"{path}: ruleset '{name}' allow_kinds must be a non-empty list")
            parsed_kinds: set[RuleKind] = set()
            for k in raw_kinds:
                alias = KIND_ALIASES.get(str(k).strip().upper())
                if alias is None:
                    raise RuleParseError(f"{path}: unknown RuleKind {k!r} in '{name}'")
                parsed_kinds.add(alias)
            allow_kinds = frozenset(parsed_kinds)

        no_resolve = entry.get("no_resolve")
        if no_resolve is not None and not isinstance(no_resolve, bool):
            raise RuleParseError(f"{path}: ruleset '{name}' no_resolve must be boolean")

        rulesets.append(
            RulesetSpec(
                name=name,
                policy=policy,
                sources=sources,
                exclude_sources=exclude_sources,
                allow_kinds=allow_kinds,
                no_resolve=no_resolve,
                fold_internal=bool(entry.get("fold_internal", True)),
                prune_shadowed=bool(entry.get("prune_shadowed", True)),
            )
        )

    return Manifest(
        version=version,
        hosting=hosting,
        clients=clients,
        rulesets=tuple(rulesets),
        expectations=tuple(expectations),
    )
