# 跨客户端分流

每份列表只匹配域名，出口由客户端指定。不需要为了使用一条规则而导入完整配置。以下片段使用 `main` 分支的公开地址；按需选取，合并到已有同名段，不要整份覆盖本地配置。

| 规则 | 用途 | 维护位置 |
| --- | --- | --- |
| AI | ChatGPT、Claude、Gemini、Copilot 等服务 | 复用 `proxykit` 生成的 [Surge](../surge/rules/AI.list) / [Mihomo](../mihomo/rules/AI.list) 产物，不另建一份 AI 列表 |
| [GitHub](rules/GitHub.list) | 仓库、下载、静态内容、Pages 等；不按 `github` 关键词泛匹配 | 本目录，手动维护 |
| [PayPal](rules/PayPal.list) | 常用站点、静态资源和支付短链接 | 本目录，手动维护 |

**顺序与范围**：希望 Copilot 走独立出口时，将 AI 放在 GitHub 前，例如 `copilot-proxy.githubusercontent.com` 同时符合两组。专项规则应先于通用代理与最终兜底。已有 AI 规则时不要重复添加。`Proxy.list` 中仍有 `github`、`paypal` 关键词，新增专项规则不会取消旧的宽匹配；要缩小覆盖面，还需调整原规则来源。以客户端实际命中记录为准。

## Quantumult X

需要支持 `DOMAIN` / `DOMAIN-SUFFIX` 转换的资源解析器，例如 [KOP-XIAO](https://github.com/KOP-XIAO/QuantumultX)。`opt-parser=true` 启用转换，`force-policy=proxy` 绑定内置代理；可分别换成本机已有策略组。这里不是 QX 三列原生列表。

```ini
[filter_remote]
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/surge/rules/AI.list, tag=PA-AI, force-policy=proxy, update-interval=86400, opt-parser=true, enabled=true
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/shared/rules/GitHub.list, tag=PA-GitHub, force-policy=proxy, update-interval=86400, opt-parser=true, enabled=true
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/shared/rules/PayPal.list, tag=PA-PayPal, force-policy=proxy, update-interval=86400, opt-parser=true, enabled=true
```

## Mihomo / Clash Meta

以下示例要求内核支持 `classical` 文本规则集。将 `PROXY` 替换为已有策略组，按需插入 `rules` 对应位置，不要重复定义顶层键。

```yaml
rule-providers:
  pa-ai:
    type: http
    behavior: classical
    format: text
    path: ./ruleset/pa-ai.list
    url: https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/mihomo/rules/AI.list
    interval: 86400
  pa-github:
    type: http
    behavior: classical
    format: text
    path: ./ruleset/pa-github.list
    url: https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/shared/rules/GitHub.list
    interval: 86400
  pa-paypal:
    type: http
    behavior: classical
    format: text
    path: ./ruleset/pa-paypal.list
    url: https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/shared/rules/PayPal.list
    interval: 86400
rules:
  - RULE-SET,pa-ai,PROXY
  - RULE-SET,pa-github,PROXY
  - RULE-SET,pa-paypal,PROXY
```

## Loon

将 `policy=PROXY` 换成本机实际策略。

```ini
[Remote Rule]
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/surge/rules/AI.list, policy=PROXY, tag=PA-AI, enabled=true
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/shared/rules/GitHub.list, policy=PROXY, tag=PA-GitHub, enabled=true
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/shared/rules/PayPal.list, policy=PROXY, tag=PA-PayPal, enabled=true
```

## Surge

已引入 [Surge 规则段](../surge/rulesets-surge.conf) 时，保留原 AI 条目，在通用代理前按需插入后两条。把 `PROXY` 替换成已有策略。

```ini
[Rule]
RULE-SET,https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/surge/rules/AI.list,PROXY
RULE-SET,https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/shared/rules/GitHub.list,PROXY
RULE-SET,https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/shared/rules/PayPal.list,PROXY
```

## 更新和排查

- 先备份，刷新单条资源，核对规则数和实际命中。AI 列表并不等价于所有第三方 AI 合集，迁移时验证登录、上传和常用服务。
- `shared/rules/` 仅使用 `DOMAIN,完整主机名` 和 `DOMAIN-SUFFIX,域名`，不要写策略、订阅网址或凭据。修改合入后，使用相同链接刷新即可；需要固定版本时，可将 URL 的 `main` 替换为已验证的完整提交号。
- 参考：[QX 配置](https://github.com/crossutility/Quantumult-X/blob/master/sample.conf) · [Mihomo 规则集合](https://wiki.metacubex.one/config/rule-providers/) · [Loon 示例](https://nsloon.app/docs/Loon/config-example) · [Surge 规则集](https://manual.nssurge.com/rules/ruleset.html)
