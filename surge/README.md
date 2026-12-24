# Surge 分流规则

[合并用配置模板](profile.example.conf)引用由 `proxykit` 生成的 [规则段](rulesets-surge.conf)。将两份文件放在一起并补齐 `纯净节点`、`普通节点`、`香港`、`台湾`、`日本`、`美国` 六个策略组。规则段中的公开 URL 在对应文件发布后可由 Surge 拉取。 [Surge 配置段引用](https://manual.nssurge.com/profile/format.html)

- Apple Music 直连。Apple TV、Netflix、Disney+ 和 YouTube 共用 `流媒体`，可手选普通节点或地区。Apple TV 的专项规则先于 Apple Music 和通用 Apple 规则，覆盖 `tv.applemusic.com` 这样的交叉域名。 [Apple 服务可用性](https://support.apple.com/zh-cn/118205) · [Apple TV 域名参考](https://github.com/blackmatrix7/ios_rule_script/tree/master/rule/Surge/AppleTV) · [Apple Music 域名参考](https://github.com/blackmatrix7/ios_rule_script/tree/master/rule/Surge/AppleMusic)
- 学术与通用苹果服务默认直连。AI 使用纯净池，地区与流媒体使用普通池。广告规则通过 `REJECT` 拦截。
- 模板通过共享 `LAN` 匹配局域网地址及 `.local`、`.lan`、`.home.arpa`。机构与设备例外可放在 `[Rule]` 开头。本机若拦截公网明文 DNS，须让局域网 DNS 与本机例外先通过。Surge 通过共享 `China` 域名集和网段集匹配国内流量，并保留 `GEOIP,CN` 的 IP 兜底。 [Surge 规则集](https://manual.nssurge.com/rules/ruleset.html)

订阅地址、节点定义、控制器密码、机构域名、DNS 映射和 MITM CA 材料保存在本机。

## 更新规则

在 `proxykit` 的 `resources/rules/rulesets.yaml` 及其源文件中维护规则。`AI` 是唯一的 AI 入口，开发域名并入 `Proxy`。`GlobalMedia` 和优先匹配的 `AppleTV` 共用流媒体策略。

`China` 已覆盖迁移时 `domestic-extra` 的域名后缀，相关网段已由 `ChinaCIDR` 覆盖。域名补充来自公开的 GeoSite CN 数据。 [MetaCubeX GeoSite 数据](https://github.com/MetaCubeX/meta-rules-dat)

切换现有配置前，备份本机 `[Rule]` 段，并确认新版的 12 个规则集都可下载。保留本机机构、设备与服务例外，以新版规则段取代旧的共享规则引用。清理已由共享 `LAN` 覆盖的通用 LAN 条目，以及 `domestic-extra` 引用。有本机 TCP 53 拦截时，将这条规则放在共享 `LAN` 之后、其余共享规则之前，局域网 DNS 会先命中直连。

新版规则段引用 12 份规则集。旧版 `AIGC`、`AIExtra` 和 `Dev` 下载地址暂时保留，供尚未更新规则段的客户端继续拉取。

运行下列命令生成并同步公开产物。

```sh
uv run proxykit rules build --target mihomo --target surge
cp overrides/flclash-mini-academic.js dist/overrides/flclash-mini-academic.ready.js
uv run proxykit rules apply dist/overrides/flclash-mini-academic.ready.js --yes
bash scripts/sync-assets.sh
```

## 本机订阅

在 Sub-Store 维护现有 `surge-ai` 和 `surge-general` 两个组合。纯净组合仅包含专用节点，地区、测速组和流媒体引用普通池。以下配置是本机分组示例。 [Sub-Store 组合订阅](https://sub-store-org.github.io/doc/subscription/collection) · [Surge 节点引用](https://manual.nssurge.com/policy-groups/policy-including.html)

```ini
纯净节点 = select, REJECT, policy-path=https://sub.store/download/collection/surge-ai?target=Surge&noFlow=true
普通节点池 = select, hidden=true, policy-path=https://sub.store/download/collection/surge-general?target=Surge&noFlow=true
普通自动 = smart, hidden=true, include-other-group=普通节点池
普通节点 = select, 普通自动, 香港, 台湾, 日本, 美国, include-other-group=普通节点池
```

平时将 `普通节点` 选到 `普通自动`，Smart 会在普通池内择优。地区组有多条线路时，可用 `url-test` 在同一地区内自动选线。为 `纯净节点` 手选已验过的出口，`REJECT` 为该组提供空池保护。Smart 组没有任何成员时，Surge 可能回落到直连。 [Smart 策略组](https://manual.nssurge.com/policy-groups/smart.html) · [策略组行为](https://manual.nssurge.com/policy-groups/overview.html)

Surge 会缓存并定期更新资源。要立即刷新，从项目目录运行 `sh surge/refresh-substore.sh "/活动配置的绝对路径.conf"`。 [Surge CLI](https://manual.nssurge.com/tools/cli.html)
