/**
 * FlClash / mihomo 覆写脚本 —— 10 集统一分流（学术 / AI / 家宽 / 流媒体 / TG）
 *
 * 14 个策略组（6 业务组 + 8 底层组）与 Surge / Quantumult X / Loon / inputs/manifest.yaml 100% 对齐。
 * 文末绑定段由 `rulebuild sync-templates` 从四端构建产物同步，CI 检查是否一致。
 */

// 可选：填入独立的家宽/纯净专线订阅 URL（原生支持 Clash YAML 或 VLESS/VMess/SS/Trojan Base64 通用订阅）。
// 公开仓库保持留空 ""（无合格家宽时隐藏「家宽」，AI/支付各自列出已配置的非港地区，无候选则拒绝）；
// 本机 FlClash 脚本中填入后自动启用「主订阅 + 家宽专线」双订阅物理隔离。
const HOME_SUB_URL = "";

function main(config) {
  const INFO_FILTER_BODY = "剩余|流量|到期|续费|应急|官网|套餐|重置|网址|失联";
  const INFO_FILTER = `(?i)${INFO_FILTER_BODY}`;
  const INFO_FILTER_RE = new RegExp(INFO_FILTER_BODY, "i");
  const RESIDENTIAL_RE = /家宽|住宅|原生|\bisp\b|residential/i;
  const HK_FILTER_BODY = "🇭🇰|港|(?<![a-z])hk(?![a-z])|hong[ ]?kong";
  const HOME_EXCLUDE_BODY = `${HK_FILTER_BODY}|福利|体验|试用|${INFO_FILTER_BODY}`;
  const HOME_EXCLUDE_RE = new RegExp(HOME_EXCLUDE_BODY, "i");

  const REGIONS = [
    { name: "香港", code: "hk", terms: "🇭🇰|港|hong[ ]?kong" },
    { name: "台湾", code: "tw", terms: "🇹🇼|[台臺][湾灣北]|taiwan" },
    { name: "新加坡", code: "sg", terms: "🇸🇬|新加坡|[狮獅]城|singapore" },
    { name: "日本", code: "jp", terms: "🇯🇵|日本|[沪广深川]日|[东東]京|大阪|japan" },
    { name: "美国", code: "usa?", terms: "🇺🇸|美[国國]|洛杉[矶磯]|圣何塞|西雅[图圖]|芝加哥|united[ ]?states" },
    { name: "韩国", code: "kr", terms: "🇰🇷|[韩韓][国國]|南[韩韓]|首[尔爾]|春川|korea|seoul" },
  ];

  const regionFilterBody = (r) => `${r.terms}|(?<![a-z])${r.code}(?![a-z])`;
  const regionFilter = (r) => `(?i)${regionFilterBody(r)}`;
  const REGION_NAMES = REGIONS.map((r) => r.name);
  const NO_HK_REGIONS = REGION_NAMES.filter((name) => name !== "香港");
  const MAIN_REGION_BODY = `${REGIONS.map((r) => r.terms).join("|")}|(?<![a-z])(?:${REGIONS.map((r) => r.code).join("|")})(?![a-z])`;
  const MAIN_REGION_FILTER = `(?i)${MAIN_REGION_BODY}`;
  const uniq = (names) => [...new Set(names)];
  const nodeNames = (config["proxies"] || [])
    .map((p) => p && p.name)
    .filter((n) => typeof n === "string");
  // 仅判断静态配置中是否有匹配节点，不代表节点在线；select 的顺序不是故障转移。
  const configuredNoHkRegions = uniq(["美国", "日本", "新加坡", ...NO_HK_REGIONS]).filter((name) => {
    const region = REGIONS.find((r) => r.name === name);
    const matchesRegion = new RegExp(regionFilterBody(region), "i");
    return nodeNames.some((n) => matchesRegion.test(n) && !INFO_FILTER_RE.test(n));
  });
  const noHomeChoices = configuredNoHkRegions.length ? configuredNoHkRegions : ["REJECT"];

  const homeUrl = HOME_SUB_URL.trim();
  if (homeUrl) {
    config["proxy-providers"] = {
      ...(config["proxy-providers"] || {}),
      Home: {
        type: "http",
        url: homeUrl,
        path: "./providers/proxies/Home.yaml",
        interval: 86400,
        override: { "additional-prefix": "Home｜" },
        "health-check": {
          enable: true,
          url: "https://www.gstatic.com/generate_204",
          interval: 600,
        },
      },
    };
  }

  const inlineHomeNodes = nodeNames
    .filter((n) => RESIDENTIAL_RE.test(n) && !HOME_EXCLUDE_RE.test(n));

  const hasDedicatedHome = Boolean(homeUrl) || inlineHomeNodes.length > 0;
  const homeGroup = homeUrl
    ? {
        name: "家宽",
        type: "select",
        use: ["Home"],
        // 排除家宽订阅中附带的香港节点、福利试用节点及流量提示信息，确保 AI/支付出口纯净
        "exclude-filter": `(?i)${HOME_EXCLUDE_BODY}`,
        "empty-fallback": "REJECT",
      }
    : inlineHomeNodes.length > 0
      ? {
          name: "家宽",
          type: "select",
          proxies: uniq([...inlineHomeNodes, ...configuredNoHkRegions]),
        }
      : {
          name: "家宽",
          type: "select",
          hidden: true,
          proxies: [...noHomeChoices],
        };

  const aiProxies = hasDedicatedHome
    ? ["家宽", ...configuredNoHkRegions]
    : [...noHomeChoices];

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
    homeGroup,
    {
      name: "AI",
      type: "select",
      proxies: aiProxies,
    },
    {
      name: "Telegram",
      type: "select",
      proxies: uniq(["新加坡", "香港", "通用", ...REGION_NAMES]),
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
      "include-all-proxies": true,
      filter: MAIN_REGION_FILTER,
      "exclude-filter": INFO_FILTER,
      interval: 300,
      tolerance: 50,
    },
    ...REGIONS.map((r) => ({
      name: r.name,
      type: "url-test",
      "include-all-proxies": true,
      filter: regionFilter(r),
      "exclude-filter": INFO_FILTER,
      ...(r.name !== "香港" ? { "empty-fallback": "REJECT" } : {}),
      interval: 300,
      tolerance: 50,
    })),
    {
      name: "冷门节点",
      type: "select",
      "include-all-proxies": true,
      "exclude-filter": `(?i)${MAIN_REGION_BODY}|${INFO_FILTER_BODY}`,
    },
  ];

  const baseDns = { ...(config["dns"] || {}) };
  delete baseDns["fallback"];
  delete baseDns["fallback-filter"];

  config["dns"] = {
    ...baseDns,
    enable: true,
    "prefer-h3": false,
    "enhanced-mode": "fake-ip",
    "fake-ip-range": "198.18.0.1/16",
    "fake-ip-filter-mode": "blacklist",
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
    nameserver: ["https://doh.pub/dns-query", "https://dns.alidns.com/dns-query"],
    "nameserver-policy": {
      // 优先走校园网/局域网网关 DNS（不与公网 DoH 并发竞速，避免公网 IP 覆盖校内 10.x 双视图地址）；
      // 非 macOS Wi-Fi 或无 DHCP 环境自动使用 system DNS
      "+.edu.cn": ["dhcp://en0", "system"],
      "+.lan": ["dhcp://en0", "system"],
      "+.home.arpa": ["dhcp://en0", "system"],
      "geosite:cn": ["https://doh.pub/dns-query", "https://dns.alidns.com/dns-query"],
    },
    "direct-nameserver": ["https://doh.pub/dns-query", "https://dns.alidns.com/dns-query"],
    "direct-nameserver-follow-policy": true,
    "proxy-server-nameserver": ["https://doh.pub/dns-query", "https://dns.alidns.com/dns-query"],
  };

  // BEGIN RULEBUILD BINDINGS
  config["rule-providers"] = {
    "LAN": { type: "http", behavior: "classical", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/classical/LAN.list", path: "classical/LAN.list", interval: 86400 },
    "AdBlock": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/domain/AdBlock.list", path: "domain/AdBlock.list", interval: 86400 },
    "Academic": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/domain/Academic.list", path: "domain/Academic.list", interval: 86400 },
    "AI": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/domain/AI.list", path: "domain/AI.list", interval: 86400 },
    "Residential": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/domain/Residential.list", path: "domain/Residential.list", interval: 86400 },
    "Streaming": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/domain/Streaming.list", path: "domain/Streaming.list", interval: 86400 },
    "Apple": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/domain/Apple.list", path: "domain/Apple.list", interval: 86400 },
    "Telegram": { type: "http", behavior: "classical", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/classical/Telegram.list", path: "classical/Telegram.list", interval: 86400 },
    "Proxy": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/domain/Proxy.list", path: "domain/Proxy.list", interval: 86400 },
    "China": { type: "http", behavior: "domain", format: "text", url: "https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/mihomo/rules/domain/China.list", path: "domain/China.list", interval: 86400 },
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
    "GEOIP,CN,DIRECT,no-resolve",
    "MATCH,通用"
  ];
  // END RULEBUILD BINDINGS
  return config;
}
