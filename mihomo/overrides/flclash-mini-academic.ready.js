/**
 * FlClash / mihomo 覆写脚本 —— 10 集统一分流（学术 / AI / 家宽 / 流媒体 / TG）
 *
 * 14 个策略组（6 业务组 + 8 底层组）与 Quantumult X / Surge / inputs/manifest.yaml 100% 对齐。
 * 文末 rule-providers 与 rules 段由 `rulebuild build` 生成的 dist/mihomo/rulesets-mihomo.js 同步。
 */

function main(config) {
  const REGIONS = [
    { name: "香港", filter: "(?i)🇭🇰|港|\\bhk\\b|hongkong|hong kong" },
    { name: "台湾", filter: "(?i)🇹🇼|台|\\btw\\b|taiwan" },
    { name: "新加坡", filter: "(?i)🇸🇬|新加坡|坡|狮城|\\bsg\\b|singapore" },
    { name: "日本", filter: "(?i)🇯🇵|日本|川日|东京|大阪|\\bjp\\b|japan" },
    { name: "美国", filter: "(?i)🇺🇸|美|\\bus\\b|\\busa\\b|united states|洛杉矶|圣何塞|西雅图|芝加哥" },
    { name: "韩国", filter: "(?i)🇰🇷|韩|\\bkr\\b|korea|首尔" },
  ];

  const REGION_NAMES = REGIONS.map((r) => r.name);
  const NO_HK_REGIONS = REGION_NAMES.filter((n) => n !== "香港");
  const MAIN_REGION_FILTER = `(?i)${REGIONS.map((r) => r.filter.replace(/^\(\?i\)/, "")).join("|")}`;
  const uniq = (names) => [...new Set(names)];

  config["proxy-groups"] = [
    // ======= 6 个统一业务分流策略组 =======
    {
      name: "通用",
      type: "select",
      proxies: uniq(["自动选择", "香港", "新加坡", "日本", "台湾", "美国", "韩国", "冷门节点", "DIRECT"]),
    },
    {
      name: "流媒体",
      type: "select",
      proxies: uniq(["通用", "台湾", "香港", "日本", "新加坡", "美国", "韩国"]),
    },
    {
      name: "家宽",
      type: "select",
      proxies: uniq(["通用", "美国", "日本", "新加坡", ...REGION_NAMES]),
    },
    {
      name: "AI",
      type: "select",
      proxies: uniq(["家宽", "美国", "日本", "新加坡", ...NO_HK_REGIONS]),
    },
    {
      name: "Telegram",
      type: "select",
      proxies: uniq(["通用", "新加坡", "香港", ...REGION_NAMES]),
    },
    {
      name: "学术",
      type: "select",
      proxies: uniq(["DIRECT", "通用", ...REGION_NAMES]),
    },

    // ======= 8 个统一底层测速与长尾组 =======
    {
      name: "自动选择",
      type: "url-test",
      "include-all": true,
      filter: MAIN_REGION_FILTER,
      interval: 300,
      tolerance: 50,
    },
    ...REGIONS.map((r) => ({
      name: r.name,
      type: "url-test",
      "include-all": true,
      filter: r.filter,
      interval: 300,
      tolerance: 50,
    })),
    {
      name: "冷门节点",
      type: "select",
      "include-all": true,
      "exclude-filter": MAIN_REGION_FILTER,
    },
  ];

  config["dns"] = {
    ...(config["dns"] || {}),
    enable: true,
    "prefer-h3": true,
    "enhanced-mode": "fake-ip",
    "fake-ip-range": "198.18.0.1/16",
    "fake-ip-filter": [
      "+.lan",
      "+.local",
      "+.home.arpa",
      "+.ts.net",
      "+.tailscale.com",
      "+.tailscale.io",
      "+.example.com",
      "+.edu.cn",
      "+.msftconnecttest.com",
      "+.msftncsi.com",
      "time.*.com",
      "time.*.apple.com",
      "+.pool.ntp.org",
      "+.stun.*.*",
      "+.stun.*.*.*",
    ],
    "default-nameserver": ["223.5.5.5", "119.29.29.29"],
    nameserver: ["https://doh.pub/dns-query"],
    fallback: ["https://cloudflare-dns.com/dns-query"],
    "fallback-filter": {
      geoip: true,
      "geoip-code": "CN",
      geosite: ["gfw"],
      ipcidr: [],
      domain: null,
    },
    "nameserver-policy": {
      // 跨平台免配置竞速容错：macOS Wi-Fi (en0) 优先拿校园网/路由器 DHCP DNS，
      // Windows / Linux / Android / 有线口或无 DHCP 环境自动零延迟回退至 system 与加密 DoH
      "+.edu.cn": ["dhcp://en0", "system", "https://doh.pub/dns-query"],
      "+.lan": ["dhcp://en0", "system"],
      "+.home.arpa": ["dhcp://en0", "system"],
      "geosite:cn": ["https://doh.pub/dns-query"],
    },
    "direct-nameserver": ["https://doh.pub/dns-query"],
    "direct-nameserver-follow-policy": true,
    "proxy-server-nameserver": ["https://doh.pub/dns-query"],
  };

  config["rule-providers"] = {
    "LAN": { type: "http", behavior: "classical", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/LAN.list", path: "LAN.list", interval: 86400 },
    "AdBlock": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/AdBlock.list", path: "AdBlock.list", interval: 86400 },
    "Academic": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/Academic.list", path: "Academic.list", interval: 86400 },
    "AI": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/AI.list", path: "AI.list", interval: 86400 },
    "Residential": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/Residential.list", path: "Residential.list", interval: 86400 },
    "Streaming": { type: "http", behavior: "classical", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/Streaming.list", path: "Streaming.list", interval: 86400 },
    "Apple": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/Apple.list", path: "Apple.list", interval: 86400 },
    "Telegram": { type: "http", behavior: "classical", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/Telegram.list", path: "Telegram.list", interval: 86400 },
    "Proxy": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/Proxy.list", path: "Proxy.list", interval: 86400 },
    "China": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/China.list", path: "China.list", interval: 86400 },
  };
  config["rules"] = [
    "RULE-SET,LAN,DIRECT,no-resolve",
    "RULE-SET,AdBlock,REJECT",
    "RULE-SET,Academic,学术",
    "RULE-SET,AI,AI",
    "RULE-SET,Residential,家宽",
    "RULE-SET,Streaming,流媒体",
    "RULE-SET,Apple,DIRECT",
    "RULE-SET,Telegram,Telegram,no-resolve",
    "RULE-SET,Proxy,通用",
    "RULE-SET,China,DIRECT",
    "GEOSITE,CN,DIRECT",
    "GEOIP,CN,DIRECT,no-resolve",
    "MATCH,通用"
  ];
  return config;
}
