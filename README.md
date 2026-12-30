# proxy-assets

面向 **Mihomo（Clash Meta）**、**Surge**、**Quantumult X** 和 **Loon** 的统一分流规则与配置资源仓库。

分流规则采用**“开源上游为主体 + 个人分层自定义补丁 → GitHub Actions 每日自动编译发布”**架构：四端共享同一套 10 个高内聚逻辑规则集，通过编译期包含折叠与跨集前置消隐统一业务分类与策略绑定。客户端加载顺序、IP/DNS 机制、本地覆盖和实际策略选择仍需分别验证。

本仓库维护通用规则、策略体系与客户端适配，不承担针对单个订阅的节点清洗。FlClash 的主订阅＋家宽订阅设计是有意保留的客户端适配；四端统一业务语义，不要求订阅接入方式完全相同。

---

## 1. 统一分流规则集（10 集按优先级排序）

所有客户端共享以下业务优先级；末尾国内 IP 兜底（`GEOIP,CN`）与最终兜底（`FINAL` / `MATCH`）直接由各客户端配置管理，不生成额外规则文件。国内域名统一由 `China` 提供，Mihomo 不再叠加另一份运行时 `GEOSITE,CN`：

| 顺序 | 规则集 | 用途与边界 | Mihomo | Surge | Quantumult X | Loon |
|---:|---|---|---|---|---|---|
| 1 | `LAN` | 私网、环回、共享网段、Tailscale 直连（已剔除 `198.18.0.0/15` Fake-IP 段） | `DIRECT` | `DIRECT` | `direct` | `DIRECT` |
| 2 | `AdBlock` | 广告与追踪拦截（纯域名后缀集，编译期已自动剥离微信小程序与视频鉴权防误杀白名单） | `REJECT` | `REJECT` | `reject` | `REJECT` |
| 3 | `Academic` | 海外学术期刊与科研协作（在校直连认机构 IP，离校可切代理；国内高校知网归 `China`，被墙检索归 `Proxy`） | `学术` | `学术` | `学术` | `学术` |
| 4 | `AI` | OpenAI / Claude / Gemini / Copilot / Cursor 等在线接口（避开香港，大体积模型仓库已剥离至 `Proxy`） | `AI` | `AI` | `AI` | `AI` |
| 5 | `Residential` | PayPal / Stripe / Apple Pay 等高风控支付与需住宅固定 IP 站点 | `家宽` | `家宽` | `家宽` | `家宽` |
| 6 | `Streaming` | YouTube / Netflix / Disney+ / Spotify / Apple TV+ / 巴哈姆特 / TikTok | `流媒体` | `流媒体` | `流媒体` | `流媒体` |
| 7 | `Apple` | Apple 通用与 iCloud 服务（排在 5/6 后，已自动剪枝 Apple Pay 与 Apple TV） | `DIRECT` | `DIRECT` | `direct` | `DIRECT` |
| 8 | `Telegram` | Telegram 域名与官方 MTProto 直连 IP 段（Surge/Mihomo/Loon 的 IP 规则带 `no-resolve`） | `Telegram` | `Telegram` | `Telegram` | `Telegram` |
| 9 | `Proxy` | 通用海外代理 + GitHub + HF/Ollama 模型仓库 + 开发者包管理 + Google Scholar / Sci-Hub | `通用` | `通用` | `通用` | `通用` |
| 10 | `China` | 国内全量域名（含 `.cn`、国内高校/知网、B站/微信/支付宝、国内大模型及 Steam/微软国内 CDN） | `DIRECT` | `DIRECT` | `direct` | `DIRECT` |

QX 的十套业务资源按上述顺序统一设置 `inserted-resource=true`；`[filter_local]` 依次放置 `host-keyword, ., 通用`、`geoip, cn, direct` 和 `final, 通用`。这样在分流匹配优化开启或关闭时，业务域名规则均先于本地域名兜底，未匹配域名无需为 GeoIP 判断先解析，纯 IP 请求继续匹配 IP 规则。本地规则不再天然优先于业务资源；需要四端一致的例外应在共享补丁中维护。QX 的域名优先、精确度优先与其他客户端的顺序匹配仍有机制差异，需通过冲突检查和实机样本验证。

Surge 在 `LAN` 之后加入 `AND,((PROTOCOL,TCP),(DEST-PORT,53)),REJECT`，阻止应用自行发出的公网 TCP DNS 查询落入国内直连或通用代理兜底。LAN 直连和 `[Host]` 的校园、局域网系统 DNS 映射保留，UDP DNS 接管不受该规则影响；十集业务规则的相对顺序不变。这项保护只覆盖进入 Surge 的连接，不阻止程序显式绑定物理网卡绕过接管。

---

## 2. 目录结构与维护方式

```text
inputs/
  manifest.yaml          # 唯一总控清单：上游规则源列表、逻辑规则集定义、四端策略组映射
  domains/*.list         # 按细分业务领域维护的高内聚域名模块（ScholarOversea / ScholarCN / BiliBili / PayPal / ModelHubs 等）
  shared/*.list          # 跨四端共享的产物级自定义补丁（改一处四端生效）
  clients/<target>/*.list # 确有客户端能力差异时使用的独立补丁（可选）
rulebuild/               # 通用规则编译器（强类型 RuleIR、多格式适配、包含消隐、四端渲染与安全门禁）
tests/                   # 编译器与安全门禁单元测试
.github/workflows/       # 每日定时拉取上游构建，单提交快照自动发布至孤儿分支 `rules`
icons/                   # 跨客户端共用图标
mihomo/ surge/ quantumult-x/ loon/  # 客户端配置模板、脚本、重写与插件
```

### 日常修改指南
- **增减上游规则仓库/链接**：直接编辑 `inputs/manifest.yaml` 对应规则集的 `sources` 或 `exclude_sources`。
- **保护关键业务归属**：在 `inputs/manifest.yaml` 的 `expectations` 中维护 `{host, policy}`，使用逻辑策略名。构建在补丁、能力过滤与消隐之后，检查每个目标客户端的最终域名规则及有效策略；QX 同时检查顺序与精确度优先模式。必须显式命中，不能用最终兜底掩盖规则缺失；不能确定语义的前置正则或通配规则会阻断并提示复核。该检查不进行 DNS 查询或模拟 IP、进程和实际节点选择。
- **增减个人自定义规则**：编辑 `inputs/shared/<Name>.list`（四端通用）或 `inputs/clients/<client>/<Name>.list`（单端专属），支持三种通用语法：
  - `DOMAIN-SUFFIX,example.com`（或 `+...`）：追加规则；
  - `-DOMAIN,ad.example.com`：精确剔除上游某条规则；
  - `!DOMAIN-SUFFIX,wxs.qq.com`：子树剔除（移除该规则及所有被其包含的子域或子网段）。
- 精确删除先于包含折叠执行，因此删除父规则不会连带丢失上游已有的子规则。能力过滤或跨集消隐后为空的集合不生成对应客户端文件，报告仍保留统计；上游未提供有效规则、排除或补丁意外清空集合则阻断构建。仅供某端使用的集合可省略 `sources`，通过该端补丁定义。
- 普通规则内容更新通过 CI 后自动发布；新增/删除规则集、调整策略映射、更新地址或改变 Mihomo 规则格式时，需要同步四端模板的生成段。`BEGIN/END RULEBUILD BINDINGS` 标记之间由编译产物管理，订阅、DNS 和策略组定义继续分别维护，QX 的显示标签和图标会保留。

### 本地校验与构建命令
需要 Python 3.11+、已安装的项目依赖（`python3 -m pip install -e .`），以及用于客户端脚本回归测试的 Node.js 22。

```bash
# 离线校验 manifest 与全部自定义补丁语法（毫秒级）
python3 -m rulebuild check --inputs-dir inputs

# 运行完整单元测试
python3 -m unittest discover -s tests -v

# 拉取实时上游并编译四端产物到 dist/
python3 -m rulebuild build --inputs-dir inputs --out-dir dist --report-md dist/report.md

# 从本次完整四端构建同步仓库模板，再检查同步结果
python3 -m rulebuild sync-templates --artifacts-dir dist --repo-dir .
python3 -m rulebuild sync-templates --artifacts-dir dist --repo-dir . --check
```

同步前会验证 `MANIFEST.json` 中的四端绑定文件及其摘要，拒绝单端构建留下的旧文件。`--check` 只检查、不写文件；CI 在发布前执行同一检查，模板未同步时停止发布。同步后需提交模板变更；本机已导入的配置仍需自行更新。

---

## 3. 客户端接入方式（产物位于 `rules` 分支）

GitHub Actions 每日北京时间 `07:00` 及 `inputs/` 变更推送后，会将最新编译通过安全与稳定性门禁的四端规则和配套绑定片段发布到独立的 **`rules` 分支**（保持 `main` 分支轻量无历史体积膨胀）：

存在上一版产物时，定时、推送和手动构建均执行变化幅度门禁，删除整个规则文件也会要求复核（Pull Request 仅生成变化对比表供审阅，不因幅度阈值阻断检查）；仅手动明确设置 `force_publish=true` 可跳过变化幅度门禁，不能跳过域名归属门禁。`--allow-degraded` 同样不能跳过已声明的归属要求。只有确认 `rules` 分支不存在时才按首次构建处理，查询或拉取基线失败会中止。模板同步检查始终执行。

- **Mihomo / FlClash**：使用 [flclash-mini-academic.ready.js](mihomo/overrides/flclash-mini-academic.ready.js)，要求实际 Mihomo 内核 **1.19.27+**（支持 `empty-fallback`，不能仅凭 FlClash 前端版本判断）；或直接参考 `rules` 分支下的 `mihomo/rulesets-mihomo.yaml`（纯域名集已自动优化为 `behavior: domain`）。
- **Surge**：结合 [profile.example.conf](surge/profile.example.conf) 引用 `https://raw.githubusercontent.com/wanghao6736/proxy-assets/rules/surge/rulesets-surge.conf`。
- **Quantumult X**：结合 [QuantumultX.conf](quantumult-x/profile/QuantumultX.conf) 或复制 `rules` 分支下的 `quantumult-x/rulesets-quantumult-x.conf` 到 `[filter_remote]` 与 `[filter_local]`（原生三列格式，`opt-parser=false`）。
- **Loon**：结合 [loon/profile.example.conf](loon/profile.example.conf) 或复制 `rules` 分支下的 `loon/rulesets-loon.conf` 到 `[Remote Rule]` 与 `[Rule]`。

Mihomo 的 AI 与无独立家宽时的家宽组，按美国、日本、新加坡、台湾、韩国顺序保留当前配置中实际存在的地区；无候选则拒绝连接。Home 和非港地区组为空时也拒绝连接，避免默认退化为直连。这里的“存在”只表示节点名称匹配，不代表节点在线或出口位置已验证；`select` 不自动故障转移，已保存的手动选择仍可能恢复。两组选择相互独立，但引用同一个地区测速组时仍会共享该组出口，因此不保证支付 IP 固定。DNS 覆写显式采用 `blacklist` 过滤模式。

QX 为 `*.edu.cn`、`*.lan`、`*.home.arpa` 增加定向系统 DNS，保留全局 DoH 和 `no-system`，并补充内网真实 IP 例外。UDP 继续丢弃 `443, QUIC`，不再按协议名全局丢弃 STUN；目的端口为 UDP 443 的 STUN 仍会被丢弃。ICMP 拒绝有助于应用尽快失败或回退，但不保证所有应用均支持 TCP 回退。校园双视图、语音通话及网络切换需在目标设备上验证。

静态构建通过不代表设备已加载最新规则，也不构成“无 DNS 泄漏”保证。实机验收应检查缓存格式与版本、代表性业务规则命中、策略最终出口，以及 DNS 是否按预期接管和加密；校园/局域网系统 DNS 等明确例外、IPv6 和网络切换需单独记录。规则订阅更新不会自动同步完整 profile 的 DNS 与策略配置。
