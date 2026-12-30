"""Synchronize generated bindings inside the four checked-in client templates."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from .compiler import write_outputs


TEMPLATES = (
    ("mihomo/overrides/flclash-mini-academic.ready.js", "mihomo/rulesets-mihomo.js", "  //"),
    ("surge/profile.example.conf", "surge/rulesets-surge.conf", "#"),
    ("quantumult-x/profile/QuantumultX.conf", "quantumult-x/rulesets-quantumult-x.conf", "#"),
    ("loon/profile.example.conf", "loon/rulesets-loon.conf", "#"),
)


def _preserve_qx_labels(generated: str, current: str) -> str:
    """Keep display-only tags/icons while replacing all routing and loading fields."""
    labels: dict[str, dict[str, str]] = {}
    for line in current.splitlines():
        stripped = line.strip()
        if not stripped.startswith(("https://", "http://")):
            continue
        url, *raw_fields = [part.strip() for part in stripped.split(",")]
        labels[url.rsplit("/", 1)[-1]] = dict(
            field.split("=", 1)
            for field in raw_fields
            if field.startswith(("tag=", "img-url=")) and "=" in field
        )

    lines: list[str] = []
    for line in generated.splitlines():
        if line.startswith(("https://", "http://")):
            url, *fields = [part.strip() for part in line.split(",")]
            display = labels.get(url.rsplit("/", 1)[-1], {})
            fields = [
                f"tag={display['tag']}" if f.startswith("tag=") and "tag" in display else f
                for f in fields
                if not f.startswith("img-url=")
            ]
            if "img-url" in display:
                fields.append(f"img-url={display['img-url']}")
            line = ", ".join([url, *fields])
        lines.append(line)
    return "\n".join(lines) + "\n"


def sync_templates(repo_dir: Path, artifacts_dir: Path, *, check: bool = False) -> list[str]:
    """Update only marked bindings, or fail without writing if any template differs.

    The build manifest, all four binding files, and marker pairs are validated
    before writing, including when a partial build leaves stale files on disk.
    """
    manifest_path = artifacts_dir / "MANIFEST.json"
    if not manifest_path.is_file():
        raise ValueError(f"Missing {manifest_path}; build all four targets before syncing templates")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    built_files = manifest.get("files", {})
    updates: dict[str, str] = {}
    for template_rel, artifact_rel, prefix in TEMPLATES:
        template = repo_dir / template_rel
        artifact = artifacts_dir / artifact_rel
        if artifact_rel not in built_files or not artifact.is_file():
            raise ValueError(f"Missing bindings {artifact}; build all four targets before syncing templates")
        data = artifact.read_bytes()
        if hashlib.sha256(data).hexdigest()[:16] != built_files[artifact_rel].get("sha256_16"):
            raise ValueError(f"Bindings do not match the build manifest: {artifact}")
        if not template.is_file():
            raise ValueError(f"Missing client template: {template}")
        text = template.read_text(encoding="utf-8")
        begin = f"{prefix} BEGIN RULEBUILD BINDINGS\n"
        end = f"{prefix} END RULEBUILD BINDINGS\n"
        if text.count(begin) != 1 or text.count(end) != 1:
            raise ValueError(f"{template}: expected one RULEBUILD BINDINGS marker pair")
        before, marked = text.split(begin, 1)
        if end not in marked:
            raise ValueError(f"{template}: RULEBUILD BINDINGS markers are out of order")
        current, after = marked.split(end, 1)
        generated = data.decode("utf-8")
        if not generated.strip():
            raise ValueError(f"Empty generated bindings: {artifact}")
        if artifact_rel.startswith("quantumult-x/"):
            generated = _preserve_qx_labels(generated, current)
        replacement = before + begin + generated.rstrip("\n") + "\n" + end + after
        if text != replacement:
            updates[template_rel] = replacement

    if updates and check:
        raise ValueError(
            "Client template bindings are out of sync: " + ", ".join(updates)
            + ". Run rulebuild sync-templates with the same artifacts directory, then commit the templates."
        )
    if updates:
        write_outputs(repo_dir, updates)
    return list(updates)
