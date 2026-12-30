"""Single-fetch, multi-target ruleset compilation pipeline."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess

from .algebra import (
    RuleIndex,
    apply_patches,
    dedup_preserve_order,
    fold_internal_rules,
    subtract_rules,
)
from .fetcher import DEFAULT_CONCURRENCY, DEFAULT_TIMEOUT, fetch_all_sources
from .guards import (
    GuardError,
    audit_qx_specificity_parity,
    check_broad_poison,
    check_domain_expectations,
    check_privacy,
)
from .models import (
    BuildResult,
    CompiledRuleset,
    HostingSpec,
    IP_MATCH_KINDS,
    Manifest,
    PatchEntry,
    RuleIR,
    RulesetSpec,
    RulesetStats,
    TargetArtifacts,
)
from .parsers import load_manifest, parse_patch_file, parse_source_rules
from .targets import resolve_target


def _git_head_sha(repo_dir: Path) -> str:
    try:
        sha = subprocess.check_output(
            ["git", "--no-optional-locks", "-C", str(repo_dir), "rev-parse", "--short", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        dirty = subprocess.check_output(
            ["git", "--no-optional-locks", "-C", str(repo_dir), "status", "--porcelain", "-uno"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        return f"{sha}-dirty" if dirty else sha
    except (OSError, subprocess.SubprocessError):
        return "unknown"


def _precompile_upstream(
    spec: RulesetSpec,
    fetched: dict[str, str],
    skipped_totals: dict[str, int],
    *,
    strict_fetch: bool = True,
) -> tuple[list[RuleIR], int, int, bool]:
    """Ingest, deduplicate, subtract exclusions, and poison-check upstream rules once."""
    included_groups: list[RuleIR] = []
    fetched_source = False
    for src in spec.sources:
        body = fetched.get(src.uri)
        if body is None:
            continue
        fetched_source = True
        is_local = src.uri.startswith("local:")
        rules, skipped = parse_source_rules(
            body,
            src,
            strict=is_local,
            allow_kinds=spec.allow_kinds,
        )
        if skipped:
            skipped_totals[src.uri] = skipped_totals.get(src.uri, 0) + skipped
        included_groups.extend(rules)

    raw_count = len(included_groups)
    allow_empty_upstream = not strict_fetch and not fetched_source
    if spec.sources and not included_groups and not allow_empty_upstream:
        raise GuardError(f"[{spec.name}] Upstream sources produced no accepted rules")
    deduped = dedup_preserve_order(included_groups)

    excluded_rules: list[RuleIR] = []
    for ex_src in spec.exclude_sources:
        body = fetched.get(ex_src.uri)
        if body is None:
            continue
        rules, _ = parse_source_rules(body, ex_src, strict=ex_src.uri.startswith("local:"))
        excluded_rules.extend(rules)

    after_sub, excluded_count = subtract_rules(deduped, excluded_rules)
    check_broad_poison(spec.name, after_sub)

    return after_sub, raw_count, excluded_count, allow_empty_upstream


def compile_all(
    inputs_dir: Path,
    *,
    targets: Sequence[str] | None = None,
    base_url_override: str | None = None,
    prefetched: dict[str, str] | None = None,
    strict_fetch: bool = True,
    timeout: int = DEFAULT_TIMEOUT,
    concurrency: int = DEFAULT_CONCURRENCY,
    cache_dir: Path | None = None,
) -> tuple[Manifest, BuildResult]:
    """Compile ``inputs_dir`` into four-client artifacts and verification diagnostics."""
    manifest_path = inputs_dir / "manifest.yaml"
    manifest = load_manifest(manifest_path)
    if base_url_override:
        manifest = Manifest(
            version=manifest.version,
            hosting=HostingSpec(
                base_url=base_url_override.strip().rstrip("/"),
                interval=manifest.hosting.interval,
            ),
            clients=manifest.clients,
            rulesets=manifest.rulesets,
            expectations=manifest.expectations,
        )

    target_names = list(targets) if targets else list(manifest.clients.keys())
    renderers = [resolve_target(name) for name in target_names]
    for name in target_names:
        if name not in manifest.clients:
            raise ValueError(f"Target '{name}' has no client block in {manifest_path}")

    # 1. Collect and fetch all upstream URIs once
    all_uris = [
        s.uri
        for rs in manifest.rulesets
        for s in (*rs.sources, *rs.exclude_sources)
    ]
    if prefetched is not None:
        fetched = dict(prefetched)
        failed_urls = [u for u in set(all_uris) if u not in fetched]
    else:
        fetched, failed_urls = fetch_all_sources(
            all_uris,
            inputs_dir=inputs_dir,
            timeout=timeout,
            concurrency=concurrency,
            cache_dir=cache_dir,
        )

    if failed_urls and strict_fetch:
        joined = ", ".join(failed_urls)
        raise RuntimeError(f"Failed to fetch {len(failed_urls)} upstream source(s): {joined}")

    # 2. Pre-parse upstream sources once, preserving rules needed by later patches
    skipped_upstream: dict[str, int] = {}
    upstream_cache: dict[str, tuple[list[RuleIR], int, int, bool]] = {}
    shared_patches: dict[str, list[PatchEntry]] = {}
    client_patches: dict[str, dict[str, list[PatchEntry]]] = {}

    for rs in manifest.rulesets:
        upstream_cache[rs.name] = _precompile_upstream(
            rs,
            fetched,
            skipped_upstream,
            strict_fetch=strict_fetch,
        )
        shared_patches[rs.name] = parse_patch_file(inputs_dir / "shared" / f"{rs.name}.list")
        client_patches[rs.name] = {
            name: parse_patch_file(inputs_dir / "clients" / name / f"{rs.name}.list")
            for name in manifest.clients
        }
        if not rs.sources and not any(
            apply_patches([], [*shared_patches[rs.name], *patches])[0]
            for patches in client_patches[rs.name].values()
        ):
            raise GuardError(f"[{rs.name}] Ruleset has no sources or effective patch rules")

    # 3. Compile per target: apply shared + client patches -> capability filter -> ordered pruning
    artifacts_by_target: dict[str, TargetArtifacts] = {}
    specificity_warnings: list[str] = []

    for renderer in renderers:
        t_name = renderer.name
        client_spec = manifest.clients[t_name]
        compiled_list: list[CompiledRuleset] = []
        prior_rules: list[RuleIR] = []

        for rs in manifest.rulesets:
            base_rules, raw_count, excluded_count, allow_empty_upstream = upstream_cache[rs.name]
            client_patch = client_patches[rs.name][t_name]
            combined_patches = [*shared_patches[rs.name], *client_patch]
            patched, pinned_keys, added_cnt, removed_cnt = apply_patches(
                base_rules,
                combined_patches,
            )
            if not patched and rs.sources and not allow_empty_upstream:
                raise GuardError(f"[{t_name}/{rs.name}] Ruleset is empty after source exclusions and patches")

            if rs.allow_kinds is not None:
                disallowed = [r for r in patched if r.key() in pinned_keys and r.kind not in rs.allow_kinds]
                if disallowed:
                    bad = disallowed[0].format_classical(include_no_resolve=False)
                    raise ValueError(
                        f"[{t_name}/{rs.name}] Custom patch rule {bad!r} violates "
                        f"allow_kinds {[k.value for k in sorted(rs.allow_kinds)]}"
                    )

            check_broad_poison(f"{t_name}/{rs.name}", patched)

            # Fold only after patches so exact removals cannot lose nested upstream rules.
            folded_count = 0
            if rs.fold_internal:
                patched, folded_count = fold_internal_rules(patched, pinned_keys=pinned_keys)

            # Filter by target capability matrix (e.g. omit PROCESS-NAME on mobile)
            supported = [r for r in patched if r.kind in renderer.supported_kinds]
            omitted_unsupported = len(patched) - len(supported)

            # Ordered cross-set subsumption pruning
            pruned_shadowed = 0
            if rs.prune_shadowed and prior_rules:
                prior_index = RuleIndex(prior_rules)
                surviving = [r for r in supported if not prior_index.subsumes(r)]
                pruned_shadowed = len(supported) - len(surviving)
                supported = surviving

            prior_rules.extend(supported)

            inferred_no_resolve = (
                rs.no_resolve
                if rs.no_resolve is not None
                else any(r.kind in IP_MATCH_KINDS for r in supported)
            )
            stats = RulesetStats(
                name=rs.name,
                policy_key=rs.policy,
                upstream_raw=raw_count,
                excluded_by_source=excluded_count,
                folded_internal=folded_count,
                patched_added=added_cnt,
                patched_removed=removed_cnt,
                pruned_shadowed=pruned_shadowed,
                omitted_unsupported=omitted_unsupported,
                final_count=len(supported),
                no_resolve=inferred_no_resolve,
            )
            compiled_list.append(
                CompiledRuleset(
                    spec=rs,
                    rules=tuple(supported),
                    no_resolve=inferred_no_resolve,
                    stats=stats,
                )
            )

        if t_name == "quantumult-x":
            specificity_warnings.extend(audit_qx_specificity_parity(compiled_list, client_spec))
        check_domain_expectations(compiled_list, client_spec, manifest.expectations)

        target_files: dict[str, str] = {}
        for cs in compiled_list:
            if not cs.rules:
                continue
            rel = renderer.ruleset_relpath(cs.spec.name)
            body = renderer.render_ruleset(cs, client_spec)
            check_privacy(rel, body)
            target_files[rel] = body

        bindings = renderer.render_bindings(compiled_list, client_spec, manifest.hosting)
        for rel, body in bindings.items():
            check_privacy(rel, body)
            target_files[rel] = body

        artifacts_by_target[t_name] = TargetArtifacts(
            target=t_name,
            files=target_files,
            stats=[cs.stats for cs in compiled_list],
        )

    return manifest, BuildResult(
        artifacts=artifacts_by_target,
        degraded_sources=failed_urls,
        skipped_upstream_lines=skipped_upstream,
        specificity_warnings=specificity_warnings,
    )


def build_manifest_json(
    manifest: Manifest,
    result: BuildResult,
    *,
    repo_dir: Path,
) -> str:
    """Render deterministic ``MANIFEST.json`` covering all generated files."""
    all_files: dict[str, dict[str, object]] = {}
    counts: dict[str, int] = {}

    for t_name, bundle in sorted(result.artifacts.items()):
        list_count = sum(1 for rel in bundle.files if rel.endswith(".list"))
        binding_count = len(bundle.files) - list_count
        counts[f"{t_name}_rulesets"] = len(bundle.stats)
        counts[f"{t_name}_rule_files"] = list_count
        counts[f"{t_name}_bindings"] = binding_count
        for rel, content in sorted(bundle.files.items()):
            data = content.encode("utf-8")
            all_files[rel] = {
                "sha256_16": hashlib.sha256(data).hexdigest()[:16],
                "lines": len(content.splitlines()),
            }

    payload = {
        "schema_version": 2,
        "generated_by": {
            "tool": "rulebuild",
            "source_commit": _git_head_sha(repo_dir),
            "hosting_base_url": manifest.hosting.base_url,
        },
        "generated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "rulesets": [rs.name for rs in manifest.rulesets],
        "counts": counts,
        "files": all_files,
    }
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    check_privacy("MANIFEST.json", text)
    return text


def write_outputs(out_dir: Path, files: dict[str, str]) -> None:
    """Atomically write generated files into ``out_dir``."""
    out_dir.mkdir(parents=True, exist_ok=True)
    for rel, content in sorted(files.items()):
        dest = out_dir / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(dest.suffix + ".tmp")
        tmp.write_text(content, encoding="utf-8")
        tmp.replace(dest)


def sync_output_dir(out_dir: Path, files: dict[str, str], *, targets: Iterable[str]) -> None:
    """Atomically write ``files`` into ``out_dir`` and prune stale generated files for ``targets``."""
    write_outputs(out_dir, files)
    expected = set(files)
    for t_name in targets:
        t_dir = out_dir / t_name
        if not t_dir.is_dir():
            continue
        rules_dir = t_dir / "rules"
        if rules_dir.is_dir():
            for candidate in sorted(rules_dir.rglob("*"), reverse=True):
                if candidate.is_file():
                    rel = candidate.relative_to(out_dir).as_posix()
                    if rel not in expected:
                        candidate.unlink()
                elif candidate.is_dir():
                    try:
                        candidate.rmdir()
                    except OSError:
                        pass
        for binding in sorted(t_dir.glob("rulesets-*")):
            if binding.is_file():
                rel = binding.relative_to(out_dir).as_posix()
                if rel not in expected:
                    binding.unlink()
