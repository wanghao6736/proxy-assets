"""CLI entrypoints for input checks, builds, and client template synchronization."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from .algebra import apply_patches, subtract_rules
from .compiler import build_manifest_json, compile_all, sync_output_dir
from .fetcher import DEFAULT_CONCURRENCY, DEFAULT_TIMEOUT, LOCAL_PREFIX, resolve_local_source
from .guards import GuardError, check_broad_poison, evaluate_drift
from .models import PatchEntry, RuleIR
from .parsers import RuleParseError, load_manifest, parse_patch_file, parse_source_rules
from .targets import TARGETS
from .templates import sync_templates


def _cmd_check(args: argparse.Namespace) -> int:
    inputs_dir: Path = args.inputs_dir.resolve()
    manifest_path = inputs_dir / "manifest.yaml"
    manifest = load_manifest(manifest_path)

    known_sets = {rs.name for rs in manifest.rulesets}
    shared_dir = inputs_dir / "shared"
    clients_dir = inputs_dir / "clients"
    domains_dir = inputs_dir / "domains"

    referenced_local_paths: set[Path] = set()
    local_rule_count = 0
    for rs in manifest.rulesets:
        local_rules: list[RuleIR] = []
        local_exclusions: list[RuleIR] = []
        for sources, collected, allow_kinds in (
            (rs.sources, local_rules, rs.allow_kinds),
            (rs.exclude_sources, local_exclusions, None),
        ):
            for src in sources:
                if src.uri.startswith(LOCAL_PREFIX):
                    local_path = resolve_local_source(inputs_dir, src.uri)
                    referenced_local_paths.add(local_path)
                    parsed, _ = parse_source_rules(
                        local_path.read_text(encoding="utf-8"),
                        src,
                        strict=True,
                        allow_kinds=allow_kinds,
                    )
                    collected.extend(parsed)
                    local_rule_count += len(parsed)
        # Only available local exclusions can remove rules during an offline check.
        remaining, _ = subtract_rules(local_rules, local_exclusions)
        check_broad_poison(rs.name, remaining)

    if domains_dir.is_dir():
        for path in sorted(domains_dir.glob("*.list")):
            if path.resolve() not in referenced_local_paths:
                raise RuleParseError(
                    f"{path}: orphan domain module (not referenced via local: in manifest.yaml)"
                )

    patch_count = 0
    shared_patches: dict[str, list[PatchEntry]] = {rs.name: [] for rs in manifest.rulesets}
    if shared_dir.is_dir():
        for path in sorted(shared_dir.glob("*.list")):
            if path.stem not in known_sets:
                raise RuleParseError(
                    f"{path}: orphan shared patch (not declared in manifest.yaml)"
                )
            entries = parse_patch_file(path)
            shared_patches[path.stem] = entries
            patch_count += len(entries)

    client_patches: dict[str, dict[str, list[PatchEntry]]] = {
        rs.name: {name: [] for name in manifest.clients}
        for rs in manifest.rulesets
    }
    if clients_dir.is_dir():
        for client_subdir in sorted(clients_dir.iterdir()):
            if not client_subdir.is_dir():
                continue
            if client_subdir.name not in manifest.clients:
                raise RuleParseError(
                    f"{client_subdir}: unknown client directory (not in manifest.clients)"
                )
            for path in sorted(client_subdir.glob("*.list")):
                if path.stem not in known_sets:
                    raise RuleParseError(
                        f"{path}: orphan client patch (not declared in manifest.yaml)"
                    )
                entries = parse_patch_file(path)
                client_patches[path.stem][client_subdir.name] = entries
                patch_count += len(entries)

    for rs in manifest.rulesets:
        effective_any = False
        for t_name in manifest.clients:
            patched, pinned_keys, _, _ = apply_patches(
                [],
                [*shared_patches[rs.name], *client_patches[rs.name][t_name]],
            )
            if patched:
                effective_any = True
            if rs.allow_kinds is not None:
                disallowed = [r for r in patched if r.key() in pinned_keys and r.kind not in rs.allow_kinds]
                if disallowed:
                    bad = disallowed[0].format_classical(include_no_resolve=False)
                    raise ValueError(
                        f"[{t_name}/{rs.name}] Custom patch rule {bad!r} violates "
                        f"allow_kinds {[k.value for k in sorted(rs.allow_kinds)]}"
                    )
            check_broad_poison(f"{t_name}/{rs.name}", patched)
        if not rs.sources and not effective_any:
            raise GuardError(f"[{rs.name}] Ruleset has no sources or effective patch rules")

    print(
        f"✅ Checked {manifest_path}: {len(manifest.rulesets)} rulesets, "
        f"{len(manifest.clients)} clients, {len(referenced_local_paths)} local modules "
        f"({local_rule_count} rules), {patch_count} patch entries valid."
    )
    return 0


def _cmd_build(args: argparse.Namespace) -> int:
    inputs_dir: Path = args.inputs_dir.resolve()
    out_dir: Path = args.out_dir.resolve()
    repo_dir = Path(__file__).resolve().parents[1]

    manifest, result = compile_all(
        inputs_dir,
        targets=args.target,
        base_url_override=args.base_url,
        strict_fetch=not args.allow_degraded,
        timeout=args.timeout,
        concurrency=args.concurrency,
        cache_dir=args.cache_dir.resolve() if args.cache_dir else None,
    )

    if result.specificity_warnings:
        for warning in result.specificity_warnings:
            print(f"❌ {warning}", file=sys.stderr)
        raise GuardError("Quantumult X specificity parity check failed")

    merged_files: dict[str, str] = {}
    for bundle in result.artifacts.values():
        merged_files.update(bundle.files)
    merged_files["MANIFEST.json"] = build_manifest_json(
        manifest,
        result,
        repo_dir=repo_dir,
    )

    drift = evaluate_drift(
        merged_files,
        args.baseline_dir.resolve() if args.baseline_dir else None,
        degraded_sources=result.degraded_sources,
    )

    sync_output_dir(
        out_dir,
        merged_files,
        targets=result.artifacts.keys() if args.target else TARGETS.keys(),
    )

    # Print concise summary per target
    for t_name, bundle in result.artifacts.items():
        summary = ", ".join(f"{s.name}={s.final_count}" for s in bundle.stats)
        print(f"✅ [{t_name}] {len(bundle.stats)} sets -> {summary}")

    if args.report_md:
        args.report_md.parent.mkdir(parents=True, exist_ok=True)
        args.report_md.write_text(drift.to_markdown(), encoding="utf-8")

    if args.report_json:
        args.report_json.parent.mkdir(parents=True, exist_ok=True)
        report_payload = {
            "clean": drift.clean,
            "degraded_sources": drift.degraded_sources,
            "skipped_upstream_lines": result.skipped_upstream_lines,
            "targets": {
                t_name: [
                    {
                        "name": s.name,
                        "policy": s.policy_key,
                        "upstream_raw": s.upstream_raw,
                        "excluded_by_source": s.excluded_by_source,
                        "folded_internal": s.folded_internal,
                        "patched_added": s.patched_added,
                        "patched_removed": s.patched_removed,
                        "pruned_shadowed": s.pruned_shadowed,
                        "omitted_unsupported": s.omitted_unsupported,
                        "final_count": s.final_count,
                        "no_resolve": s.no_resolve,
                    }
                    for s in bundle.stats
                ]
                for t_name, bundle in result.artifacts.items()
            },
            "drift": [
                {
                    "relpath": f.relpath,
                    "old_lines": f.old_lines,
                    "new_lines": f.new_lines,
                    "added": f.added,
                    "removed": f.removed,
                    "flags": f.flags,
                }
                for f in drift.files
            ],
        }
        args.report_json.write_text(
            json.dumps(report_payload, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    if args.fail_on_drift and not drift.clean:
        print("⚠️  Drift threshold exceeded; manual review required.", file=sys.stderr)
        return 2

    print(f"📦 Wrote {len(merged_files)} verified artifacts to {out_dir}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rulebuild",
        description="Universal declarative proxy ruleset compiler.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_check = sub.add_parser("check", help="Validate manifest and local custom patch syntax offline")
    p_check.add_argument("--inputs-dir", type=Path, default=Path("inputs"))

    p_build = sub.add_parser("build", help="Fetch upstreams, compile rulesets, and verify outputs")
    p_build.add_argument("--inputs-dir", type=Path, default=Path("inputs"))
    p_build.add_argument("--out-dir", type=Path, default=Path("dist"))
    p_build.add_argument("--target", action="append", help="Build specific target(s) only")
    p_build.add_argument("--base-url", help="Override hosting.base_url in generated bindings")
    p_build.add_argument("--baseline-dir", type=Path, help="Baseline directory for drift comparison")
    p_build.add_argument("--cache-dir", type=Path, help="Optional disk cache for upstream HTTP bodies")
    p_build.add_argument("--report-md", type=Path, help="Write Markdown stability report to file")
    p_build.add_argument("--report-json", type=Path, help="Write JSON build & drift report to file")
    p_build.add_argument("--allow-degraded", action="store_true", help="Continue if an upstream fails")
    p_build.add_argument("--fail-on-drift", action="store_true", help="Exit 2 when drift flags fire")
    p_build.add_argument("--timeout", type=int, default=DEFAULT_TIMEOUT)
    p_build.add_argument("--concurrency", type=int, default=DEFAULT_CONCURRENCY)

    p_sync = sub.add_parser("sync-templates", help="Sync client template bindings from a four-target build")
    p_sync.add_argument("--artifacts-dir", type=Path, default=Path("dist"))
    p_sync.add_argument("--repo-dir", type=Path, default=Path("."))
    p_sync.add_argument("--check", action="store_true", help="Fail on template drift without changing files")

    return parser


def main(argv: list[str] | None = None) -> None:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.command == "check":
            code = _cmd_check(args)
        elif args.command == "sync-templates":
            updated = sync_templates(args.repo_dir, args.artifacts_dir, check=args.check)
            print("✅ Client template bindings match the build." if not updated
                  else f"✅ Updated {len(updated)} client templates.")
            code = 0
        else:
            code = _cmd_build(args)
    except (RuleParseError, GuardError, ValueError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
    sys.exit(code)
