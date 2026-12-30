"""Regression checks for the four client templates' policy filters and residential exits."""

from __future__ import annotations

import json
from pathlib import Path
import re
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[1]
SAFE_HOME_NAMES = [
    "美国住宅",
    "日本原生",
    "SG Residential",
    "US ISP",
    "🇺🇸「US」专线 AI专用",
    "🇺🇸「US」三网各自优化",
    "🇺🇸「US」美西 - 动态IPV6",
    "🇺🇸「US」美西 - 原生IPV4",
]
BLOCKED_HOME_NAMES = [
    "香港家宽", "🇭🇰住宅", "港区原生", "HK Residential", "hk1 住宅",
    "HongKong ISP", "Hong Kong 家宽", "美国福利住宅", "日本体验住宅", "试用 ISP",
    "🇯🇵 「JP」日本限时福利节点", "🇭🇰「HK」联通优化福利节点", "🇭🇰「HK」移动联通超爽IPV6",
    *[f"美国住宅 {word}" for word in (
        "剩余", "流量", "到期", "续费", "应急", "官网", "套餐", "重置", "网址", "失联",
    )],
]

# Representative node names covering subscription formats, traditional/simplified forms,
# IPLC shorthand, bracketed/numbered region codes, and false-positive traps.
REGION_MATRIX: dict[str, list[str]] = {
    "香港": [
        "🇭🇰 香港01", "🇭🇰「HK」移动联通超爽IPV6", "深港 IPLC 01",
        "沪港专线", "HK1 BGP", "[HongKong] 02", "Hong Kong IEPL",
    ],
    "台湾": [
        "🇨🇳 台湾01", "🇹🇼 台灣 Hinet", "臺北 BGP 01", "TW02", "Taiwan Node",
    ],
    "日本": [
        "🇯🇵 日本01", "🇯🇵 免费-日本1-Ver.7", "🇯🇵 「JP」日本限时福利节点",
        "沪日 IPLC", "广日专线", "深日01", "川日02", "東京 01", "大阪 BGP", "JP_01",
    ],
    "新加坡": [
        "🇸🇬 新加坡01", "狮城 BGP", "獅城 02", "SG1", "Singapore Direct",
    ],
    "美国": [
        "🇺🇸 美国01", "🇺🇸「US」专线 - 原生IPV4", "美國西岸",
        "洛杉矶 GIA", "圣何塞 01", "西雅图", "芝加哥", "US01", "USA-West", "UnitedStates",
    ],
    "韩国": [
        "🇰🇷 韩国01", "韓國 BGP", "南韓 01", "首爾", "春川 ARM", "KR02", "Korea 01", "South Korea",
    ],
}
LONG_TAIL_NAMES = [
    "🇮🇱 以色列01", "🇷🇺 俄罗斯01", "🇨🇦 加拿大01", "🇮🇳 印度01",
    "🇹🇷 土耳其01", "🇧🇷 巴西1", "🇩🇪 德国01", "🇮🇹 意大利01",
    "🇸🇦 沙特01", "🇫🇷 法国01", "🇹🇭 泰国01", "🇬🇧 英国01",
    "🇳🇱 荷兰01", "🇵🇭 菲律宾01", "🇪🇸 西班牙01", "🇦🇷 阿根廷01",
    "🇲🇾 马来西亚 吉隆坡01", "🇦🇺 Australia Sydney", "ThinkPad Plus Node",
]
INFO_NOISE_NAMES = [
    "🏳️‍🌈 A应急续费使用 | 到期后可用5GB",
    "🇭🇰 香港 剩余流量 80GB",
    "官网平台通知：套餐重置网址",
    "🇺🇸 美国 节点失联请更新",
]


def mihomo_config(names: list[str], home_url: str = "", *, base_config: dict | None = None) -> dict:
    source = (ROOT / "mihomo/overrides/flclash-mini-academic.ready.js").read_text()
    source = source.replace('const HOME_SUB_URL = "";', f"const HOME_SUB_URL = {json.dumps(home_url)};")
    config = {**(base_config or {}), "proxies": [{"name": name} for name in names]}
    result = subprocess.run(
        ["node", "-e", """
const fs = require('node:fs');
const vm = require('node:vm');
const { source, config } = JSON.parse(fs.readFileSync(0, 'utf8'));
const result = vm.runInNewContext(source + '\\nmain(config)', { config }, { timeout: 1000 });
process.stdout.write(JSON.stringify(result));
"""],
        input=json.dumps({"source": source, "config": config}),
        text=True,
        capture_output=True,
        check=True,
        timeout=10,
    )
    return json.loads(result.stdout)


class ResidentialExitTests(unittest.TestCase):
    def test_mihomo_dns_policy_has_no_single_site_proxy_hacks(self) -> None:
        config = mihomo_config([])
        policy_keys = set(config["dns"]["nameserver-policy"])
        self.assertEqual(policy_keys, {"+.edu.cn", "+.lan", "+.home.arpa", "geosite:cn"})

    def test_mihomo_fake_ip_exceptions_always_use_blacklist_mode(self) -> None:
        for inherited_mode in (None, "whitelist", "rule"):
            with self.subTest(inherited_mode=inherited_mode):
                dns = {} if inherited_mode is None else {"fake-ip-filter-mode": inherited_mode}
                config = mihomo_config([], base_config={"dns": dns})
                self.assertEqual(config["dns"]["fake-ip-filter-mode"], "blacklist")
                self.assertIn("+.edu.cn", config["dns"]["fake-ip-filter"])
                self.assertIn("+.lan", config["dns"]["fake-ip-filter"])

    def test_mihomo_inline_home_rejects_hk_promotions_and_information(self) -> None:
        config = mihomo_config(BLOCKED_HOME_NAMES + SAFE_HOME_NAMES + ["普通美国节点"])
        groups = {g["name"]: g for g in config["proxy-groups"]}
        expected_inline = [n for n in SAFE_HOME_NAMES if re.search(r"家宽|住宅|原生|\bisp\b|residential", n, re.I)]
        self.assertEqual(groups["家宽"]["proxies"][:len(expected_inline)], expected_inline)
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
        self.assertEqual(home["empty-fallback"], "REJECT")
        self.assertEqual(config["proxy-providers"]["Home"]["url"], "https://example.com/home-subscription")
        self.assertEqual(groups["AI"]["proxies"][0], "家宽")
        excluded = re.compile(home["exclude-filter"])
        for name in BLOCKED_HOME_NAMES:
            with self.subTest(blocked=name):
                self.assertIsNotNone(excluded.search("Home｜" + name))
        for name in SAFE_HOME_NAMES + ["US Clean"]:
            with self.subTest(allowed=name):
                self.assertIsNone(excluded.search("Home｜" + name))

    def test_mihomo_without_home_uses_present_regions_or_reject_without_cycle(self) -> None:
        cases = (
            ([], ["REJECT"]),
            (["香港01", "HK Residential"], ["REJECT"]),
            (LONG_TAIL_NAMES, ["REJECT"]),
            (INFO_NOISE_NAMES + ["US01 剩余流量", "SG 官网"], ["REJECT"]),
            (["HK01", "SG01", "KR02"], ["新加坡", "韩国"]),
            (["TW02", "KR02", "SG01", "JP01", "US01"], ["美国", "日本", "新加坡", "台湾", "韩国"]),
            (BLOCKED_HOME_NAMES + ["普通美国节点"], ["美国", "日本"]),
        )
        for names, expected in cases:
            with self.subTest(names=names, expected=expected):
                config = mihomo_config(names)
                groups = {g["name"]: g for g in config["proxy-groups"]}
                self.assertEqual(len(groups), 14)
                self.assertTrue(groups["家宽"]["hidden"])
                self.assertEqual(groups["家宽"]["proxies"], expected)
                self.assertEqual(groups["AI"]["proxies"], expected)
                self.assertNotIn("家宽", groups["AI"]["proxies"])
                self.assertNotIn("proxy-providers", config)

                def visit(name: str, ancestors: set[str]) -> None:
                    self.assertNotIn(name, ancestors, f"policy group cycle through {name}")
                    for child in groups[name].get("proxies", []):
                        if child in groups:
                            visit(child, ancestors | {name})

                for name in groups:
                    visit(name, set())

    def test_mihomo_static_candidates_follow_region_filters(self) -> None:
        for node in ("臺北 BGP", "广日专线", "UnitedStates", "春川 ARM", "獅城 02", "美国01 到期"):
            with self.subTest(node=node):
                config = mihomo_config([node])
                groups = {g["name"]: g for g in config["proxy-groups"]}
                expected = [
                    name for name in ("美国", "日本", "新加坡", "台湾", "韩国")
                    if re.search(groups[name]["filter"], node)
                    and not re.search(groups[name]["exclude-filter"], node)
                ] or ["REJECT"]
                self.assertEqual(groups["AI"]["proxies"], expected)
                self.assertEqual(groups["家宽"]["proxies"], expected)

    def test_mihomo_inline_home_only_adds_configured_region_alternatives(self) -> None:
        config = mihomo_config(["SG Residential", "JP01", "香港01"])
        groups = {g["name"]: g for g in config["proxy-groups"]}
        self.assertEqual(groups["家宽"]["proxies"], ["SG Residential", "日本", "新加坡"])
        self.assertEqual(groups["AI"]["proxies"], ["家宽", "日本", "新加坡"])

    def test_mihomo_dynamic_home_and_sensitive_empty_regions_reject(self) -> None:
        for home_url in ("", "https://example.com/home-subscription"):
            with self.subTest(home_url=home_url):
                config = mihomo_config([], home_url)
                groups = {g["name"]: g for g in config["proxy-groups"]}
                for region in ("美国", "日本", "新加坡", "台湾", "韩国"):
                    self.assertEqual(groups[region]["empty-fallback"], "REJECT")
                    self.assertTrue(groups[region]["include-all-proxies"])
                    self.assertNotIn("include-all-providers", groups[region])
                    self.assertNotIn("use", groups[region])
                if home_url:
                    self.assertEqual(groups["家宽"]["use"], ["Home"])
                    self.assertEqual(groups["家宽"]["empty-fallback"], "REJECT")
                    self.assertNotIn("proxies", groups["家宽"])
                    self.assertEqual(groups["AI"]["proxies"], ["家宽"])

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

    def test_all_four_clients_classify_eight_underlying_groups_identically(self) -> None:
        mihomo = mihomo_config([])
        mihomo_groups = {g["name"]: g for g in mihomo["proxy-groups"]}

        def mihomo_matcher(group_name: str):
            grp = mihomo_groups[group_name]
            inc = re.compile(grp["filter"]) if "filter" in grp else None
            exc = re.compile(grp["exclude-filter"]) if "exclude-filter" in grp else None
            return lambda s: (inc is None or bool(inc.search(s))) and (exc is None or not exc.search(s))

        surge_lines = (ROOT / "surge/profile.example.conf").read_text(encoding="utf-8").splitlines()
        qx_lines = (ROOT / "quantumult-x/profile/QuantumultX.conf").read_text(encoding="utf-8").splitlines()
        loon_lines = (ROOT / "loon/profile.example.conf").read_text(encoding="utf-8").splitlines()

        loon_filter_map = {
            "自动选择": "主力自动筛选",
            "香港": "香港筛选",
            "台湾": "台湾筛选",
            "日本": "日本筛选",
            "新加坡": "新加坡筛选",
            "美国": "美国筛选",
            "韩国": "韩国筛选",
            "冷门节点": "冷门筛选",
        }
        group_names = list(loon_filter_map)
        matchers: dict[str, dict[str, object]] = {"mihomo": {}, "surge": {}, "quantumult-x": {}, "loon": {}}
        for gname in group_names:
            matchers["mihomo"][gname] = mihomo_matcher(gname)
            s_line = next(l for l in surge_lines if l.startswith(f"{gname} = "))
            s_pat = s_line.split("policy-regex-filter=", 1)[1].split(", include-other-group=", 1)[0]
            matchers["surge"][gname] = lambda s, r=re.compile(s_pat): bool(r.search(s))

            q_line = next(l for l in qx_lines if f"={gname}, " in l)
            q_pat = q_line.split("server-tag-regex=", 1)[1].split(", check-interval=", 1)[0].split(", img-url=", 1)[0]
            matchers["quantumult-x"][gname] = lambda s, r=re.compile(q_pat): bool(r.search(s))

            l_key = loon_filter_map[gname]
            l_line = next(l for l in loon_lines if l.startswith(f"{l_key} = "))
            l_pat = l_line.split("FilterKey = ", 1)[1]
            matchers["loon"][gname] = lambda s, r=re.compile(l_pat): bool(r.search(s))

        all_samples = [
            *((node, region) for region, nodes in REGION_MATRIX.items() for node in nodes),
            *((node, "冷门节点") for node in LONG_TAIL_NAMES),
            *((node, None) for node in INFO_NOISE_NAMES),
        ]
        for node, expected_bucket in all_samples:
            for client_name, cmap in matchers.items():
                # Quantumult X prefixes remote tags as `General｜...` when matching server-tag-regex
                candidate = f"General｜{node}" if client_name == "quantumult-x" else node
                with self.subTest(client=client_name, node=node):
                    if expected_bucket is None:
                        for gname in group_names:
                            self.assertFalse(cmap[gname](candidate), f"{node} leaked into {gname}")
                    elif expected_bucket == "冷门节点":
                        self.assertTrue(cmap["冷门节点"](candidate))
                        self.assertFalse(cmap["自动选择"](candidate))
                        for rname in REGION_MATRIX:
                            self.assertFalse(cmap[rname](candidate))
                    else:
                        self.assertTrue(cmap[expected_bucket](candidate))
                        self.assertTrue(cmap["自动选择"](candidate))
                        self.assertFalse(cmap["冷门节点"](candidate))
                        for other in REGION_MATRIX:
                            if other != expected_bucket:
                                self.assertFalse(cmap[other](candidate))


if __name__ == "__main__":
    unittest.main()
