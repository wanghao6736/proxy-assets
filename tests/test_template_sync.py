"""Regression tests for generated bindings in the actual client templates."""

from __future__ import annotations

from pathlib import Path
import shutil
import tempfile
import unittest

import yaml

from rulebuild.compiler import build_manifest_json, compile_all, write_outputs
from rulebuild.templates import TEMPLATES, sync_templates


ROOT = Path(__file__).resolve().parents[1]


class TemplateSyncTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name) / "repo"
        self.artifacts = Path(self.temp.name) / "artifacts"
        self.inputs = Path(self.temp.name) / "inputs"
        self.inputs.mkdir()
        for template_rel, _, _ in TEMPLATES:
            dest = self.repo / template_rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / template_rel, dest)
        self.manifest = {
            "version": 1,
            "hosting": {"base_url": "https://example.com/rules", "interval": 3600},
            "clients": {
                name: {"final": "通用", "policies": {"ai": "AI"}}
                for name in ("mihomo", "surge", "quantumult-x", "loon")
            },
            "rulesets": [{"name": "AI", "policy": "ai", "sources": ["local:ai.list"]}],
        }

    def build(self, source: str = "DOMAIN-SUFFIX,ai.example\n", targets: list[str] | None = None) -> None:
        (self.inputs / "manifest.yaml").write_text(yaml.safe_dump(self.manifest), encoding="utf-8")
        (self.inputs / "ai.list").write_text(source, encoding="utf-8")
        manifest, result = compile_all(self.inputs, targets=targets)
        files = {path: body for bundle in result.artifacts.values() for path, body in bundle.files.items()}
        files["MANIFEST.json"] = build_manifest_json(manifest, result, repo_dir=self.repo)
        write_outputs(self.artifacts, files)

    def snapshots(self) -> dict[str, str]:
        return {rel: (self.repo / rel).read_text(encoding="utf-8") for rel, _, _ in TEMPLATES}

    def test_sync_preserves_handwritten_sections_and_qx_display_metadata(self) -> None:
        before = self.snapshots()
        self.build()
        self.assertEqual(len(sync_templates(self.repo, self.artifacts)), 4)
        for rel, _, prefix in TEMPLATES:
            with self.subTest(template=rel):
                updated = (self.repo / rel).read_text(encoding="utf-8")
                begin = f"{prefix} BEGIN RULEBUILD BINDINGS\n"
                end = f"{prefix} END RULEBUILD BINDINGS\n"
                self.assertEqual(before[rel].split(begin)[0], updated.split(begin)[0])
                self.assertEqual(before[rel].split(end)[1], updated.split(end)[1])
                self.assertIn("https://example.com/rules/", updated)
                self.assertNotIn("/rules/China.list", updated)
        qx_rel = "quantumult-x/profile/QuantumultX.conf"
        qx = (self.repo / qx_rel).read_text(encoding="utf-8")
        old_ai = next(line for line in before[qx_rel].splitlines() if "/AI.list," in line)
        new_ai = next(line for line in qx.splitlines() if "/AI.list," in line)
        for field in old_ai.split(", ")[1:]:
            if field.startswith(("tag=", "img-url=")):
                self.assertIn(field, new_ai)
        self.assertIn("update-interval=3600", qx)

        # Compact commas without spaces in QuantumultX.conf still preserve tag and img-url cleanly.
        compact_qx = qx.replace(", tag=AI 服务, ", ",tag=AI自定义,").replace(", img-url=", ",img-url=")
        (self.repo / qx_rel).write_text(compact_qx, encoding="utf-8")
        sync_templates(self.repo, self.artifacts)
        resynced_ai = next(
            line for line in (self.repo / qx_rel).read_text(encoding="utf-8").splitlines() if "/AI.list," in line
        )
        self.assertIn("tag=AI自定义, ", resynced_ai)
        self.assertIn("img-url=https://cdn.jsdelivr.net/gh/Koolson/Qure@master/IconSet/mini/Bot.png", resynced_ai)

    def test_rule_type_change_requires_sync_and_changes_mihomo_format(self) -> None:
        self.build()
        sync_templates(self.repo, self.artifacts)
        before = self.snapshots()
        self.build("DOMAIN-SUFFIX,ai.example\nPROCESS-NAME,ExampleAI\n")
        with self.assertRaisesRegex(ValueError, "out of sync"):
            sync_templates(self.repo, self.artifacts, check=True)
        self.assertEqual(self.snapshots(), before)
        self.assertEqual(sync_templates(self.repo, self.artifacts),
                         ["mihomo/overrides/flclash-mini-academic.ready.js"])
        js = (self.repo / "mihomo/overrides/flclash-mini-academic.ready.js").read_text(encoding="utf-8")
        self.assertIn('behavior: "classical"', js)
        self.assertIn("/rules/classical/AI.list", js)
        self.assertNotIn("/rules/domain/AI.list", js)
        self.assertEqual(sync_templates(self.repo, self.artifacts, check=True), [])

    def test_policy_drift_in_each_template_fails_check_without_writes(self) -> None:
        self.build()
        sync_templates(self.repo, self.artifacts)
        snippets = {
            "mihomo/overrides/flclash-mini-academic.ready.js": ("RULE-SET,AI,AI", "RULE-SET,AI,WRONG"),
            "surge/profile.example.conf": ("/AI.list,AI,", "/AI.list,WRONG,"),
            "quantumult-x/profile/QuantumultX.conf": ("force-policy=AI", "force-policy=WRONG"),
            "loon/profile.example.conf": ("policy=AI", "policy=WRONG"),
        }
        for rel, (old, new) in snippets.items():
            with self.subTest(template=rel):
                path = self.repo / rel
                clean = path.read_text(encoding="utf-8")
                self.assertIn(old, clean)
                path.write_text(clean.replace(old, new), encoding="utf-8")
                before = self.snapshots()
                with self.assertRaisesRegex(ValueError, "out of sync"):
                    sync_templates(self.repo, self.artifacts, check=True)
                self.assertEqual(self.snapshots(), before)
                path.write_text(clean, encoding="utf-8")

    def test_incomplete_build_or_missing_markers_never_partially_updates(self) -> None:
        self.build()
        last_artifact = self.artifacts / TEMPLATES[-1][1]
        last_artifact.unlink()
        before = self.snapshots()
        with self.assertRaisesRegex(ValueError, "Missing bindings"):
            sync_templates(self.repo, self.artifacts)
        self.assertEqual(self.snapshots(), before)
        self.build()
        last_template = self.repo / TEMPLATES[-1][0]
        last_template.write_text(last_template.read_text(encoding="utf-8").replace(
            "# END RULEBUILD BINDINGS\n", ""), encoding="utf-8")
        before = self.snapshots()
        with self.assertRaisesRegex(ValueError, "marker pair"):
            sync_templates(self.repo, self.artifacts)
        self.assertEqual(self.snapshots(), before)

    def test_partial_build_with_stale_files_and_modified_artifacts_are_rejected(self) -> None:
        self.build()
        self.build(targets=["mihomo"])
        self.assertTrue((self.artifacts / "surge/rulesets-surge.conf").is_file())
        before = self.snapshots()
        with self.assertRaisesRegex(ValueError, "Missing bindings"):
            sync_templates(self.repo, self.artifacts)
        self.assertEqual(self.snapshots(), before)
        self.build()
        binding = self.artifacts / "loon/rulesets-loon.conf"
        binding.write_text(binding.read_text(encoding="utf-8") + "# edited\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "do not match the build manifest"):
            sync_templates(self.repo, self.artifacts)
        self.assertEqual(self.snapshots(), before)


if __name__ == "__main__":
    unittest.main()
