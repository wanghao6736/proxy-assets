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
