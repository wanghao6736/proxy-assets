# 跨客户端分流

每份列表只匹配域名，出口由客户端指定。不需要为了使用一条规则而导入完整配置。以下片段使用 `main` 分支的公开地址；按需选取，合并到已有同名段，不要整份覆盖本地配置。

| 规则 | 用途 | 维护位置 |
| --- | --- | --- |
| [LAN](rules/LAN.list) | 两个桌面客户端已有的局域网与共享地址规则子集 | [QuanX](../quantumult-x/rules/LAN.list) 追加窄组播范围，[Loon](../loon/rules/LAN.list) 保留 no-resolve |
| [General](../quantumult-x/rules/General.list) | 旧版兼容，两个指定后缀已并入 Streaming | [Quantumult X 补充](../quantumult-x/supplements/General.list) |
| [AcademicProxy](../surge/rules/AcademicProxy.list) | Scholar 等检索入口，排在学术直连和通用代理前 | 桌面已审核规则派生 |
| [Academic](../surge/rules/Academic.list) | 学术出版商、机构登录与文献平台，默认直连 | 桌面已审核规则派生 |
| AI | ChatGPT、Claude、Gemini、Copilot 等服务 | 从同一份已审核的 [AI 规则](../surge/rules/AI.list) 生成移动端版本，不独立维护多份源 |
| [GitHub](rules/GitHub.list) | 仓库、下载、静态内容、Pages 等；不按 `github` 关键词泛匹配 | 本目录，手动维护 |
| [PayPal](rules/PayPal.list) | 常用站点、静态资源和支付短链接 | 本目录，手动维护 |
| [Payments](rules/Payments.list) | Stripe 等境外支付，与 PayPal 表互补 | 仅生成 Quantumult X 版本 |
| [Residential](../quantumult-x/rules/Residential.list) | 境外支付及需要固定出口的站点 | 两份支付源和 [Quantumult X 补充](../quantumult-x/supplements/Residential.list) |
| [Domestic](rules/Domestic.list) | 国内支付、AI、视频域名及精确直连例外 | 共享域名和 [Quantumult X 补充](../quantumult-x/supplements/Domestic.list) |
| [Media](rules/Media.list) | Apple TV、Netflix、Vimeo 等专用域名，配合国际媒体表 | 仅生成 Quantumult X 版本 |

**顺序与范围**：希望 Copilot 走独立出口时，将 AI 放在 GitHub 前，例如 `copilot-proxy.githubusercontent.com` 同时符合两组。专项规则应先于通用代理与最终兜底。已有 AI 规则时不要重复添加。`Proxy.list` 中仍有 `github`、`paypal` 关键词，新增专项规则不会取消旧的宽匹配；要缩小覆盖面，还需调整原规则来源。以客户端实际命中记录为准。

## Quantumult X

局域网规则只订阅一份。共享表每条都要存在于已审核的 Mihomo 和 Surge LAN 中。手机保留四个名称后缀以及私网、回环、链路本地和共享地址范围，另加 [224.0.0.0/24](../quantumult-x/supplements/LAN.list)，不继承桌面的整个组播和保留地址范围。家庭网络专用后缀 `home.arpa` 的用途见 [RFC 8375](https://www.rfc-editor.org/rfc/rfc8375.html)。使用本地 DNS 解析内网名称。

推荐使用 [14 份订阅示例与来源说明](../quantumult-x/rules/README.md)。LAN 和 ChinaServices 各自绑定直连，Streaming 绑定流媒体。ChinaServices 内的公网网段仅供该客户端直连，不属于 LAN。Quantumult X 的 IP 规则无法直接继承桌面的 `no-resolve`，构建预览默认停用含 IP 的资源。启用前核对本机 DNS 行为。迁移本地例外时先验证新缓存和插入顺序，检查日志的实际来源及出口，再去掉已替代的条目。保留本机的域名、地区和最终兜底。

使用 `quantumult-x/rules/` 里的原生三列列表，不需要资源解析器。`force-policy=proxy` 绑定内置代理；可分别换成本机已有策略组。保留原订阅时，建议把补充表放在同类专项资源后、通用代理前。涉及同一匹配的规则应使用相同目标，检查请求记录后再决定是否收窄。

```ini
[filter_remote]
https://cdn.jsdelivr.net/gh/wanghao6736/proxy-assets@main/quantumult-x/rules/AI.list, tag=AI, force-policy=proxy, update-interval=86400, opt-parser=false, enabled=true
https://cdn.jsdelivr.net/gh/wanghao6736/proxy-assets@main/quantumult-x/rules/GitHub.list, tag=GitHub, force-policy=proxy, update-interval=86400, opt-parser=false, enabled=true
https://cdn.jsdelivr.net/gh/wanghao6736/proxy-assets@main/quantumult-x/rules/Residential.list, tag=Residential, force-policy=proxy, update-interval=86400, opt-parser=false, enabled=true
```

新接入学术分流时，启用 [AcademicProxy](../quantumult-x/rules/AcademicProxy.list) 和 [Academic](../quantumult-x/rules/Academic.list) 的原生表，移除旧的同用途 Surge 转换引用。其他客户端可使用对应目录里的同名文件。Scholar 检索与出版商全文分开选出口，直连本身不提供机构授权。

[Residential](../quantumult-x/rules/Residential.list) 按顺序合并 PayPal、Payments 和客户端补充，重复项保留首次出现的位置。需要固定出口时，把上例的 `force-policy` 指向相应策略。原 PayPal 和 [Payments](../quantumult-x/rules/Payments.list) 地址继续可用。确认合并表已加载后，停用该设备的两份单独引用。AI 仍可独立绑定。

[ChinaServices](../quantumult-x/rules/ChinaServices.list) 含客户端精确直连例外，应先于广告资源并检查实际命中。[Streaming](../quantumult-x/rules/Streaming.list) 合并了旧 General、Media、Spotify 和国际媒体，不再叠加这些单项订阅。境外支付和 Apple TV 例外排在通用 Apple 规则前。只订阅 `rules/` 下的成品，`supplements/` 仅用作构建输入。

**域名依据**  [V2Fly Google DeepMind](https://github.com/v2fly/domain-list-community/blob/master/data/google-deepmind)、[Scholar](https://github.com/v2fly/domain-list-community/blob/master/data/google-scholar)、[Elsevier](https://github.com/v2fly/domain-list-community/blob/master/data/elsevier) 等数据经筛选转换，见 [MIT 许可](LICENSE.v2fly)。[Gemini iOS WebChannel](https://github.com/MetaCubeX/meta-rules-dat/issues/170) 与普通接口使用并列域名。[OpenAI 网络说明](https://help.openai.com/en/articles/9247338-network-recommendations-for-chatgpt-errors-on-web-and-apps) 中的第三方通用服务需另行判断，避免将全部 Google API、登录入口或 CDN 指向 AI 出口。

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

将 `policy=PROXY` 换成本机实际策略。下方引用为 Loon 生成的无策略列版本。

```ini
[Remote Rule]
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/loon/rules/AI.list, policy=PROXY, tag=PA-AI, enabled=true
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/loon/rules/GitHub.list, policy=PROXY, tag=PA-GitHub, enabled=true
https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/loon/rules/PayPal.list, policy=PROXY, tag=PA-PayPal, enabled=true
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
