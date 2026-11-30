# Surge 分流规则

[合并用配置模板](profile.example.conf)引用由 `proxykit` 生成的 [规则段](rulesets-surge.conf)。将两份文件放在一起并补齐 `纯净节点`、`普通节点`、`香港`、`台湾`、`日本`、`美国` 六个策略组。规则段中的公开 URL 在对应文件发布后可由 Surge 拉取。 [Surge 配置段引用](https://manual.nssurge.com/profile/format.html)

- Apple Music 直连。Apple TV、Netflix、Disney+ 和 YouTube 共用 `流媒体`，可手选普通节点或地区。Apple TV 的专项规则先于 Apple Music 和通用 Apple 规则，覆盖 `tv.applemusic.com` 这样的交叉域名。 [Apple 服务可用性](https://support.apple.com/zh-cn/118205) · [Apple TV 域名参考](https://github.com/blackmatrix7/ios_rule_script/tree/master/rule/Surge/AppleTV) · [Apple Music 域名参考](https://github.com/blackmatrix7/ios_rule_script/tree/master/rule/Surge/AppleMusic)
- 学术与通用苹果服务默认直连。AI 使用纯净池，地区与流媒体使用普通池。广告规则通过 `REJECT` 拦截。
- 机构与设备例外可放在 `[Rule]` 开头。如果本机拦截公网明文 DNS，将限制写在内置 LAN 和本机例外之后、共享规则段之前。Surge 通过共享 `China` 域名集和网段集匹配国内流量，并保留 `GEOIP,CN` 的 IP 兜底。 [Surge 规则集](https://manual.nssurge.com/rules/ruleset.html)

订阅地址、节点定义、控制器密码、机构域名、DNS 映射和 MITM CA 材料保存在本机。

## 更新规则

在 `proxykit` 的 `resources/rules/rulesets.yaml` 及其源文件中维护规则。`GlobalMedia` 管理通用流媒体域名，`AppleTV` 提前处理与苹果通用域名重叠的部分，两条都指向同一个策略组。运行下列命令生成并同步公开产物。

```sh
uv run proxykit rules build --target mihomo
uv run proxykit rules build --target surge
bash scripts/sync-assets.sh
```

## 本机订阅

在 Sub-Store 维护现有 `surge-ai` 和 `surge-general` 两个组合。纯净组合仅包含专用节点，地区、测速组和流媒体引用普通池。以下配置是本机分组示例。 [Sub-Store 组合订阅](https://sub-store-org.github.io/doc/subscription/collection) · [Surge 节点引用](https://manual.nssurge.com/policy-groups/policy-including.html)

```ini
纯净节点 = select, policy-path=https://sub.store/download/collection/surge-ai?target=Surge&noFlow=true
普通节点池 = select, hidden=true, policy-path=https://sub.store/download/collection/surge-general?target=Surge&noFlow=true
普通自动 = url-test, hidden=true, include-other-group=普通节点池
普通节点 = select, 普通自动, 香港, 台湾, 日本, 美国, include-other-group=普通节点池
```

Surge 会缓存并定期更新资源。要立即刷新，从项目目录运行 `sh surge/refresh-substore.sh "/活动配置的绝对路径.conf"`。 [Surge CLI](https://manual.nssurge.com/tools/cli.html)
