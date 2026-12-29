"""Regression checks for the client templates' residential exit selection."""

from __future__ import annotations

import json
from pathlib import Path
import re
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[1]
SAFE_HOME_NAMES = ["美国住宅", "日本原生", "SG Residential", "US ISP"]
BLOCKED_HOME_NAMES = [
    "香港家宽", "🇭🇰住宅", "港区原生", "HK Residential", "hk1 住宅",
    "HongKong ISP", "Hong Kong 家宽", "美国福利住宅", "日本体验住宅", "试用 ISP",
    *[f"美国住宅 {word}" for word in (
        "剩余", "流量", "到期", "续费", "应急", "官网", "套餐", "重置", "网址", "失联",
    )],
]


def mihomo_config(names: list[str], home_url: str = "") -> dict:
    source = (ROOT / "mihomo/overrides/flclash-mini-academic.ready.js").read_text()
    source = source.replace('const HOME_SUB_URL = "";', f"const HOME_SUB_URL = {json.dumps(home_url)};")
    result = subprocess.run(
        ["node", "-e", """
const fs = require('node:fs');
const vm = require('node:vm');
const { source, config } = JSON.parse(fs.readFileSync(0, 'utf8'));
const result = vm.runInNewContext(source + '\\nmain(config)', { config }, { timeout: 1000 });
process.stdout.write(JSON.stringify(result));
"""],
        input=json.dumps({"source": source, "config": {"proxies": [{"name": name} for name in names]}}),
        text=True,
        capture_output=True,
        check=True,
        timeout=10,
    )
    return json.loads(result.stdout)


class ResidentialExitTests(unittest.TestCase):
    def test_mihomo_inline_home_rejects_hk_promotions_and_information(self) -> None:
        config = mihomo_config(BLOCKED_HOME_NAMES + SAFE_HOME_NAMES + ["普通美国节点"])
        groups = {g["name"]: g for g in config["proxy-groups"]}
        self.assertEqual(groups["家宽"]["proxies"][:len(SAFE_HOME_NAMES)], SAFE_HOME_NAMES)
        self.assertFalse(set(BLOCKED_HOME_NAMES) & set(groups["家宽"]["proxies"]))
        self.assertNotIn("普通美国节点", groups["家宽"]["proxies"])
        self.assertEqual(groups["AI"]["proxies"][0], "家宽")
        self.assertNotIn("香港", groups["AI"]["proxies"])

    def test_mihomo_dedicated_home_has_the_same_exclusions(self) -> None:
        config = mihomo_config(["美国住宅"], "https://example.com/home-subscription")
        groups = {g["name"]: g for g in config["proxy-groups"]}
        home = groups["家宽"]
        self.assertEqual(home["use"], ["Home"])
        self.assertNotIn("proxies", home)
        self.assertEqual(config["proxy-providers"]["Home"]["url"], "https://example.com/home-subscription")
        self.assertEqual(groups["AI"]["proxies"][0], "家宽")
        excluded = re.compile(home["exclude-filter"])
        for name in BLOCKED_HOME_NAMES:
            with self.subTest(blocked=name):
                self.assertIsNotNone(excluded.search("Home｜" + name))
        for name in SAFE_HOME_NAMES + ["US Clean"]:
            with self.subTest(allowed=name):
                self.assertIsNone(excluded.search("Home｜" + name))

    def test_mihomo_without_eligible_home_uses_non_hk_regions_without_cycle(self) -> None:
        for names in ([], BLOCKED_HOME_NAMES + ["普通美国节点"]):
            with self.subTest(names=names):
                config = mihomo_config(names)
                groups = {g["name"]: g for g in config["proxy-groups"]}
                self.assertTrue(groups["家宽"]["hidden"])
                self.assertEqual(groups["家宽"]["proxies"], ["AI"])
                self.assertEqual(groups["AI"]["proxies"][0], "美国")
                self.assertNotIn("家宽", groups["AI"]["proxies"])
                self.assertNotIn("香港", groups["AI"]["proxies"])
                self.assertNotIn("proxy-providers", config)

    def test_other_client_home_filters_match_the_exit_contract(self) -> None:
        templates = (
            ("quantumult-x/profile/QuantumultX.conf", "static=家宽,", "server-tag-regex="),
            ("loon/profile.example.conf", "; 家宽筛选 =", "FilterKey = "),
            ("surge/profile.example.conf", "; 实机替换示例：家宽 =", "policy-regex-filter="),
        )
        for path, prefix, key in templates:
            line = next(line for line in (ROOT / path).read_text().splitlines() if line.startswith(prefix))
            pattern = line.split(key, 1)[1].split(", img-url=", 1)[0]
            allowed = re.compile(pattern)
            for name in BLOCKED_HOME_NAMES:
                with self.subTest(client=path, blocked=name):
                    self.assertIsNone(allowed.search(name))
            for name in SAFE_HOME_NAMES + ["US Clean"]:
                with self.subTest(client=path, allowed=name):
                    self.assertIsNotNone(allowed.search(name))


if __name__ == "__main__":
    unittest.main()
