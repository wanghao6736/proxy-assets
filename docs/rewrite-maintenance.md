# 跨客户端重写维护规范

决策日期：2026-12-30。适用于本仓库新建或主动接管维护的 Surge、Quantumult X、Loon HTTP 重写。

**上游优先、按需接管。** 有上游维护且运行正常的重写继续直接使用；仅对已确认的失效、影响所需功能的 hostname 问题、规则冲突或明确的多端同步需求做最小范围处理。先确定是否需要接管，再选择实现能力：原生动作优先，纯内容转换可不带框架，常规辅助能力用 Chavy Env，复杂模块按需用 `@nsnanocat/util`。

上一轮批量迁移已撤回；当前自维护范围包括 GoogleCAPTCHA、ChinaMobileAdClean、ChinaUnicomAdClean 与 Railway12306AdClean（各含一份共用 JS 与三端配置），以及只使用 QX 原生 302 的 SafariSearch，详见 [目录入口](../rewrites/README.md) 与 [处理清单](rewrite-follow-up.md)。构建器按显式模块清单统一准备含 JS 或纯原生模块，当前未安装通用框架，也未建立重写发布 CI。重写产物手动发布到独立分支；实际发布和实机验收结果分别记录，不能仅凭生成远程 URL 判断已经发布。

## 1. 范围与职责

- 默认直接使用上游订阅及其客户端适配。对已确认需要自维护的同一功能，只维护一份业务逻辑；目标客户端共用该 JS，仅保留必要的宿主适配与原生配置差异。
- 环境库负责 HTTP、存储、日志等公共 API 适配；它不负责统一配置语法、MITM、规则优先级或所有重写结果语义。
- 原生拒绝、跳转、固定响应足以完成的功能直接使用客户端能力，不为了统一而添加 JS。
- Mihomo 的配置覆写脚本仍归 `mihomo/overrides/`，不视为本规范中的 HTTP 重写宿主。定时任务、订阅转换、QX 资源解析器也不自动套用本规范的入口和结束方式。
- 现有第三方订阅继续由上游维护。规则原生、相同重复、可转换三端、框架不同或减少依赖数量，都不是接管理由；旧 `quantumult-x/js/`、`quantumult-x/rewrite/` 和 Loon 插件不批量改造。

### 1.1 接管条件与处理顺序

| 情况 | 默认处理 |
| --- | --- |
| 上游维护、实际使用正常 | 直接引用上游，不复制到本仓库重新发布 |
| 所需功能被 hostname、订阅选择、顺序或分流冲突影响 | 先修对应配置；范围限于已确认的问题，JS 保持上游 |
| 明确需要多个客户端功能一致 | 先统一上游选择并使用其对应客户端配置；仅缺失的配置适配由本仓库维护 |
| 上游确有可复现失效，或必要功能无法由上游和配置满足 | 才接管必要规则或 JS，记录原因、来源版本和替代范围 |
| 用户明确要求自维护一个范围可控的小模块 | 限定接管边界，保留合适的上游适配，验证三端行为；不扩展到其他正常模块 |
| 仅重复、规则数量多、版本不同，或尚无症状的冲突 | 记录观察和触发条件，不自动迁移或重写 |

处理前记录当前配置证据、受影响功能和验收条件。客户端显示启用、缓存存在、规则匹配成功，都不能单独证明实际功能正常；仓库旧模板的问题也不能倒推实机配置有故障。相同规则不等于脚本会重复执行，被有意排除的域名不应为“覆盖完整”而开启解密。

优先顺序是：确认需求和故障 → 修正配置或采用上游已提供的适配 → 必要的最小配置补丁 → 确需时接管 JS。接管时说明为什么前面的方法不足；上游修复或提供等价能力后，评估撤销本地补丁、回归上游。清单中的待核实事项不等于已批准迁移；实机更改遵循用户明确授权范围。

### 1.2 简单脚本按需维护

简单指行为与风险边界可说明、可验证，不只是代码短。明确的自维护需求可以采用单文件：三端共享业务及适配，限定目标 URL、重试/超时、参数和异常出口，补与这些边界对应的测试。已有合适的上游宿主适配就保留，不为套用 Env/util 重写，也不从单个模块另造通用框架。

GoogleCAPTCHA 的 hostname 冲突本可只改配置；本次接管源于用户明确要求同步三端并自维护限定版，仅处理 `www.google.com` 的目标搜索状态。策略选择保留上游多候选机制：默认不限定地区，去重并排除内建策略后随机最多 20 个，可用正则收窄；不擅自固定地区名单。它不是上游失效的证明，也不构成其他模块的接管授权。未来若不再需要这些行为，或上游提供等价范围，可评估回归上游。

### 1.3 JS 与配置文件头格式

参考旧目录 [coolapk.js](../quantumult-x/js/coolapk.js) 的块注释及对齐字段风格，只统一新维护模块，不批量改旧文件。JS 使用一个顶部块注释，按顺序写英文 `@Name`、`@Source`、`@Updated`、`@Version`；来源值只放固定源码 URL，修改日期与人员合并，不重复仓库链接、联系方式、许可或安装规则。许可全文仍在根目录 [LICENSE](../LICENSE)。

```js
/*
@Name      GoogleCAPTCHA
@Source    https://github.com/NobyDa/Script/blob/e28453c223da9784020a8c6ecbc4ffa31c0d71f7/Surge/JS/Google_CAPTCHA.js
@Updated   2026-12-30 @wanghao6736
@Version   0.1.1
*/
```

三端配置使用英文头部，客户端识别的 `#!name`、`#!version`、`#!desc` 原生键连续置于文件最前；来源和修改信息使用 `# @Source:`、`# @Updated:`，放在全部 `#!` 字段之后，值与 JS 一致：

```ini
#!name=GoogleCAPTCHA
#!version=0.1.1
#!desc=Google CAPTCHA retry for www.google.com searches.
# @Source: <same pinned source URL as the shared JS>
# @Updated: 2026-12-30 @wanghao6736
```

Loon 的 `#!input` 等功能字段紧接 `#!desc`，保持 `#!` 元数据连续，不能为格式统一删除或用普通注释、空行隔开。本机 Surge 对照测试确认，普通 `#` 注释会终止头部识别，随后出现的版本与描述不会进入 `module show` 的 Header；单纯语法检查无法发现此问题。模块版本取三段式数字，同一模块的配置与 JS 保持一致；纯原生模块以第一份配置的头部为基准，其他配置保持一致。包版本另在 `rewrites/modules.mjs` 声明，本地/远程阶段写在产物目录与 manifest，不写进功能描述。没有上游来源时可省略来源行，额外字段按需添加。保留上游已有的版权声明和必要 NOTICE；单独发布 JS 时随产物提供许可证全文。

## 2. ENV 框架决策

以下选型仅适用于已确定需要自维护的模块，不要求正常的上游成品更换框架，也不要求为了验证方案而各创建一个 Env/util 模块。

### 2.1 选型

| 候选 | 适配方式与限制 | 决定 |
| --- | --- | --- |
| 客户端原生动作 | 拒绝、跳转、固定响应及可用的原生内容修改 | 能表达目标行为时优先使用；ChinaUnicomAdClean 的域名阻断、开屏与静态资源规则采用原生表达 |
| 无环境库的共享 JS | 只处理本次请求/响应，不需要额外 HTTP、存储或通知 | 纯转换默认采用，仅保留必要的输入输出适配；ChinaMobileAdClean、ChinaUnicomAdClean 均采用此方案处理需要双层 JSON 或 HTML 内容转换的接口 |
| 被接管脚本现有的薄适配 | 上游已提供所需宿主能力，范围明确且可以测试 | 可沿用；GoogleCAPTCHA 的 `NobyDa_Tools` 已适配三端，无需再叠加 Env.js |
| [chavyleung `Env.js`](https://github.com/chavyleung/scripts/blob/master/Env.js) | 已提供三端适配、Promise HTTP、JSON/嵌套存储及 QX HTTP 响应的 `bodyBytes` 透传 | 常规 JSON/文本功能需要这些辅助能力时采用 |
| [`@nsnanocat/util`](https://github.com/NSNanoCat/util) | 模块化 JS，提供三端平台、HTTP、存储、通知和结束处理；重写阶段语义仍需验证 | 复杂模块确实受益于按需组合、共享适配或字节类型转换时采用 |
| [NobyDa 巴哈脚本尾部的 Env](https://github.com/NobyDa/Script/blob/master/Bahamut/BahamutDailyBonus.js#L334) | 明确修改自 Chavy Env，并带动画疯 User-Agent、自动 Cookie 等业务定制 | 不直接抽取为仓库通用框架 |
| [Sub-Store `ProxyUtils`](https://github.com/sub-store-org/Sub-Store/tree/master/backend/src/core/proxy-utils) | 面向代理节点解析、转换和处理，依赖其项目上下文 | 不作为 HTTP 重写环境库 |
| 历史项目里的 `ENV` / `$Storage` 副本 | 版本和修改来源分散，需要分别追踪 | 不作为新代码的默认依赖来源 |

“简单/复杂”按需要的能力判断，不按代码行数、接口数量、App 名称或是否使用 async 判断。Chavy 已能处理多个 HTTP 请求、持久化和请求/响应两个入口；出现这些能力不意味着必须升级 util。protobuf/gRPC 的协议编解码仍由专门的协议库承担，util 只帮助处理宿主差异。

三端共用业务、锁定版本和集中测试是两条路径的共同要求。Chavy 在源码中只保存一份固定 commit 的实现，构建时嵌入；util 使用精确包版本并按能力导入。按模块选择，一旦选择就由三端共同使用；不能给 QX 用 Env、Surge 用 util 而重新分裂业务代码。同一自维护模块的入口保持同一方案，一个 bundle 最多包含一种环境库。

两者都不能消除重写阶段的差异：Chavy 的 `done` 主要原样传递结果，util 的 QX 输出则会筛选字段，后者并非总是更合适。尚无本仓库的包体积、耗时或内存对照，不能宣称 util 更轻、更快或更稳定。已有 Env 模块不因代码变多就换库；只有新能力确实减少适配成本且通过相关测试时才迁移。

上游 [`package.json`](https://github.com/NSNanoCat/util/blob/main/package.json) 与 [CHANGELOG](https://github.com/NSNanoCat/util/blob/main/CHANGELOG.md) 在本次核查中给出 `2.7.7`（变更记录日期 2026-12-09），作为首次接入的候选基线。本次未取得 npm 制品，未完成安装或兼容测试；首次实现必须确认实际可获取的版本及内容，再锁定精确版本和 lockfile integrity，不能声称已经验证 `2.7.7`。

Chavy 尚未作为新维护体系中的集中依赖引入；首次接入时选择并记录确切上游 commit、文件摘要和本地修改。使用原版 Chavy Env，不从巴哈等业务脚本尾部抽取带专用默认值的副本。

`@nsnanocat/util` 声明 [Apache-2.0](https://github.com/NSNanoCat/util/blob/main/LICENSE)；Chavy 仓库声明 [GPL-3.0](https://github.com/chavyleung/scripts/blob/master/LICENSE)。依赖和接管脚本保留各自的许可证、署名及修改来源，不能用本规范为旧文件统一改许可证。

### 2.2 使用方式

1. Chavy 原文、许可及来源集中放 `rewrites/vendor/chavy-env/`，锁定 commit。util 在 `rewrites/package.json` 中声明精确版本并提交 lockfile；只在有实际使用模块时添加依赖。构建工具同样锁定，CI 使用 `npm ci`。
2. 可直接执行的独立脚本放 `rewrites/js/`，无需 ESM、构建或包文件。确需引入依赖时，源码使用 ESM JS，共用 esbuild 单文件构建与发布流程；不要同时手改源码和生成文件。原版 Chavy 不是 ESM，按需通过 `lib/env.js` 的小型构建桥接/注入接入，保留原文及修改记录；不能假定未经处理就有可导入的 export。
3. util 使用通用 ESM 出口和 browser 构建条件，排除 Node 条件出口。Chavy 原文有受平台判断保护的 Node 分支：不得在客户端执行这些分支或加载 Node 依赖。两条路径都检查构建依赖图及三端模拟执行，不能仅凭源码出现 `require` 就判失败，也不能盲目标记 external 让客户端承担加载。
4. 输出独立单文件脚本，不依赖客户端 npm、ESM 加载器或 Node.js。只打包本模块选中的框架，不让公共入口隐式导入另一套；两套框架共用目录和发布分支，不建立两条发布流水线。
5. 不在客户端运行时下载后 `eval` 框架，不逐业务文件维护压缩 Env 副本，不在同一 bundle 混用 Env 和 util。默认不开启无需求的 BoxJS、通知、持久化或额外 HTTP。
6. 库缺失的必要宿主输入输出适配集中在 `rewrites/lib/runtime.js` 补足，按需使用且不强制引入任何环境库；不要再造一个包揽两套框架全部 API 的第三套 Env。语法目标按声明支持的最低客户端引擎确定。

### 2.3 不能交给框架猜测的边界

| 边界 | 项目规则 |
| --- | --- |
| 结束与结果 | 明确区分原样放行、修改请求、修改响应、请求阶段合成响应；由入口适配宿主需要的结果形状 |
| QX 字段 | 上游当前 [`done.mjs`](https://github.com/NSNanoCat/util/blob/main/lib/done.mjs) 会筛选 QX 输出字段，`path` 不在其保留集合；需要此字段时必须在集中适配层处理并验证，不能直接交给库后假定有效 |
| 合成响应 | 不能把响应阶段的结果对象照搬到请求阶段；例如 Surge 的请求脚本需要相应 `response` 包装，详见[官方手册](https://manual.nssurge.com/scripting/http-request.html)；其他客户端按各自当前手册和实测输出验收 |
| 文本与二进制 | 入口区分文本和字节，不通过字符串往返转换二进制；QX `bodyBytes` 使用 ArrayBuffer，TypedArray 子视图必须保留 byteOffset / byteLength 范围 |
| 参数 | 在入口统一解析、校验类型和范围后交给业务逻辑；QX URL 变量与 Surge/Loon 的 `$argument` 不直接等同 |
| 存储 | 只依赖已验证的读写能力；不假定三端 `removeItem`、`clear` 行为一致，不清空宿主全部存储 |
| HTTP | 超时、重定向、状态码、策略指定和二进制返回分别验证；不假定环境库返回的是完整浏览器 Fetch Response |

QX 手册以设备提供的 `get_script_manual` 为准，公共示例见[官方仓库](https://github.com/crossutility/Quantumult-X)。本次设备手册明确了无 body 的情形、`bodyBytes` 类型及 URL 变量机制；旧版本支持情况必须另行核实。

### 2.4 结合当前重写的划分

以下依据 2026-12-30 读取的 QX 实机重写缓存和当时查阅的上游源码。缓存用于确认引用、规则数量和阶段，上游源码用于判断实现；上游源码不必等同于设备缓存脚本。本表仅供确需接管时选型，不代表已经重写或完成三端验收，也不是全部启用脚本的源码审计。

| 当前资源 | 已确认的结构 | 处理建议 |
| --- | --- | --- |
| SafariSearch、Google 重定向 | 前者 83 条原生 302，后者 1 条，均无 JS | 搜索词截断、口令边界及 HTTP 降级通过 QX 原生配置修复（[RW-06](rewrite-follow-up.md#rw-06safari-超级搜索)）；Google 重定向保持上游 |
| GoogleCAPTCHA | 上游已有三端策略查询、HTTP 与存储适配；原逻辑非 200 即重试，最多 20 个候选 | 首个明确授权的自维护模块，沿用适配，仅 `www.google.com` 搜索；默认不限定策略地区，随机最多 20 个候选、5 秒等待预算；本地测试不等于实机验收 |
| ChinaMobileAdClean（中国移动去广告） | 旧 `Yuheng` 脚本不支持 12.6.0 的 `x-pen: 14` 与新路径，且开屏合集请求级 `reject-200` 抢占 `startInit` 导致旧缓存残留 | 已按免重装方案自维护单文件无框架共用 JS（纯 JS AES-CBC/MD5），在响应阶段净化 `startInit` 等 15 个接口并重算 `r-token`，不手写 `Content-Length`；QX 配合 `#out=startInit` 解除请求级抢占 |
| ChinaUnicomAdClean（中国联通去广告） | 上游 7 条 jsonjq、3 条拒绝动作，无 JS；实抓发现 `getclientconfig.htm` 为双层 JSON、WebView 含硬编码兜底卡片，底栏需按 `fuInter` 动态覆盖，原轻量规则无法完整处理 | 已按明确需求自维护无框架单文件共用 JS 与三端原生域名/请求规则，覆盖开屏覆写、首页、服务页、「我的」页和底栏，不引入通用框架 |
| 开屏合集 | 498 条重写中 471 条原生动作、27 条脚本动作 | 继续上游；对确认的冲突仅处理相关条目，不接管整个合集 |
| Railway12306AdClean（铁路 12306） | [参考行为](https://github.com/ddgksf2013/Scripts/blob/14f55c382e175702e65fe0bc2141c7b108c43e2a/12306.js)：按广告位 `placementNo` 合成 JSON | 按明确的三端统一需求自管；一份无框架 JS，仅适配 QX 和 Surge/Loon 的请求回包格式。范围、异常与验收见 [RW-10](rewrite-follow-up.md#rw-1012306-广告列表) |
| 京东历史比价 | [当前源码](https://github.com/wf021325/qx/blob/master/js/jd_price.js)已使用 Env，包含请求捕获、持久化、额外请求和 HTML 修改；作者只声明已测试 QX | 保持 Env；多个阶段不构成迁移 util 的理由，另补实际三端验收 |
| 贴吧去广告 | 原生规则之外引用 [tieba-proto.js](https://github.com/app2smile/rules/blob/master/js/tieba-proto.js)，源码包含 protobuf-ts、bodyBytes 和字节视图输出 | 保留上游；若接管二进制处理，优先评估 util 配合协议库，原生部分不改成 JS |
| YouTube 去广告 | 引用 [Maasea 的打包脚本](https://github.com/Maasea/sgmodule/blob/master/Script/Youtube/youtube.response.js)，包含字节与协议处理 | 保留上游；自维护协议模块时属于 util 候选，不能由换框架推导 QX 兼容性 |
| WeatherKit | 请求头、响应体及合成响应共 6 条脚本规则，引用同版 request/response bundle | 保持上游配套发布；真正接管公共配置和多入口实现时再评估 util |
| SiriLLM | request/account/image/web 四个入口；[当前上游源码依赖](https://github.com/SirilLM/siri-llm/blob/main/package.json)已有 util | 保留上游体系；自定义复杂功能沿用模块化路径，无需改回 Env |
| B站 Lite | 当前配置为 1 条拒绝、7 条响应脚本，没有 gRPC 路径 | 当前继续上游；确需接管时先确认实际能力，不因“B站”名称归为复杂 |
| 小红书、微博、知乎、百度网盘等 | 已确认引用和重写阶段，但未完整审核当前脚本实现 | 暂不定框架；接管时先读源码与实际数据，不能从接口数量或脚本名称直接下结论 |
| Sub-Store、BoxJS | 通过合成响应入口提供完整上游应用 | 作为第三方成品维护，不纳入自有 Env/util 改造清单 |

除已明确授权落地的 GoogleCAPTCHA、ChinaMobileAdClean、ChinaUnicomAdClean 外，本表其余条目仍为条件性选型参考，不是迁移清单；具体问题及触发条件见 [待处理清单](rewrite-follow-up.md)。遇到真实需求后再从最小能力开始实现。

## 3. 目录约定

当前 `rewrites/` 有说明入口、`js/` 共用脚本、三端 `configs/`、`tests/`、模块清单 `modules.mjs` 和无 npm 依赖的 `build.mjs`。构建器只准备清单登记的模块，不打包框架。以下其他目录按实际需要创建。

```text
main 分支
  rewrites/
    README.md                         # 目录职责、准备命令与资源索引
    js/<id>.js                        # 可直接执行的共用 JS，统一存放
    package.json / package-lock.json   # 实际引入构建依赖时才创建
    modules.mjs                       # 模块、输入输出白名单、测试与独立包版本
    build.mjs                         # 模块测试、Surge 语法检查及本地/远程引用切换
    src/<id>.response.js               # 只有确需构建时才使用，一份跨客户端业务逻辑
    src/<id>.request.js                # 仅确有请求阶段处理时增加
    lib/runtime.js                    # 必要的宿主边界适配，不强制导入环境库
    lib/env.js                        # Chavy 的构建接入桥接，按需创建
    lib/<name>.js                     # 确有复用的业务逻辑；不为单一函数强制拆分
    vendor/chavy-env/Env.js            # 集中保存的固定 commit 原文
    vendor/chavy-env/LICENSE           # 上游许可
    vendor/chavy-env/UPSTREAM.md       # 来源 URL、commit、摘要及本地修改记录
    configs/surge/<id>.sgmodule        # Surge 原生配置模板
    configs/quantumult-x/<id>.conf      # QX 原生配置模板
    configs/loon/<id>.plugin           # Loon 原生配置模板
    assets/<id>/                      # 确有需要的固定响应等数据
    tests/                            # 业务测试、宿主模拟与脱敏 fixtures
  docs/rewrite-maintenance.md          # 本规范
  docs/rewrite-follow-up.md            # 处理清单、证据、触发条件与验收范围
  AGENTS.md                           # 维护入口及硬约束
  dist-rewrites/local/                # 本地测试包，不提交 main
  dist-rewrites/release/              # 远程发布候选包，不提交 main

rewrites 产物分支及对应发布 tag
  js/<id>.js                          # 直接执行的共用脚本
  js/<id>.response.js                  # 三端共用的独立脚本
  js/<id>.request.js                   # 按需生成
  surge/modules/<id>.sgmodule
  quantumult-x/rewrite/<id>.snippet
  loon/plugins/<id>.plugin
  assets/<id>/                        # 按需生成
  licenses/                           # 已打包依赖的许可及必要 NOTICE
  LICENSE                             # 仓库许可全文
  MANIFEST.json                       # 本次重写发布来源、文件摘要和验证范围
```

- `<id>` 使用稳定的小写连字符名称，采用 `<应用>-<用途>` 形式，不只用应用名（如 `china-mobile-ad-clean`）。文件路径是外部订阅接口，发布后不随意改名。
- 配置适配不需要创建 JS 或引入环境库；独立小脚本统一放 `js/`，三端引用同一个文件，不分客户端复制。需要多个入口复用时再提取到 `lib/`。
- 三端配置模板分别维护，只替换版本、脚本基址等明确占位符，不先建立跨客户端配置 DSL 或自动语法转换器。
- 原有顶层 `surge/`、`quantumult-x/`、`loon/` 中的完整 profile 保持现有职责，按需引用新产物；不再向旧 QX 专属 JS 目录添加新的共用业务脚本。
- 重写构建输出必须是 `dist-rewrites/`，不能放入规则构建使用的 `dist/`，也不能占用现有 `MANIFEST.json` 的含义。
- 保留 `rewrites/node_modules/`、`dist-rewrites/` 忽略项供未来按需使用。只公开与维护有关的规范、清单和模块内容，不整体公开既有本机文档；不为镜像全部上游建立缓存副本目录。

## 4. 产物准备、版本与发布

构建器优先验证 Quantumult X（QX）片段，执行通用离线测试并准备两种交付包。默认构建和发布无需 Surge CLI。发布使用独立的 `rewrites` 分支和不可变版本标签，当前由人工串行执行，尚无远程发布 CI。正常使用的上游资源仍由其自身维护与发布。

```sh
# 测试一次，生成本地测试包和远程发布候选包
node rewrites/build.mjs

# 只准备其中一种，也会先测试
node rewrites/build.mjs local
node rewrites/build.mjs release
```

`rewrites/modules.mjs` 导出包版本 `releaseVersion` 和 `modules` 清单。每项登记稳定 `id`、`configurations` 输入/输出路径对，以及按需提供的 `js`、`adapter`、`assets` 和 `tests` 列表；纯原生模块省略 `js` 和 `adapter`。当前清单显式登记 GoogleCAPTCHA、ChinaMobileAdClean、ChinaUnicomAdClean、Railway12306AdClean 与 SafariSearch；新增模块须按已确认的维护范围显式加入。

源配置中的脚本使用本地文件名引用，例如 `google-captcha.js`。含 JS 模块的每份配置须至少引用该模块的共享 JS 一次，可在多个规则中重复引用；不允许混入其他脚本。纯原生模块不得含脚本执行引用。构建器先检查模块头部、版本和引用，对各模式的渲染结果运行 [QX 离线检查](../rewrites/qx-check.mjs)，再检查 JS 语法并运行所有登记的离线测试。QX 检查覆盖当前仓库使用的片段格式、精确主机、URL 正则、原生动作、跳转目标和脚本引用；不模拟完整客户端，不读取个人配置。新增语法或扩展主机范围时，先审查需求、扩展校验器及正反例。

默认只需 Node.js 22，不调用 Surge。`node rewrites/build.mjs release --check-surge` 可在 Mac 额外运行真实 CLI 的正反例和最小 profile 校验（以空 profile 合成 `%APPEND%` / `%INSERT%`，不改产物）。仅在显式选择时，找不到工具或检查失败才会中止该次构建。可用 `SURGE_CLI` 指定路径，否则优先应用内路径，再查找 `PATH`。`MANIFEST.json` 的 `validation.quantumult_x_offline` 记录检查状态和数量，`surge_cli` 区分 `not requested`、`not applicable` 和 `passed`，不将未检查写为通过。所有选中的检查通过后才覆盖对应的 `dist-rewrites/<mode>/` 目录。显式白名单只交付清单中的共用 JS（如有）、客户端配置、登记的 `assets/<id>/` 静态资源、根 LICENSE 和 MANIFEST，不复制设备配置、备份、测试 harness 或整个源码目录。

本地包保持文件名引用；远程包根据独立包版本生成 `rewrites-v<releaseVersion>`，替换配置中的 `script-path=` 或 QX `url script-*` 执行引用，同一模块各端指向同一个 JS URL。源码中的 `__ASSET_BASE__` 在 JS/配置中按模式替换：本地包指向 `main` 分支源码下的 `rewrites/assets/`，远程包指向 `rewrites-v<releaseVersion>/assets/`；资源文件必须通过 `modules.mjs` 的 `assets` 输入/输出对显式登记，并随包写入 `assets/<id>/`。注释中的来源和示例引用不参与脚本替换，JS 业务逻辑不变；纯原生配置保持原文。QX 交付文件统一为 `.snippet`，可供本地资源写入和远程订阅使用；源模板仍为 `.conf`。新增模块或调整交付内容时更新包版本，各模块版本仅随该模块内容变化。

每包的 MANIFEST 使用 schema 2，记录真实 HEAD、参与构建文件是否未提交、输入及产物摘要、Node 版本和离线检查项；`modules` 逐项记录模块版本、脚本引用、适配方案、配置输出路径和静态资源输出路径，纯原生模块的脚本引用为 `null`、适配方案为 `native`。未提交内容通过摘要标识，不伪称已包含在 HEAD 中；实机结果仍查阅验收记录，不能由自动测试推导。`release` 表示发布候选，不创建 tag、不推送、不验证尚未存在的 URL，也不修改客户端。

| 位置 | 内容与写入方 |
| --- | --- |
| `main` | 手写源码、原生配置模板、依赖锁、测试、规范 |
| `rules` | 现有分流编译产物；仍仅由 `build-rules.yml` 管理 |
| `rewrites` | 重写构建产物；手动串行发布，保留正常版本历史 |
| `rewrites-v<version>` tag | 指向已验证重写产物提交的不可变发布标签，不是 `main` 的源码标签 |

当前 [rules 发布流程](../.github/workflows/build-rules.yml) 将整个 `dist/` 初始化为孤儿分支后覆盖远端。因此不允许另一个工作流往 `rules` 写 JS 或模块；也不让重写构建顺带重编分流。

重写依赖升级或功能修改通过测试后再发布，不每天抓取最新 JS 自动替换。正式发布从可信、干净且已提交推送的 `main` 构建，同一时间只允许一个发布操作，不能让两个版本相互覆盖。

确需引入框架或依赖时，再增加打包环节；当前单文件不需要 npm 或 esbuild。后续若接入手动触发的 CI，应复用本命令，指定唯一写入方和并发组，并保留以下检查和发布顺序。

**发布验收以 QX 为主。** 可在授权后直接快进 `main`，不要求通过 Mac 中转。先核对变更模块的本地 QX 片段、代表 URL 正反例及脚本回包或跳转行为；本地验收与发布版相同业务内容可复用。发布后核对稳定订阅的真实缓存和版本化脚本，再复测关键路径。记录未完成的客户端检查，不把 QX 验收等同于 Surge / Loon 通过。QX 的资源和配置变更需要用户在 App 内保存，`saved` 不保证载入；如果新引用缓存为空，手动更新对应资源并回读。变更前备份目标行和缓存，不整体覆盖配置。`[mitm]` 仍由用户手动管理。

稳定模块订阅指向 `rewrites` 分支，模块内的 JS、固定响应及设置资源指向**同一不可变 tag**。包版本 0.1.1 中的 GoogleCAPTCHA 使用如下地址，实际发布与验收状态见 [处理清单](rewrite-follow-up.md)：

```text
稳定订阅：
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/quantumult-x/rewrite/google-captcha.snippet

该配置引用的共用 JS：
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v0.1.1/js/google-captcha.js
```

包版本 0.2.0 继续采用同一规则，新增两个模块：

```text
稳定订阅：
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/quantumult-x/rewrite/china-mobile-ad-clean.snippet
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/quantumult-x/rewrite/china-unicom-ad-clean.snippet

对应不可变 JS：
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v0.2.0/js/china-mobile-ad-clean.js
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v0.2.0/js/china-unicom-ad-clean.js
```

包版本 `0.2.1` 继续使用上述稳定订阅，并把联通底栏图标作为独立静态资源发布：

```text
不可变图标资源（示例）：
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v0.2.1/assets/china-unicom-ad-clean/tab_sign_unsel.png

该版本共用 JS：
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v0.2.1/js/china-unicom-ad-clean.js
```

源码中的 `__ASSET_BASE__` 由构建器按模式替换：本地包指向 `main` 分支的 `rewrites/assets/`，发布包指向同一不可变 tag 的 `assets/`。模块登记的 PNG 同时进入产物清单和 `MANIFEST.json` 的摘要，客户端配置无需再承担 base64 图片或图片回显规则。

包版本 `0.3.0` 在这些稳定入口之外增加 12306（三端共用 JS）和 Safari 搜索（仅 QX 原生）。QX 使用以下两条稳定路径，内嵌的 12306 JS 由版本 tag 固定；接入状态见[处理清单](rewrite-follow-up.md)。

```text
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/quantumult-x/rewrite/railway-12306-ad-clean.snippet
https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites/quantumult-x/rewrite/safari-search.snippet
```

手动发布顺序：

1. 审查并提交推送源码与文档，确认目标 tag 尚不存在；在干净源码上重新运行构建，核对 manifest 的源码提交、`dirty: false`、文件白名单和摘要，并扫描敏感内容。
2. 在独立工作目录将 `dist-rewrites/release/` 的白名单产物提交为产物提交。首次建立独立历史；后续以已有 `rewrites` 历史继续提交，不覆盖历史。
3. 创建并推送指向该产物提交的 `rewrites-v<releaseVersion>` tag，逐项获取 tag 下的交付文件、核对 manifest 摘要及所有执行引用。已有 tag 不得重写。
4. 上一步全部通过后，才将 `rewrites` 稳定分支推进到同一产物提交，再核对稳定入口内容、版本和不可变 JS 引用；记录源码提交、产物提交、tag 与验证结果。

先确定 tag 名再生成配置，避免让文件引用尚未计算出的自身提交 SHA。如果中途失败，稳定入口保留上一版；首次发布则不提前创建可订阅的稳定入口。

这样客户端即便缓存旧模块，也继续使用旧模块对应的脚本。稳定分支回滚应恢复整套已验证产物及其旧 tag 引用，不能只换 JS 或只回退配置；保留旧 tag，供仍在缓存旧模块的客户端访问。

上述不可变引用约束针对本仓库维护和发布的 JS/资源。直接引用上游可变 URL 不代表固定了脚本内容；配置补丁应说明其上游依赖，不能用本仓库版本号保证外部 JS 的版本，也不能仅为满足固定版本约定就接管正常上游。确需接管第三方脚本时再核对许可、固定版本及兼容测试。

重写 `MANIFEST.json` 记录真实构建源码提交、发布版本、各模块实际使用的适配方案与依赖、构建工具版本、全部交付文件的 SHA-256 和构建验证范围。当前依赖列表为空，实机验证状态统一标记为本命令未执行；各客户端的实际结果另记在验收文档。将来引入依赖时还需记录 lockfile 摘要，Env 记录 commit/摘要，util 记录精确包版本。文件摘要不包含 manifest 自身；产物 tag 指向发布提交，manifest 不伪造尚未产生的发布提交 SHA。相同输入与锁定工具生成相同业务产物，构建时间等审计信息不注入每份脚本制造无意义变更。

源码中的原生配置、模块清单和构建脚本一并审查提交；产物分支仅交付白名单文件。现有 Python `rulebuild` 的校验不能被视为新重写已经通过校验。

## 5. 编写原则

### 5.1 先定义行为与边界

`rewrites/README.md` 只说明目录职责、准备命令和资源索引。模块的接管理由、行为与参数、最小 MITM、依赖、冲突项及验收记录集中放在 `docs/`，当前模块见 [处理清单](rewrite-follow-up.md) 对应条目，内容较多时再拆分。来源、修改人员/日期及版本保留在 JS 文件头，文档链接该文件即可；仅配置补丁无需虚构 JS 参数或异常处理。

一个接口指定一个主要处理模块。引入新模块前检查现有合集，不把“独立模块＋大全集”自动视为互补。同一请求的请求阶段拒绝或直接响应可能使响应脚本没有执行机会，不能只看相同正则是否重复。

完整域名阻断在现有分流源维护；路径级重写留在模块。确有重写依赖的分流例外应通过现有补丁和 expectations 流程登记，并分别验证三端优先级。客户端原生模块不得悄悄加入全局代理、兜底规则或修改用户策略组。

### 5.2 最小处理范围

- URL 正则锚定协议、转义域名并限定实际接口，不用 `.*` 覆盖整个 App。MITM 仅列所需域名，不为方便启用全局 `*`。
- 通配域名、IP、HTTP/3 行为和证书校验均按实际需求处理，不默认扩大解密范围或全局关闭证书验证。检查已有排除规则是否使模块失效。
- 只改必要字段，保留未知字段、业务状态码和无关请求头；不要仅为格式整齐重建整个响应。
- 只需要 header 时不要读取 body；只有实际需要修改 body 时才配置相应阶段、大小和超时限制。
- 固定返回按接口协议选择空 JSON 对象、数组、空内容或完整固定响应；不能把所有接口统一改成 `reject` 或 `200`。

### 5.3 执行与异常

- 把可测试的内容转换与宿主输入输出分开；业务函数不直接访问 `$task`、`$httpClient`、`$prefs`、`$persistentStore` 或 `$done`。
- 入口对成功、跳过、异常和异步超时均完成一次，统一防止重复完成；不在发起异步请求后提前结束。
- 普通请求/响应修改遇到空 body、非目标 Content-Type、无效 JSON、未知结构或网络异常时默认原样放行，并保留原始字节。先验证数据再修改，不能让部分修改在异常后泄露到输出。
- 合成响应入口必须预先定义自己的失败行为；不能假定每种 echo 阶段的空结果都会回到上游。需要原样放行能力时，先选择支持该语义的客户端阶段。
- QX 的 HEAD 响应、无 body 响应与其他客户端可能不同，不能只用正常 JSON 样本证明兼容。不要手工拼写修改后正文的长度或压缩编码。
- 二进制模块单独处理解压后的字节、protobuf/gRPC framing 和未知字段；不把框架的二进制转换能力当作协议解析器。
- 热路径默认不发额外网络请求、不写持久化、不发通知；确有需要时给出有界超时和缓存策略，禁止无界重试。

### 5.4 参数、状态与日志

默认只使用模块内默认值。需要用户配置时统一采用“内置默认值 < 本模块持久化设置 < 本次调用显式参数”的覆盖顺序；只接收允许的键并校验类型，不把未知键透传。各端配置只负责提供等价参数，解析集中在入口。

QX 的 `$environment.variables`、Surge/Loon 参数机制按版本支持情况分别读取；不要假定 QX 有 `$argument`。BoxJS 是可选入口，只有确实需要时才接入，并遵守同一覆盖顺序。

存储键使用 `proxy-assets.rewrite.<id>.<key>` 命名空间，写入读取失败不能破坏普通流量。结构变化需要明确迁移或重置单个键，不能清空其他脚本数据。

保留上游适配时可只读兼容已存在的设置键。GoogleCAPTCHA 沿用 `$argument` → `GOOGLE_CAPTCHA_REGEX` → `GOOGLE_CAPTCHA.Regex` → 内置默认值，不写入或迁移这些键；空值继续回退，非法类型/正则/JSON 则保留原响应。新建状态仍使用本仓库命名空间。

默认日志只记录模块、版本和必要的错误类别。调试样本、日志及 fixtures 不包含 Cookie、Authorization、订阅 token、证书私钥或真实账户信息；不要在热路径输出完整请求/响应正文。需要关联请求时使用脱敏标识。

## 6. 验收标准

| 层次 | 必须验证的内容 | 不能推出的结论 |
| --- | --- | --- |
| 业务测试 | 正常样本、未知字段保留、非目标内容、异常和原样放行；有实际风险的二进制边界 | 不证明客户端宿主 API 可用 |
| 三端宿主模拟 | 隔离环境加载最终 bundle，检查输入适配、最终完成结果、仅完成一次、超时/错误路径；按需验证 HTTP 和存储 | 不证明设备已加载或 MITM 生效 |
| 配置与产物检查 | 原生格式、URL/脚本引用、阶段、body 选项、MITM、依赖分流、重叠规则；不可变资源可获取；无 Node 运行时依赖 | 不证明 App 当前接口仍相同 |
| 实机验收 | 客户端/系统/App 版本、实际加载资源、代表 URL 的分流/MITM/请求/响应链；登录、首页、搜索、播放等相关场景 | 不证明未测试客户端和版本可用 |

Node 用于构建和测试，不是三端脚本宿主的替代。Chavy 和 util 当前 `done` 的 Node 分支都会退出进程，宿主测试应使用隔离 VM 模拟对应客户端全局对象，不直接调用 Node 分支；纯业务函数则可以直接测试。每个 bundle 只测试其实际选择的环境方案，不要求每个模块同时实现两套框架。

新增共享 JS 时验证三端结果等价。只有一端可实测时，该端可标注已验证，其余标注未验证，不能宣传“全平台可用”或默认启用未验证模块。纯原生规则模块只做相关配置和行为检查，不为了形式增加 JS 测试。

每次升级只运行与变化有关的业务、适配及配置检查；某个环境库升级覆盖实际使用该库的入口，共享宿主适配或打包设置变化覆盖所有受影响入口。对高频脚本记录实际耗时和内存表现，再决定是否优化，不以规则数量推算节电收益。

## 7. 按需实施顺序

1. **保留上游**：确认当前实际使用的资源与功能，只有有证据的问题或明确同步需求才进入清单；未核实项保持现状。
2. **缩小问题范围**：区分上游失效、全局 hostname/分流、订阅组合、仓库模板及单端适配，记录触发条件和验收样本。
3. **优先配置修正**：采用合适的上游配置或最小补丁；不为去重、版本号或目录统一复制全部规则，JS 尽量保持上游。
4. **按需接管**：上述方法不足或用户明确要求限定范围自维护时，才建立对应模块及相关验证。依赖按需增加，沿用本规范的框架分层与目录，不扩展到未要求的模块或客户端。
5. **按范围验收与发布**：本地检查后再验收目标设备；确需发布自维护模块时，遵循独立产物与版本约定。上游修复后评估回归，删除不再必要的本地补丁。

处理清单见 [rewrite-follow-up.md](rewrite-follow-up.md)，其中每项均区分现有证据、最小处理范围和验收条件。清单不是修复完成记录，也不自动授权实机修改。

## 8. 当前撤回范围与保留内容

已撤回上一轮批量迁移产生的三端原生模板、QX 混合候选、来源缓存副本、去重决策、模块说明、构建器、版本/包文件、配套测试、专用 CI，以及整个 `dist-rewrites/` 产物目录。该批内容从未发布或接入客户端；先前的语法与测试结果不构成继续迁移的理由。

当前自维护范围为 GoogleCAPTCHA、ChinaMobileAdClean、ChinaUnicomAdClean、Railway12306AdClean 和 SafariSearch。前四项共用各自的三端 JS，SafariSearch 仅提供 QX 原生配置；测试、模块清单和本地/远程候选包准备命令共用。其他问题仍在独立清单中，不恢复整批上游镜像或安装入口。重写按本规范独立发布，实机接入与验证结果见 [处理清单](rewrite-follow-up.md)，不将历史批量迁移的结果用于本轮验收。
