# proxy-assets

面向 **Mihomo（Clash Meta）、Surge、Quantumult X 和 Loon** 的分流规则、配置模板与共享重写资源。

分流以开源上游和自定义补丁为输入，统一业务分类后生成四端规则与策略绑定片段。重写遵循**上游优先、按需接管**，自维护逻辑由三端共用。

## 客户端接入

| 客户端 | 配置入口 |
| --- | --- |
| Mihomo / FlClash | [配置覆写脚本](mihomo/overrides/flclash-mini-academic.ready.js)；Mihomo 内核要求 1.19.27+ |
| Surge | [配置模板](surge/profile.example.conf) |
| Quantumult X | [配置模板](quantumult-x/profile/QuantumultX.conf) |
| Loon | [配置模板](loon/profile.example.conf) |

分流产物位于独立的 [`rules` 分支](https://github.com/wanghao6736/proxy-assets/tree/rules)，由 GitHub Actions 每日北京时间 07:00 及相关变更触发构建发布。重写按模块清单构建，手动发布到独立的 `rewrites` 分支；准备命令和资源索引见 [rewrites](rewrites/README.md)。

## 分流优先级

`LAN → AdBlock → Academic → AI → Residential → Streaming → Apple → Telegram → Proxy → China`

国内 IP 与最终兜底由客户端配置管理。各规则集边界、策略映射和客户端差异见 [分流维护文档](docs/rules-maintenance.md)。

## 目录

```text
inputs/                         # 上游来源、分类与共享/客户端补丁
rulebuild/                      # 四端分流编译器
tests/                          # 分流与客户端模板测试
rewrites/                       # 共用 JS、原生配置与产物准备
mihomo/ surge/ quantumult-x/ loon/ # 客户端模板及历史资源
icons/                          # 共用图标
docs/                           # 维护规范、使用细节与验收记录
.github/workflows/              # 分流构建发布流程
```

## 开发与维护

分流需要 Python 3.11+；重写默认只需 Node.js 22，以 Quantumult X 产物及实机验收为主。Surge CLI 为可选的额外检查（`node rewrites/build.mjs --check-surge`）。在仓库根目录执行：

```sh
python3 -m pip install -e .
python3 -m rulebuild check --inputs-dir inputs
python3 -m unittest discover -s tests -v
node rewrites/build.mjs
```

- [分流维护](docs/rules-maintenance.md)：修改来源与补丁、构建、模板同步及发布检查。
- [重写入口](rewrites/README.md)：本地测试包、远程发布候选包和详细规范。
- [AGENTS](AGENTS.md)：自动化协作时的执行约束。

本地构建不会更新已导入的客户端配置；重写产物准备也不会自动发布。

## 许可证

自有内容采用 [GPL-3.0](LICENSE)，第三方内容保留原作者声明及各自许可。
