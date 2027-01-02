# 重写按需处理清单

记录日期：2027-01-02。遵循 [重写维护规范](rewrite-maintenance.md) 的“上游优先、按需接管”：上游维护且运行正常的重写继续直接使用；先解决订阅选择、优先级、hostname 和客户端配置问题。已发布 GoogleCAPTCHA、ChinaMobileAdClean、ChinaUnicomAdClean。按明确的三端统一需求，新增 Railway12306AdClean（RW-10），另按实机可复现的截断问题维护 QX 原生 SafariSearch（RW-06）。两项均未公开发布。

批量迁移已撤回。RW-01 已完成 0.1.1 远程发布与 QX/Surge 验收；RW-08（ChinaMobileAdClean：免重装方案＋三栏恢复）与 RW-09（ChinaUnicomAdClean：深度净化＋原生五栏内容替换）已完成三端产物准备、离线与 Surge CLI 校验、QX 真实引擎预检和本地包实机接入，并先后发布 `0.2.0`、`0.2.1`。`0.2.1` 将联通底栏四张图标改为随发布 tag 交付的独立 PNG，移除三端配置和 JS 中的 base64/回显规则；QX 已切换到稳定远程订阅。移动三栏与联通「签到 / 通通客服」双栏替换均已获用户实机确认；Surge/Loon 尚待实机验收。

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
| RW-08 | ChinaMobileAdClean：已恢复社区验证的三栏方案 | 原 `Yuheng` 脚本不支持移动 12.6.0 的 `x-pen: 14` 与新路径，执行 0 次；且 `StartUpAds.conf` 对 `startInit` 的请求级 `reject-200` 抢占响应脚本，导致本地旧开屏缓存无法清空。底栏实机已确认：仅留两项、改用 `iconType: 6` 占位均会触发内置五栏；删掉通信并保留 `iconType: 3` 会得到 4 栏 | 共用一份无框架单文件 JS，覆盖 `startInit`（免重装缓存覆写）等 15 个接口；底栏按 [imthnio 上游](https://github.com/imthnio/loon-cmcc/blob/fb61c5c604cf5234ec479a21f2da4e3fd0d4c95e/Scripts/cmcc-ad-clean.js) 保留首页（`CT00033`）、通信/通话（`CT00113`）、我的（`ZF10001`），删除 H5 推广项与 `iconType` 6/7，保留原始 `iconType: 3` 灵犀对象；剔除手写 `Content-Length` 与冗余静态域 MITM；QX 配合 `StartUpAds.conf#out=startInit+accountListData` 解除抢占 | 离线 69 项测试与 Surge CLI 检查通过；免重装开屏与内页接口已在 QX 实机验证；三栏方案已由用户实机确认恢复；0.2.0 已发布，Surge/Loon 待验 |
| RW-09 | ChinaUnicomAdClean：原生固定五栏，按上游现行方案替换商城/权益两栏 | 原浅层 `jsonjq` 规则无法解析双层序列化 `DTO`、无法折叠首页精选与「我的」页 WebView 硬编码兜底卡片，且 `StartUpAds.conf` 对 `accountListData` 的 `reject-200` 会截断账号列表。底栏实机已确认：清空 `bottomLabel` 会回退显示服务/商城/权益；`isLoad: 1` + 透明图得到空白可点分栏；`isLoad: 0` + `isReservedFallback: 0`、仅把槽位设为 `{}`，以及 [Tag36/Surge `v1.0.2`](https://github.com/Tag36/Surge/commit/bb3e663d84b2f511960136143b97736eb6494b2a) 的 `marketHide/caiFuHide="1"` + 空槽位完整组合，均为五栏 | 原生域名阻断（`ad.10010.com`、`smartad.10010.com`、`playback.newbuy.chinaunicom.cn`）与请求拦截配合无框架单文件 `china-unicom-ad-clean.js`：覆盖 `accountListData.htm` 免重装开屏覆写、`getclientconfig.htm` 与 `fuInter`、首页/服务页/「我的」页全部 27 个接口与 2 个 HTML 容器；`fuInter` 的 `bottomMallKey` 改为官方「签到」双态图标，`bottomWealthKey` 改为官方「通通客服」小程序双态图标；四张 96×96 PNG 作为 `rewrites` 发布资源随同一不可变 tag 发布，`fuInter` 的 `iconUrl` 指向 tag 下的 `assets/china-unicom-ad-clean/`；三端配置不含 base64、图片 mock 或回显规则，保留原生五栏且不引入外部框架 | 0.2.0 已验证「签到 / 通通客服」图标和跳转在 QX 正常；0.2.1 已发布，四张 PNG 随 tag 交付且 manifest 摘要验证通过，三端配置无 base64/回显规则，离线 69 项测试与 Surge CLI 检查通过；Surge/Loon 待验 |

GoogleCAPTCHA 的固定来源及修改说明见 [共用 JS 文件头](../rewrites/js/google-captcha.js)；ChinaMobileAdClean 见 [china-mobile-ad-clean.js](../rewrites/js/china-mobile-ad-clean.js)；ChinaUnicomAdClean 见 [china-unicom-ad-clean.js](../rewrites/js/china-unicom-ad-clean.js)；酷安继续使用[上游脚本](https://github.com/ddgksf2013/Scripts/blob/master/coolapk.js)。表中的配置问题不等于所有上游 JS 已失效。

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

构建改为 `rewrites/modules.mjs` 显式清单，包版本独立于模块版本；支持共享一份 JS 的多个执行引用和零 JS 原生模块。首轮发布范围只有 GoogleCAPTCHA；原生模块仅作为临时测试样例，不新增接管对象。当时的构建强制执行 Surge CLI；从 0.3.0 起改为 QX 优先、Surge CLI 按需执行，见[现行发布规范](rewrite-maintenance.md#4-产物准备版本与发布)。51 项重写测试、Surge CLI 原生模块正例/错误规则负例和两种候选包检查通过；原有分流 78 项测试及输入检查通过。源码与产物检查未发现敏感文件，实机备份与原始日志均被忽略。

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

### RW-08：模块说明（中国移动免重装方案）

中国移动 iOS `12.6.0` 已将 `/biz-orange/` 业务报文升级为 `x-pen: 14`（AES-128-CBC）加密与 `r-token = md5(request['x-nonce'] + '+' + encryptedBody)` 签名校验，并迁移了首页楼层、聚合悬浮与弹窗排序路径；原 `Yuheng` 脚本仅支持旧版 `x-pen: 1/2` 且路径失配。同时，`墨鱼去开屏2.0` 中的 `DN/init/startInit url reject-200` 在请求阶段返回空正文截断连接，导致客户端解析失败、一直复用沙盒内已缓存的旧开屏广告。

本模块基于 [ZenmoFeiShi/Qx `cmcc-ad-clean.js`](https://github.com/ZenmoFeiShi/Qx/blob/e9449f2c8e145942a420b6b4e4e29b7fc9aa9d12/cmcc-ad-clean.js) 与 [imthnio/loon-cmcc 修订版](https://github.com/imthnio/loon-cmcc/blob/fb61c5c604cf5234ec479a21f2da4e3fd0d4c95e/Scripts/cmcc-ad-clean.js) 改写优化，属于同步纯内容转换，**不引入任何环境框架或打包依赖**，三端共用一份 `rewrites/js/china-mobile-ad-clean.js`（模块版本 `0.1.0`）：

| 边界 | 当前行为 |
| --- | --- |
| 目标与阶段 | 仅匹配 `client.app.coc.10086.cn` 与 `apm.app.coc.10086.cn`（默认端口或 80/443）下精确列出的 15 个 `/biz-orange/` 接口，统一运行于响应体阶段（Surge `max-size=1048576`） |
| 免重装开屏覆写 | 新增 `DN/init/startInit` 响应体规则：保留 `ssv` 等会话初始化字段，清空顶层与嵌套 `startImgInfo` / `elementMap` 的图片、视频、跳转链接及活动标题，将 `sdkAdWaitTime`、`showSeconds`、`isOrFrequency`、`showType` 置零并重签 `r-token`，使客户端在冷启动后主动用空配置覆写本地开屏缓存，无需卸载重装 App |
| 内页与底栏净化 | 底栏按社区已验证的三栏逻辑保留首页（`CT00033`）、通信/通话（`CT00113` 或标题 通信/通话）、我的（`ZF10001`），保留原始 `iconType: 3` 灵犀条目；只删除 `iconType` 6/7 和可安全删除的 H5 促销项（`iconType` 2/4 且 `navigationType: 1`），并清空保留项的角标。这样不再删除通信、也不把灵犀改成空白占位。若 `getNavigation` 未识别到核心项则原样放行，防止整栏被清空；顶部频道栏仅保留首项推荐；清空 `homepagePopup/getSortInfo`、`homePage/getPopupInfo`、`aggregationData`（含 12.6.0 新增 `premiumPopup`、`notSufficientFundsAdver`、`uighurDrop`）、搜索热词、推送/未读红点、Toast 与我的页瀑布流 |
| 头部与异常安全 | 移除上游手写 `Content-Length` 逻辑，剔除 `Content-Length` / `Content-Encoding` / `Transfer-Encoding` 交由各宿主重算字节长度；非 200、`HEAD`、含 `xd` 头、未知 `x-pen`、缺失 `x-nonce`、非 `000000` 业务码或密文损坏均调用一次 `$done({})` 原样放行 |
| 最小 MITM 与冲突 | 仅解密 `client.app.coc.10086.cn, apm.app.coc.10086.cn`（移除不再使用的 `zmfs/blank.*` 规则及 `res.app.coc.10086.cn` 静态资源域解密）。与开屏合集共用时，须排除请求阶段的 `DN/init/startInit` 拒绝规则（QX 使用 `StartUpAds.conf#out=startInit+accountListData` 配合 `opt-parser=true`），否则响应脚本无法执行 |

### RW-09：模块说明（中国联通深度净化与原生五栏）

中国联通 iOS `13.0300` 的全局导航/广告开关位于双层序列化的 `getclientconfig.htm`（`DTO` 字符串），且首页精选与「我的」页存在前端 WebView 硬编码兜底推广卡片，单靠 `jsonjq` 无法完整覆盖。模块版本 `0.1.1` 基于 [Tag36/Surge `unicom-ad-clean.js`](https://github.com/Tag36/Surge/blob/3f388a8ba9ecadb51369b31468f3f50cc654199a/unicom-ad-clean.js) 与 [ddgksf2013 `ChinaUnicomAds.conf`](https://github.com/ddgksf2013/Rewrite/blob/dc7fc6667117c0ed0922f7f2c2cbb746b9376844/AdBlock/ChinaUnicomAds.conf) 重构为「原生静态拦截 + 无框架单文件 `rewrites/js/china-unicom-ad-clean.js`」，剥离上游 Surge 专属持久化设置面板、签到状态管理与内联 Base64 伪造图标，三端 100% 原生兼容：

| 类别 | 覆盖范围与三端实现 |
| --- | --- |
| 域名阻断 | `ad.10010.com`（后缀）、`smartad.10010.com`（广告点击埋点）、`playback.newbuy.chinaunicom.cn`（WebInsight 录屏上报）：Surge/Loon 使用 `DOMAIN-SUFFIX` / `DOMAIN` `REJECT`，QX 使用 `host-suffix` / `host` `reject` |
| 请求级静态规则 | 开屏广告拉取 `get_client_adv\|get_startadv`、`getHomePageAd\|getWelcomeAd` 与首页弹窗容器 `img.client.10010.com/homepopup/` 返回空 `200`（Surge `[Map Local]`，QX/Loon `reject-200`）；瀑布流脚本 `homejingxuan12/js/(pubuliu\|1homeView)` 直接 `reject` |
| 免重装开屏与底栏 | `accountListData.htm` 移交响应脚本清空 `adv.startup_adv.advCntList` 与 `qkActId`，保留登录账号列表并覆写本地开屏缓存（QX 配合 `StartUpAds.conf#out=startInit+accountListData` 避免请求阶段抢占）；`getclientconfig.htm` 解析 `DTO` 关闭广告/弹窗/埋点开关；`fuInter` 清空推销内容，并把固定的第 3 栏 `bottomMallKey` 覆盖为官方「签到」（跳转 `SigininApp` 页），第 4 栏 `bottomWealthKey` 覆盖为官方「通通客服」（`edop_unicom_3652df63` 小程序）；两个覆盖项各带未选中/选中双态 96×96 PNG。底栏仍为原生五项：首页、服务、签到、通通客服、我的。四张图标的真实 URL 原本 404，现作为静态资源放在 `rewrites/assets/china-unicom-ad-clean/` 并随发布包写入 `assets/china-unicom-ad-clean/`；脚本中的 `TAB_ICON_BASE` 使用 `__ASSET_BASE__` 占位符，构建时在本地包替换为 `main` 分支资源地址、在发布包替换为同一 tag 的 `assets/china-unicom-ad-clean/` 不可变地址。三端配置不再包含 base64、图片 mock 或 `script-echo-response` 规则，也不扩大 MITM 域名 |
| 首页、服务页与「我的」页深度净化 | 覆盖 `queryIndexCfig/`（隐藏顶部「附近」Tab、底部购物频道栏、黑条与 eSIM 推广）、`navHome`（过滤右上角「通通/签到/客服」，保留「扫一扫」）、`query517Active`、`queryOMO/`、`queryIndexExclusiveOffers/`、`queryIndexWaterfall/`、`Nine/index/queryCfig`、`getServiceHomeMarketingBits`、`serviceReminder`（保留 `messageType === "2"` 真实流量余量提醒）、`topAdGet`、热搜词，以及全部 10 个 `clientMyPage/v\d+/api/*` 接口；向 `homejingxuan12/index.html` 与 `myinfo12/index.html` 注入精简隐藏样式，保留套餐余量与「我的订单」，隐藏宽带横幅、套餐升级、我的设备、两排推广图标、到期积分与钱包借钱卡片，同时剔除长度/编码/缓存校验头避免缓存污染 |
| 最小 MITM | 保持 `m.client.10010.com, img.client.10010.com` 两个域名，不扩大 `activity.10010.com` 等额外解密范围 |

### RW-08 / RW-09：QX 本地包接入与实机验收记录

2026-12-30 至 2026-12-31，iPhone，iOS 27.3，Quantumult X 1.10.0（990/991），模块版本均为 `0.1.0`（候选包版本 `0.2.0`）。

接入前已将完整配置、原联通与移动重写片段、旧 `NoAds.js` 及原 `StartUpAds.conf` 缓存备份至被忽略的 `docs/local-backups/qx-telecom-20261230/`，并先在 QX 真实脚本引擎（引擎 `#466`）完成 `china-mobile-ad-clean.js` 预检回放（`startInit` 加解密重签耗时 6 ms，非目标路径 0 ms 原样放行）。随后用户在 App 内保存了本地 `china-mobile-ad-clean.js`、`china-mobile-ad-clean.snippet`、`china-unicom-ad-clean.snippet` 与三行 `[rewrite_remote]` 变更（替换移动、联通订阅行，并将 `StartUpAds.conf` 改为 `#out=startInit` + `opt-parser=true`）。保存并刷新引用后逐行比对导出配置，确认仅这三行变化；设备加载的 `china-mobile-ad-clean.js` 与仓库源码 SHA-256 完全一致（`024c998db1ad150ad902c1ae3a25a36ca7543ebad72c543e0907897690a3e321`），`StartUpAds` 缓存已精确移除 `startInit` 行且其余规则不变。

| 验收项 | 方法及实机结果 |
| --- | --- |
| 中国移动免重装开屏链 | 连续 3 次冷启动（TCP `#2046`、`#2603`、`#3349`），`POST /biz-orange/DN/init/startInit` 均不再被请求阶段截断，正常接收约 10.8–12.0 KB 服务端加密响应并命中 `script-response-body china-mobile-ad-clean.js`（引擎 `#21`、`#37`、`#66`），正常完成覆写 |
| 中国移动内页与弹窗链 | 实机运行共触发 56 次 `ChinaMobileAdClean` 响应脚本（涵盖 `getNavigation`、`bottomNavigationService/getNavigationInfo`、`homePage/getTopAreaList`、`homepagePopup/getSortInfo`、`multipleInterfaces/aggregationData`、`myPageNew/getMyPageNew`、`mypage/getMyPageWaterFall`、`searchWord/getSearchWordInfo`、`SHS/codeTable/getPointConfiqUration`、`DH/toast/august/getToast`、`DH/message_query/index/getLatestPushMsg`、`DH/msg/ph/unReadTotal`），全部 `force_stop: false`、`request_count: 0`；`res.app.coc.10086.cn` 与 `h.app.coc.10086.cn` 保持 `mitm: false` |
| 中国联通开屏与弹窗链 | 2 次冷启动中，`accountListData.htm`（TCP `#2383`、`#3277`）与首页弹窗容器 `img.client.10010.com/homepopup/index.html`（TCP `#2498`、`#2585`）均命中 `ChinaUnicomAdClean` 的 `reject-200`；`querySmartServicekhd.htm`、`queryIndexExclusiveOffers`、`pubuliu.cedfabe5.js` 均命中 `reject`；`ad.10010.com` 命中 `ChinaUnicomAdClean` 的 `reject` 分流规则 |
| 中国联通首轮原生 jq 链（历史） | `fuInter`（TCP `#2385`、`#3279`，含新增 `fuchuangAdv_A8` 删除）、`methodType=topAdGet`（TCP `#2374`、`#3268`）、`searchScrollWord`（TCP `#2381`、`#3273`）以及「我的」页 `myWallet`、`myPoints`、`myColorfulRingtone`、`newUserInfo`、`getDeviceInfo` 全部命中原生 `jsonjq-response-body` |

底栏精简经过多轮本地包迭代：移动先尝试直接删至两项导致内置五栏回退，随后保留 `iconType` 1..5 并将中间三项挖空，实机表现为五个分栏中三个无内容但仍可点击；联通先尝试空 `bottomLabel` 导致显示原生服务/权益/商城，再以透明图覆盖得到三个空白可点分栏。2026-12-31 13:51–13:52（UTC+8），用户冷启动两款 App，QX 日志确认移动与联通相关接口再次进入响应脚本，设备加载的 `china-mobile-ad-clean.js`、`china-unicom-ad-clean.js` 当时均与仓库源码哈希一致。

2026-12-31 15:49–15:50（UTC+8）用户实测并反馈：移动改用 `iconType: 6` 长度占位后仍回退，内置「爱购 / 娱乐」分栏重新出现；联通使用 `isLoad: 0` + `isReservedFallback: 0` 后仍为五栏、中间三栏仍在。随后（15:57 左右）再次实测：恢复的 `iconType: 3` 占位移动方案仍显示 4 栏；仅把联通底栏槽位设为 `{}` 后仍为 5 栏。最终改为严格对齐社区已验证方案：移动完整恢复保留首页/通信/我的的三栏逻辑；联通采用上游 `v1.0.2` 的 `marketHide/caiFuHide="1"` 加 `bottomMallKey/bottomWealthKey={}` 组合。移动三栏恢复已确认；联通最新组合于 16:04 冷启动仍显示五栏，设备加载脚本哈希与仓库一致，确认该组合不能删栏。

用户确认保留联通原生五栏后，按上游现行方案将 `bottomMallKey` 改为官方「签到」、`bottomWealthKey` 改为官方「通通客服」。0.2.0 先把四张双态 PNG 内嵌到三端配置与 JS 中，用户确认图标、跳转与五个底栏项正常；随后按用户要求移除重复 base64，将四张 PNG 独立为发布资源并作为 0.2.1 重新发布。

联通五栏中的商城/权益替换已完成实现、离线校验、QX 真实引擎图标验证和用户实机确认。`0.2.1` 将四张 PNG 改为独立发布资源，构建器按模式替换 `__ASSET_BASE__` 并写入 `assets/china-unicom-ad-clean/`；JS 与三端配置不再含 base64、图片 mock 或 `script-echo-response`。Surge 与 Loon 尚未进行这两个模块的实机客户端验收。

### RW-08 / RW-09：v0.2.0 发布记录

2026-12-31，按[发布工作流](rewrite-maintenance.md#4-产物准备版本与发布)手动串行发布：

| 项目 | 结果 |
| --- | --- |
| 源码提交 | `main` 的 `c08fbcc7fdf5f288f0cf32ff6a692759a10d8876`（提交 `feat(rewrites): add China mobile and unicom ad-clean modules`） |
| 发布产物提交 | `rewrites` 分支的 `cc5864c3c561e3b0c3f20d99bc7c9972121ac0f7`，父提交为已发布的 `0.1.1` 产物 `d76ebcb` |
| 不可变标签 | `rewrites-v0.2.0` → `cc5864c3c561e3b0c3f20d99bc7c9972121ac0f7` |
| 干净构建 | 在已推送的干净 `main` 上执行 `node rewrites/build.mjs release`，manifest 记录 `source.dirty: false` 和源码提交 `c08fbcc…` |
| 产物校验 | tag 下 14 个交付文件（含 `MANIFEST.json`）逐项获取；manifest 记录的 13 个文件 SHA-256 全部一致，执行引用均指向 `rewrites-v0.2.0` |
| 稳定分支 | 先推送 tag 并完成上述校验，再将 `rewrites` 从 `d76ebcb` 快进到 `cc5864c`；稳定分支文件与 tag 文件逐字一致 |
| 模块命名 | `china-mobile-ad-clean` / `ChinaMobileAdClean`；`china-unicom-ad-clean` / `ChinaUnicomAdClean`；包内同时保留 `google-captcha` `0.1.1` |
| QX 订阅 | 用户已保存两条远程引用：`https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/quantumult-x/rewrite/china-mobile-ad-clean.snippet` 与 `.../china-unicom-ad-clean.snippet`；QX 自动刷新并加载，标签分别为 `ChinaMobileAdClean`、`ChinaUnicomAdClean`。缓存片段中的执行引用均指向 `rewrites-v0.2.0`；设备缓存的两个 JS 与发布产物 SHA-256 完全一致（`fc72656f…`、`11778662…`），`match_rewrite` 对 `getNavigation` / `fuInter` 均 1 ms 命中 |

远程产物快照与原 `0.1.1` tag 均保留；本轮未改写已有发布标签，未更改分流分支。

### RW-08 / RW-09：v0.2.1 发布记录

同一日按相同流程发布 `0.2.1`，用于移除图标 base64 内嵌与三端重复配置：

| 项目 | 结果 |
| --- | --- |
| 源码提交 | `main` 的 `2d480c2656ce7d45adeb7478a8b793a4628d202d`（提交 `refactor(rewrites): publish Unicom tab icons as assets`） |
| 发布产物提交 | `rewrites` 分支的 `c1da0766332e2e647b8e6751d174fafbeae9588e`，父提交为 `0.2.0` 产物 `cc5864c` |
| 不可变标签 | `rewrites-v0.2.1` → `c1da0766332e2e647b8e6751d174fafbeae9588e` |
| 干净构建 | 从已推送且干净的 `main` 执行 `node rewrites/build.mjs release`；manifest `source.dirty: false`，`source.commit` 为 `2d480c2…` |
| 版本 | 包版本 `0.2.1`；`china-unicom-ad-clean` 模块 `0.1.1`；其余模块版本保持不变 |
| 产物校验 | tag 下 18 个交付文件（含 `MANIFEST.json`）逐项获取；manifest 记录的 17 个文件 SHA-256 全部一致，含四张独立 PNG（3033/2649/3833/4062 字节） |
| 体积与去重 | 联通模块 JS 约 21 KB、Surge/Loon 配置约 2.4/2.2 KB、QX snippet 约 2.2 KB；源码与配置中不再出现 PNG base64 或 `unicompure` 图片 mock 规则 |
| 稳定分支 | 先推送 tag 并验证全部远程文件，再将 `rewrites` 从 `cc5864c` 快进到 `c1da076`；GitHub API 已核对稳定分支文件与 tag 文件逐字一致 |
| QX 订阅 | 订阅 URL 未变，仍指向 `rewrites` 稳定分支；需在 QX 重写资源页刷新一次才会从 `0.2.0` 缓存切到 `0.2.1` |

`0.2.1` 的图标资源地址为 `https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v0.2.1/assets/china-unicom-ad-clean/<filename>.png`；`0.2.0` 的旧 tag 和旧产物保持不变。

## RW-10：12306 广告列表

**2027-01-02，Railway12306AdClean 0.1.0，QX 本地测试版已接入，未发布。** 用户要求三端自管；原独立订阅和开屏合集的脚本缓存都与 [@ddgksf2013 的固定版本](https://github.com/ddgksf2013/Scripts/blob/14f55c382e175702e65fe0bc2141c7b108c43e2a/12306.js) 逐字节一致。接管原因是统一维护，不是认定上游失效。参考其广告位返回结构独立实现，不引入第三方脚本、运行时依赖或额外请求。

- 仅匹配 `ad.12306.cn` 的 HTTP/HTTPS 默认端口、完整路径 `/ad/ser/getAdList` 和可选查询参数。不匹配路径后缀、其他子域或非默认端口；只为该精确主机声明 MITM，不增设分流。三端配置和 [单文件 JS](../rewrites/js/railway-12306-ad-clean.js) 都检查 URL。旧 `quantumult-x/` 目录的历史响应阶段配置不是本模块的入口。
- [QX](https://github.com/crossutility/Quantumult-X/blob/d4ca3b60a0e6c5c6699f5f151dd81e181dcd8883/mcp-script-manual.md#script-analyze-echo-response) 用 `script-analyze-echo-response` 等待请求体，返回顶层状态行、头与正文。[Surge](https://manual.nssurge.com/scripting/http-request.html) 和 [Loon](https://nsloon.app/docs/Script/script_api/) 用 `http-request` 读取请求体，返回嵌套的 `response` 和数字状态。三端返回同一业务 JSON；不写持久化、不记录请求内容。
- `placementNo` 严格按字符串匹配。`0007` 用兼容占位材料与 `skipTime: 1`，`G0054` 返回 `materialsList: [{}]`；其他广告位、正文为空、损坏、非文本或长度超过 65536 个 JS 代码单元时，在目标广告接口本地返回 `code: "00"` 与无广告消息。HEAD 不返回正文。QX 的 echo 是终止阶段，不依赖空对象转发；接入边界由原生 URL 规则保障。
- 接入前核对旧规则与脚本来源。QX 用新片段**原位替换**独立上游，`opt-parser=false`；在原开屏合集的 `out` 合并 `12306.js`，`outhn` 合并 `ad.12306.cn`。保留其他筛选与原有精确直连。不要用 `out=12306`，它会误删附带分流；`out=getAdList` 还会误删其他服务的重写。检查新脚本实际已载入且唯一命中、合并后该域名可解密、分流结果未变。Surge/Loon 分别检查既有拦截和订阅，避免双重接管。
- [离线测试](../rewrites/tests/railway-12306-ad-clean.test.mjs) 验证 URL 正反例、三端单次回包、异常回退、本地/版本化引用以及不增设路由。失败仅恢复这次改动的订阅和筛选，保留其他已生效的调整。

**QX 本地实机验证（2027-01-02）**：原位替换并手动刷新后，已读回与源码逐字节一致的 JS，匹配器确认目标路径由新模块处理，`getAdListV2` 和其他主机不命中。开屏合集的第一批变更只去掉对应脚本和域名，原精确直连保留。接入前和接入后分别以 13 组构造样例在 QX 实际引擎回放，均通过。另从 iPhone WebKit 经隧道发出一次 GET 和两次仅有模拟广告位的 POST；均观察到新脚本执行、正常结束且未额外联网，返回结构与预期一致。用户随后确认铁路 12306 客户端冷启动无开屏广告，首页和查票正常；未验证登录、购票或支付。Mac Surge CLI、Surge/Loon 实机及公开发布尚未完成。

**开屏合集兼容性**：额外在 QX 设备侧合并收窄一条跨业务 `version/notice` 匹配、7 个银行相关主机及 1 个宽 IP 通配项。实际缓存共 483 条重写、428 项主机声明，原 6 条附带分流不变；运营商的 `startInit`、`accountListData` 排除继续生效。通过匹配器确认此前构造的版本/通知样例不再被截断，具体广告路径仍按原规则处理。这是客户端订阅参数调整，不把完整上游或个人设置纳入发布包。

## RW-06：Safari 超级搜索

原 QX 规则在没有附加参数的 `?q=hello` 上截断末字符，还会把 `apple+zhihu` 的尾部误判为 `zh`；有道和知乎的 4 个目标使用 HTTP。旧 Loon 插件属于不同的问题，本次不改。

- [QX 原生配置](../rewrites/configs/quantumult-x/safari-search.conf) 只声明 `duckduckgo.com`，完整匹配 `https://duckduckgo.com/?q=` 后的非空值。37 组前后缀、8 个需后续参数的地区入口、最后 Google 兜底共 83 条 302，不添加 JS、全局路由或其他解密域名。没有该转发需求时可以不安装。
- 指令完整匹配一个词，支持 `+` 和 `%20` 分隔，多个词保留原编码，前后均匹配时前缀优先。保留原目标及 4 个京东/淘宝 App 跳转；仅将 4 个 HTTP 目标升级至 HTTPS。`sg` 地区链接沿用原映射，未修改商店行为。
- [离线用例](../rewrites/tests/safari-search.test.mjs) 覆盖所有口令、组合优先级、特殊编码、普通词和非目标 URL。接入需在原位置替换旧订阅，`opt-parser=false`，不可与旧兜底叠加。切换后手动刷新资源，检查实际 83 条缓存和匹配器返回的 302；回退仅恢复该资源原行并刷新。原生配置的 JS 正则模拟不等于客户端验收。

**2027-01-02 QX 本地接入**：`SafariSearch` 0.1.0 在原订阅位置加载，实际缓存中的 83 条 URL 规则与源码顺序和内容一致。11 组隧道匹配检查通过，包括无后续参数、单字符、中文编码、多词、前后缀和非命中对照。`?q=hello` 现在保留完整 `hello`，`apple+zhihu` 不被截成知乎指令。另用 WebKit 打开 `yd+apple`，确认进入有道 HTTPS 页面且搜索词完整。没有访问全部目的站，未发布稳定入口。

## 有明确触发条件再处理

| 编号 | 项目与状态 | 已确认事实 | 触发条件及最小处理范围 | 验收条件 |
| --- | --- | --- | --- | --- |
| RW-04 | 高德＋AdBlock：待症状核实 | 高德资源附带 `optimus-ads.amap.com → direct`，实际匹配广告拦截规则并走 `reject` | 出现可复现的开屏卡顿或加载异常后，核实直连是否确为依赖；没有症状就维持拦截，不能仅因上游写了 direct 就加白名单 | 对照验证问题与该域名策略的因果关系；必要例外通过现有分流补丁与 expectations 维护 |
| RW-05 | 京东比价：待确认多端同步需求 | QX 使用 `wf021325/qx` 的请求、响应两个入口；[旧 Loon 插件](../loon/plugins/JD_Price.plugin) 使用 `githubdulong/Script` 的单响应入口 | 确需三端同一功能时，先统一上游选择和对应配置；仅缺失的客户端适配才本地维护，JS 仍优先上游 | 声明并验证目标客户端、App 版本及比价流程；不能用同名插件或相同 URL 代替功能验收 |
| RW-06 | Safari 超级搜索：Loon 需求待确认 | [QX 缺陷已独立处理](#rw-06safari-超级搜索)；[旧 Loon 插件](../loon/plugins/Q-Search.plugin) 的 302 排列与 Loon legacy 格式不同 | 仅在确需继续使用该 Loon 文件时复核该端配置，不由 QX 结果推断 | Loon 配置可加载，代表搜索指令及默认跳转正确 |
| RW-07 | 知乎＋开屏合集：低优先观察 | 同一开屏响应引用不同脚本；`https://api.zhihu.com/commercial_api/launch_v2` 当前先被知乎请求阶段 `reject-dict` 截止，未进入响应重写 | 只有出现相关广告遗漏、业务异常或准备调整请求规则时，才复核这组遮蔽关系；不因响应脚本不同就迁移整个知乎模块 | 在目标请求的完整请求/响应链中确认实际负责者，验证相关首页与广告行为 |

## 保持上游，不列入迁移范围

- 上一轮 13 项重复记录中，11 项属于相同或等价行为，2 项为酷安和知乎的动作/脚本差异。Keep、百度网盘、闲鱼、菜鸟/高德 AMDC、微信小程序与合集的相同规则，没有证明造成错误；QX 首条命中也不意味着重复脚本都会执行。不能为这些重复维护整份 fork。12306 因另有三端自管需求，单列 RW-10。
- 开屏合集中的 TestFlight 历史规则当前被 `-testflight.apple.com` 明确排除，保持即可；不为让历史条目生效而增加解密域名。
- Google 重定向的 `https://www.google.cn/` 已能匹配 302；WeatherKit 当前实机入口也能匹配。未发现的问题不作为迁移理由。
- SiriLLM、Sub-Store、BoxJS、YouTube、贴吧及其他上游模块，不因原生规则数量、脚本复杂度、可跨端表达或使用了哪种 Env 而迁移。没有运行故障或明确同步需求时继续直接引用上游。
- 已停用的 RevenueCat、旧网易云、旧闲鱼订阅不影响当前启用规则，暂不恢复或迁移。

## 后续实施记录要求

对每个明确问题分别补充复现证据、采用的上游版本、最小变更范围和验收结果；若通过现有配置或上游更新即可解决，关闭事项，不新增自维护模块，除非用户明确要求限定范围自维护。接管时记录理由、替代范围和回归上游条件，再按目录与框架约定实现。本地测试、实机真实请求与受控回放分别记录，不将任一结果扩展到未测试的客户端或场景。
