# proxy-assets

面向 Mihomo（Clash Meta）、Surge、Quantumult X 和 Loon 的公开资源仓库，提供分流规则、配置模板、覆写脚本和插件。

**[四端分流接入示例](shared/README.md)** · [AI](surge/rules/AI.list) · [GitHub](shared/rules/GitHub.list) · [PayPal](shared/rules/PayPal.list)

## 目录与维护

`proxykit` 生成并同步 Mihomo 和 Surge 规则，产物见 [MANIFEST.json](MANIFEST.json)。[QX 原生列表](quantumult-x/rules/)和 [Loon 列表](loon/rules/)由经审核的学术检索、学术直连、AI、GitHub 和 PayPal 规则派生。Quantumult X 另有支付、国内服务与流媒体等[原生分流成品和接入顺序](quantumult-x/rules/README.md)。通用域名补充源在 `shared/rules/`，生成结果请勿手工修改。修改源后需重新生成并发布，客户端刷新只获取已发布版本。策略名称、节点订阅和证书由客户端本地管理。

```
shared/         跨客户端分流示例与补充规则
mihomo/         规则集与覆写脚本
surge/          公开分流规则、配置模板与刷新工具
quantumult-x/   配置、重写、脚本、分流
loon/           插件
icons/          图标，跨内核共用
```

[Surge 配置说明与迁移进展](surge/README.md)

## 来源

部分内容取自 [ddgksf2013](https://github.com/ddgksf2013)

## API

[OpenAPI](https://github.com/Peng-YM/QuanX/tree/master/Tools/OpenAPI)@[Peng-YM](https://github.com/Peng-YM)
[Parser](https://github.com/KOP-XIAO/QuantumultX)@[KOP-XIAO](https://github.com/KOP-XIAO)
[Developer](https://github.com/crossutility/Quantumult-X)@[crossutility](https://github.com/crossutility/Quantumult-X)
