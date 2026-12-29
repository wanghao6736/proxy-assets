/**
 * FlClash / mihomo 覆写脚本 —— 10 集统一分流（学术 / AI / 家宽 / 流媒体 / TG）
 *
 * 分组名与 inputs/manifest.yaml 中 clients.mihomo.policies 严格对齐。
 * 文末 rule-providers 与 rules 段由 `rulebuild build` 生成的 dist/mihomo/rulesets-mihomo.js 同步。
 */

function main(config) {
  const REGIONS = [
    { name: "🇭🇰 香港", filter: "(?i)🇭🇰|港|\\bhk\\b|hongkong|hong kong" },
    { name: "🏝 台湾", filter: "(?i)🇹🇼|台|\\btw\\b|taiwan" },
    { name: "🇸🇬 新加坡", filter: "(?i)🇸🇬|新加坡|坡|狮城|\\bsg\\b|singapore" },
    { name: "🇯🇵 日本", filter: "(?i)🇯🇵|日本|川日|东京|大阪|\\bjp\\b|japan" },
    { name: "🇺🇸 美国", filter: "(?i)🇺🇸|美|\\bus\\b|\\busa\\b|united states|洛杉矶|圣何塞|西雅图|芝加哥" },
    { name: "🇰🇷 韩国", filter: "(?i)🇰🇷|韩|\\bkr\\b|korea|首尔" },
  ];

  const REGION_NAMES = REGIONS.map((r) => r.name);
  const NO_HK_REGIONS = REGION_NAMES.filter((n) => !n.includes("香港"));
  const MAIN_REGION_FILTER = `(?i)${REGIONS.map((r) => r.filter.replace(/^\(\?i\)/, "")).join("|")}`;
  const uniq = (names) => [...new Set(names)];

  config["proxy-groups"] = [
    {
      name: "节点选择",
      type: "select",
      proxies: uniq(["⚡ 自动选择", ...REGION_NAMES, "🌐 冷门节点", "DIRECT"]),
    },
    {
      name: "⚡ 自动选择",
      type: "url-test",
      "include-all": true,
      filter: MAIN_REGION_FILTER,
      interval: 300,
      tolerance: 50,
    },
    {
      name: "🎓 学术直连",
      type: "select",
      proxies: uniq(["DIRECT", "节点选择", ...REGION_NAMES]),
    },
    {
      name: "🤖 AI服务",
      type: "select",
      proxies: uniq(["节点选择", "🇺🇸 美国", "🇯🇵 日本", "🇸🇬 新加坡", ...NO_HK_REGIONS]),
    },
    {
      name: "🏠 家宽服务",
      type: "select",
      proxies: uniq(["节点选择", "🇺🇸 美国", "🇯🇵 日本", "🇸🇬 新加坡", ...REGION_NAMES]),
    },
    {
      name: "🎬 国外媒体",
      type: "select",
      proxies: uniq(["节点选择", "🇭🇰 香港", "🏝 台湾", "🇯🇵 日本", "🇺🇸 美国", ...REGION_NAMES]),
    },
    {
      name: "🍎 苹果服务",
      type: "select",
      proxies: uniq(["DIRECT", "节点选择", ...REGION_NAMES]),
    },
    {
      name: "✈️ Telegram",
      type: "select",
      proxies: uniq(["节点选择", "🇸🇬 新加坡", "🇭🇰 香港", ...REGION_NAMES]),
    },
    {
      name: "🛑 广告拦截",
      type: "select",
      proxies: ["REJECT", "DIRECT"],
    },
    {
      name: "🐟 漏网之鱼",
      type: "select",
      proxies: uniq(["节点选择", "DIRECT", ...REGION_NAMES]),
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
      name: "🌐 冷门节点",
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
      "+.edu.cn": ["dhcp://en0"],
      "+.lan": ["dhcp://en0"],
      "+.home.arpa": ["dhcp://en0"],
      "+.ts.net": ["100.100.100.100"],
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
    "RULE-SET,AdBlock,🛑 广告拦截",
    "RULE-SET,Academic,🎓 学术直连",
    "RULE-SET,AI,🤖 AI服务",
    "RULE-SET,Residential,🏠 家宽服务",
    "RULE-SET,Streaming,🎬 国外媒体",
    "RULE-SET,Apple,🍎 苹果服务",
    "RULE-SET,Telegram,✈️ Telegram,no-resolve",
    "RULE-SET,Proxy,节点选择",
    "RULE-SET,China,DIRECT",
    "GEOSITE,CN,DIRECT",
    "GEOIP,CN,DIRECT,no-resolve",
    "MATCH,🐟 漏网之鱼"
  ];
  return config;
}
