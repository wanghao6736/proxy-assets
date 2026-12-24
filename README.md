# proxy-assets

面向 Mihomo（Clash Meta）、Surge、Quantumult X 和 Loon 的公开资源仓库，提供分流规则、配置模板、覆写脚本和插件。

**[四端分流接入示例](shared/README.md)** · [AI](surge/rules/AI.list) · [GitHub](shared/rules/GitHub.list) · [PayPal](shared/rules/PayPal.list)

## 目录与维护

`proxykit` 生成并同步 Mihomo 和 Surge 规则，产物见 [MANIFEST.json](MANIFEST.json)。修改这些规则时应更新上游源文件，不要直接改生成结果。`shared/` 只维护可独立订阅的补充规则和接入说明，不复制已有 AI 规则。策略名称、节点订阅和证书由客户端本地管理。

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
