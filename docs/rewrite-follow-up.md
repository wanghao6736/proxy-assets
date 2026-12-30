# 重写按需处理清单

记录日期：2026-12-30。遵循 [重写维护规范](rewrite-maintenance.md) 的“上游优先、按需接管”：上游维护且运行正常的重写继续直接使用；先解决订阅选择、优先级、hostname 和客户端配置问题。GoogleCAPTCHA 已按用户明确要求落地限定版，其余模块不扩大接管。

批量迁移已撤回。RW-01 已完成共用 JS、三端配置、离线测试，以及 QX 和 Surge 的定向接入和下述验收；其余事项未实施。Loon 尚未实机验收，发布记录见本轮构建验收。

## 证据范围

- 前轮只读盘点 QX：39 个重写订阅，其中 36 个启用、3 个停用，`rewrite_local` 为空。该盘点不代表后续设备配置始终不变。
- 规则清点覆盖其中 32 个启用订阅的客户端规范化缓存；网盘倍速、BuyiTunes、Spotify、ForOwnUse 四个启用订阅未纳入该轮内容审计，不能直接判定正常或失效。
- 除下文单独记录的 GoogleCAPTCHA 实机验收外，“命中”来自 QX `match_rewrite` / `match_rule` 查询，不会实际发送对应请求或执行脚本，不能代替功能验收。
- 仓库旧 Loon 插件与 QX 配置的差异，只证明文件不同；尚未确认这些 Loon 文件是否在设备上使用。

## 优先处理配置矛盾

| 编号 | 项目与状态 | 已确认事实 | 最小处理范围 | 验收条件 |
| --- | --- | --- | --- | --- |
| RW-01 | GoogleCAPTCHA：QX、Surge 已接入验收 | QX 原 `-www.google.com` 冲突已移除；Surge 原无同名模块，本轮定向启用 | 共用一份 JS，沿用 NobyDa 适配；仅 `www.google.com`，不限定策略地区、随机最多 20 个候选、5 秒等待预算 | 两端真实搜索请求及脚本执行通过，真实引擎中完成受控 429＋实际网络重试、失败和超时回放。未自然触发验证码，详见下述记录；Loon 待验 |
| RW-02 | 酷安＋开屏合集：待明确接口归属 | 同一热搜接口分别为 `reject-200` 与 `reject-dict`；当前 `https://api.coolapk.com/v6/search?type=hotSearch` 命中独立酷安，返回 200 空正文 | 保留现行行为，核对是否需要定向排除合集冲突条目；不迁移酷安脚本或整个开屏合集 | 目标接口仍由选定规则负责，热搜及正常搜索行为符合预期；不改变无关接口的顺序 |
| RW-03 | WeatherKit：待修正仓库模板差异 | 当前实机 `weatherkit.apple.com/api/v2/weather/…` 可命中上游响应脚本；[公开 QX 模板](../quantumult-x/profile/QuantumultX.conf) 的 `-*.apple.com` 却会排除该域名 | 仅处理模板中已启用功能与 hostname 排除的矛盾，保留必要排除；当前实机配置和 WeatherKit JS 不动 | 模板中该功能的启用状态与解密范围一致，不扩大其他 Apple 域名的解密范围 |

GoogleCAPTCHA 的固定来源及修改说明见 [共用 JS 文件头](../rewrites/js/google-captcha.js)；酷安继续使用[上游脚本](https://github.com/ddgksf2013/Scripts/blob/master/coolapk.js)。表中的配置问题不等于上游 JS 已失效。

### RW-01：模块说明

保留上游 `NobyDa_Tools` 三端适配，无需另加 Env.js。若不再需要限定行为，或上游提供等价能力，可评估回归上游。

| 边界 | 当前行为 |
| --- | --- |
| 目标与触发 | 仅 HTTPS、默认端口或 443、精确 `www.google.com` 的 `GET /search?...q=...`；只在 429，或 302/303 指向本站 `/sorry/` 时重试，其他状态原样放行。这是换策略重试，不解答验证码 |
| 策略与设置 | 默认不限定地区；候选去重并排除内建 DIRECT/PROXY/REJECT 类策略，随机最多 20 个。正则按 `$argument`（宿主支持时）→ `GOOGLE_CAPTCHA_REGEX` → 存储对象 `GOOGLE_CAPTCHA.Regex` → 默认值读取；空值回退，非法类型、正则或 JSON 保留原响应。不写设置或切换全局策略；不同策略可能指向同一节点 |
| 完成与失败 | 策略查询和请求共用 5 秒预算，第一个 200 HTML 正文替换原响应；全部失败或超时保留原响应，回调只执行一次。晚到结果忽略，已发请求不保证立即取消 |
| 请求与响应头 | 重试只保留 User-Agent、Accept、Accept-Language，关闭自动 Cookie/重定向并验证证书；替换响应剔除 Set-Cookie、Content-Length、Content-Encoding、Transfer-Encoding。结果可能为未登录页面；日志不输出搜索词、Cookie 或正文 |

本地接入使用同一 JS：Surge 按 profile 相对目录、QX 按 Scripts 目录、Loon 按本地脚本目录放置。Surge 要求 iOS 5.9.0+/Mac 5.5.0+，以支持本模块使用的 HTTP 选项；依据见 [Surge API](https://manual.nssurge.com/scripting/api.html)、[Loon API](https://nsloon.app/en/docs/Script/script_api/) 及 QX 设备脚本手册。各端实际验证范围见下文。

启用时替换原 GoogleCAPTCHA 订阅并检查全局 hostname 排除，不叠加执行。`-www.google.com` 只会阻止该域名解密及重写，普通搜索与原有分流仍继续；上游通配 hostname 原本还可能覆盖地区域名，本模块不继续该覆盖。MITM 解密范围是整个 `www.google.com`，不是仅 `/search`。

### RW-01：QX 验收记录

2026-12-30，iPhone，iOS 27.3，Quantumult X 1.10.0（990），脚本版本 0.1.1。

接入前已将配置、原 GoogleCAPTCHA 缓存片段及 JS 备份到本机被 Git 忽略的 `docs/local-backups/qx-google-captcha-20261230/`，并保存两处原始行和回退记录。工具导出的配置不含证书私钥；回退只恢复原订阅行与 `-www.google.com`，不以该导出文件覆盖整份配置或证书。

用户在 QX 保存了共用 `google-captcha.js`、本地 `google-captcha.snippet` 和订阅行替换，并删除精确域名排除。前后配置逐字比对只包含这两处变化，其他重写及顺序、策略、分流、证书和全局开关保持原样。当时加载 34 个重写资源；验收时设备脚本与仓库文件 SHA-256 相同：`d53069b1423b39f13af460977a5659e0ee84efc01aff892ad7bc89304aa60a86`。资源保存后曾短暂尚未载入，已等实际缓存加载并复核，未把保存成功当作生效证明。

| 验收项 | 方法及结果 |
| --- | --- |
| 正常搜索与重写链 | 用户在 Safari 打开验收搜索并确认页面正常；设备连接日志记录 MITM `www.google.com`、`script-response-body google-captcha.js`；对应重写引擎正常结束，额外请求数为 0 |
| 正常 200 放行 | 同一源码在 QX 真实引擎注入 200 样本：无策略查询、无额外请求，返回 `{}` 一次 |
| 重试成功 | 同一源码在 QX 真实引擎注入 429 样本，使用设备实际策略查询和 HTTP：20 个候选请求，约 660 ms 得到首个 200 HTML，完成一次响应替换 |
| 全部失败放行 | QX 真实引擎中将额外 HTTP 注入为失败：20 次尝试，约 14 ms 返回 `{}` 一次，保留原响应 |
| 超时放行 | QX 真实引擎中注入不返回的 HTTP：约 5020 ms 返回 `{}` 一次，保留原响应 |
| 范围与旧规则 | 首页不匹配该脚本；`.com.hk` 不再由该模块解密；原 `www.google.cn` → `www.google.com` 的 302 规则仍命中 |

四个脚本分支测试通过临时测试引擎执行，没有安装测试规则、改写持久化设置或改变全局策略。真实浏览验证与受控回放分别记录：本轮没有自然触发 Google 验证码，也没有模拟全设备断网，不能宣称这些外部场景已经端到端复现。原始日志、受控 harness 和结果 JSON 留在上述本机备份目录，不发布。

后续头部规范化改用块注释字段，三端配置同步名称、来源、修改记录与版本；只改注释，已与上面实机副本比较确认 JS 可执行正文一致，未重新导入 QX，当前文件字节摘要不再等同于该历史验收摘要。初版 `rewrites/build.mjs` 的 43 项离线测试及两种 Surge 配置离线检查通过；该历史阶段只准备候选包。本轮多模块构建与发布状态单独记录如下。

### RW-01：Surge 验收与多模块构建

2026-12-30，Surge Mac 6.13.0（12910），Controller Protocol 45，模块版本 0.1.1。操作前备份活动 profile、模块清单、环境设置和被测文件到被 Git 忽略的 `docs/local-backups/surge-google-captcha-20261230/`。活动 profile 原无 GoogleCAPTCHA 和 Google hostname 排除，本地测试包安装到 Profiles 目录后通过 CLI 启用。

实机发现普通来源注释插在 `#!name` 与 `#!version` 之间时，Surge 只识别名称。仅重排头部，将客户端 `#!` 元数据连续置顶后，`module show` 正确返回名称、版本和描述；三端配置与头部规范同步修正，JS 业务正文不变。

| 验收项 | 方法及结果 |
| --- | --- |
| 实际加载与范围 | CLI 确认模块已启用；有效配置增加一条限定搜索 URL 的响应脚本和 `www.google.com` hostname。原 profile 字节未变，既有模块及分流保持原状态 |
| 真实搜索链 | 保留 TLS 证书校验，经 Surge 本机 HTTP 代理发送验收 GET，返回 200 HTML；连接记录出现解密后的搜索 URL，logbook 确认 GoogleCAPTCHA 开始并完成 |
| 正常 200 放行 | 同一源码在 Surge 真实引擎注入 200：0 次策略查询、0 次额外 HTTP、返回空对象一次 |
| 重试成功 | 注入 429，使用实际策略查询与 HTTP；16 个候选请求，约 637 ms 获得首个 200 HTML 并替换响应一次 |
| 全部失败放行 | HTTP 回调受控返回失败；16 次尝试，约 6 ms 返回空对象一次 |
| 超时放行 | HTTP 回调受控不返回；约 5002 ms 返回空对象一次 |

受控回放通过 CLI 临时脚本引擎执行，没有安装测试响应规则或写入持久设置；真实搜索没有自然触发验证码。这些结果不代表自然验证码、全设备断网或 Loon 已完成端到端验证。上述首轮发布验收未再次导入 QX；后续远程订阅接入与重新测试见下文。

构建改为 `rewrites/modules.mjs` 显式清单，包版本独立于模块版本；支持共享一份 JS 的多个执行引用和零 JS 原生模块。当前发布范围只有 GoogleCAPTCHA；原生模块仅作为临时测试样例，不新增接管对象。构建必须先通过离线测试与 Surge CLI 检查再替换候选包，缺少 CLI 会中止。51 项重写测试、Surge CLI 原生模块正例/错误规则负例和两种候选包检查通过；原有分流 78 项测试及输入检查通过。源码与产物检查未发现敏感文件，实机备份与原始日志均被忽略。

### RW-01：0.1.1 发布记录

源码提交 [`22b0351`](https://github.com/wanghao6736/proxy-assets/commit/22b0351c2878bf478ded97f0725b9535ce8494c4) 已推送到 `main`，由干净源码构建，MANIFEST 中 `source.dirty` 为 `false`。产物提交 [`d76ebcb`](https://github.com/wanghao6736/proxy-assets/commit/d76ebcb60d70ca6e5f23b692ef213cbabfd66651) 包含共用 JS、三端配置、LICENSE 和 MANIFEST，共 6 个文件。

先推送不可变标签 [`rewrites-v0.1.1`](https://github.com/wanghao6736/proxy-assets/tree/rewrites-v0.1.1)，逐项下载并核对六个文件的 SHA-256 后，再建立 [`rewrites`](https://github.com/wanghao6736/proxy-assets/tree/rewrites) 稳定分支；稳定分支六个文件也全部核对一致。本轮未修改 `rules` 发布流程。

| 客户端 | 稳定订阅入口 |
| --- | --- |
| Surge | [google-captcha.sgmodule](https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/surge/modules/google-captcha.sgmodule) |
| Quantumult X | [google-captcha.snippet](https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/quantumult-x/rewrite/google-captcha.snippet) |
| Loon | [google-captcha.plugin](https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/loon/plugins/google-captcha.plugin) |

三端执行引用均指向 [标签内共用 JS](https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v0.1.1/js/google-captcha.js)，SHA-256 为 `3247f1f71cc5f783ccde337c5b182b32e44295ed0fdb7559010ffabc911ec9bc`。

首轮发布后，Surge 使用本地安装的 release 模块副本和不可变远程 JS；这只验证了远程脚本，并未接入远程模块订阅。后续按下述步骤改为真正的远程模块安装。首轮真实搜索 GET 得到 200 HTML，logbook 确认脚本正常完成；基础 profile 字节、功能开关、策略选择及所有原有模块状态不变，仅新增启用 GoogleCAPTCHA，无用本地测试 JS 已移入备份。

### RW-01：远程订阅接入复核

2026-12-30，补齐 Surge 远程模块订阅和 QX 发布版实机验收，继续使用上述 0.1.1 产物，没有修改业务源码或覆盖版本标签。

Surge 通过 App 的“从 URL 安装模块”接入上述稳定订阅，旧本地 `.sgmodule` 移入备份，最终只有一份 GoogleCAPTCHA 生效。CLI 返回 `Type: installed`、启用、版本 0.1.1；在已安装模块中复制来源 URL，核对为上述稳定地址，安装缓存 SHA-256 与发布模块一致。真实搜索返回 200 HTML，17:56:25 的日志确认脚本完成；活动配置检查为 `Valid`。基础 profile 字节、环境设置、策略选择及原有模块状态保持不变。远程模块可以从来源 URL 更新，本次不宣称 Surge 会自动定时更新。回退可通过 CLI 停用 GoogleCAPTCHA，无需覆盖基础 profile 或证书。

QX 1.10.0（990）的原本地订阅行由用户在 App 保存为上述远程稳定地址，标签、顺序、`opt-parser=false` 和启用状态不变。保存前后完整导出配置逐字比较，仅资源位置这一行变化，未修改 MITM、其他重写或分流。实际资源缓存包含不可变远程 JS 引用；设备缓存的 JS 与发布版逐字一致，SHA-256 与上一节相同。首页不触发该脚本，`.com.hk` 未被本模块纳入解密。

| QX 新验收项 | 方法及结果 |
| --- | --- |
| 真实 Safari 搜索链 | 用户打开专用验收搜索并确认页面正常；连接记录确认 `www.google.com` MITM、`script-response-body` 和标签内远程 JS；对应引擎正常结束，额外请求数为 0 |
| 正常 200 放行 | 发布版同一源码在 QX 真实引擎注入 200：无策略查询或额外请求，空对象完成一次 |
| 重试成功 | 注入 429，实际查询策略并发送 20 个候选 HTTP 请求，约 603 ms 得到首个 200 HTML，完成替换一次 |
| 全部失败放行 | 额外 HTTP 受控拒绝，20 次尝试，约 6 ms 返回空对象一次 |
| 超时放行 | 额外 HTTP 受控不返回，约 5012 ms 返回空对象一次 |

真实浏览与受控回放分别验收，没有自然触发验证码，也没有完成 Loon 实机测试。两端配置备份、缓存、测试 harness 和原始证据分别保存在被忽略的 `docs/local-backups/surge-google-captcha-remote-20261230/` 与 `docs/local-backups/qx-google-captcha-remote-20261230/`，不随仓库发布。

## 有明确触发条件再处理

| 编号 | 项目与状态 | 已确认事实 | 触发条件及最小处理范围 | 验收条件 |
| --- | --- | --- | --- | --- |
| RW-04 | 高德＋AdBlock：待症状核实 | 高德资源附带 `optimus-ads.amap.com → direct`，实际匹配广告拦截规则并走 `reject` | 出现可复现的开屏卡顿或加载异常后，核实直连是否确为依赖；没有症状就维持拦截，不能仅因上游写了 direct 就加白名单 | 对照验证问题与该域名策略的因果关系；必要例外通过现有分流补丁与 expectations 维护 |
| RW-05 | 京东比价：待确认多端同步需求 | QX 使用 `wf021325/qx` 的请求、响应两个入口；[旧 Loon 插件](../loon/plugins/JD_Price.plugin) 使用 `githubdulong/Script` 的单响应入口 | 确需三端同一功能时，先统一上游选择和对应配置；仅缺失的客户端适配才本地维护，JS 仍优先上游 | 声明并验证目标客户端、App 版本及比价流程；不能用同名插件或相同 URL 代替功能验收 |
| RW-06 | Safari 超级搜索：待确认 Loon 使用范围 | 当前 QX 没有已知故障；[旧 Loon 插件](../loon/plugins/Q-Search.plugin) 使用 `正则 目标 302` 排列，与已核查的 Loon legacy `正则 302 目标` 格式不同 | 若继续使用该 Loon 文件，优先采用上游适配或只修该客户端配置；没有自定义搜索需求就不接管搜索规则 | Loon 配置可加载，代表搜索指令及默认跳转正确；QX 原有行为保持 |
| RW-07 | 知乎＋开屏合集：低优先观察 | 同一开屏响应引用不同脚本；`https://api.zhihu.com/commercial_api/launch_v2` 当前先被知乎请求阶段 `reject-dict` 截止，未进入响应重写 | 只有出现相关广告遗漏、业务异常或准备调整请求规则时，才复核这组遮蔽关系；不因响应脚本不同就迁移整个知乎模块 | 在目标请求的完整请求/响应链中确认实际负责者，验证相关首页与广告行为 |

## 保持上游，不列入迁移范围

- 上一轮 13 项重复记录中，11 项属于相同或等价行为，2 项为酷安和知乎的动作/脚本差异。12306、Keep、百度网盘、闲鱼、菜鸟/高德 AMDC、微信小程序与合集的相同规则，没有证明造成错误；QX 首条命中也不意味着重复脚本都会执行。不能为这些重复维护整份 fork。
- 开屏合集中的 TestFlight 历史规则当前被 `-testflight.apple.com` 明确排除，保持即可；不为让历史条目生效而增加解密域名。
- Google 重定向的 `https://www.google.cn/` 已能匹配 302；WeatherKit 当前实机入口也能匹配。未发现的问题不作为迁移理由。
- SiriLLM、Sub-Store、BoxJS、YouTube、贴吧、中国联通及其他上游模块，不因原生规则数量、脚本复杂度、可跨端表达或使用了哪种 Env 而迁移。没有运行故障或明确同步需求时继续直接引用上游。
- 已停用的 RevenueCat、旧网易云、旧闲鱼订阅不影响当前启用规则，暂不恢复或迁移。

## 后续实施记录要求

对每个明确问题分别补充复现证据、采用的上游版本、最小变更范围和验收结果；若通过现有配置或上游更新即可解决，关闭事项，不新增自维护模块，除非用户明确要求限定范围自维护。接管时记录理由、替代范围和回归上游条件，再按目录与框架约定实现。本地测试、实机真实请求与受控回放分别记录，不将任一结果扩展到未测试的客户端或场景。
