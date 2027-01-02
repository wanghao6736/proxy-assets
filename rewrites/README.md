# 跨客户端重写

维护 Surge、Quantumult X、Loon 共用的自维护脚本及客户端配置。正常工作的上游资源继续直接使用，只按明确需求接管必要范围。

## 目录

```text
js/                 # 三端共用的可执行 JS
configs/<client>/   # 各客户端原生配置
tests/              # 宿主、行为及产物检查
modules.mjs         # 模块、输入输出白名单、测试与包版本
build.mjs           # 测试与交付包准备
```

## 准备交付包

在仓库根目录使用 Node.js 22，无需安装 npm 依赖，默认不要求 Mac 或 Surge CLI：

```sh
node rewrites/build.mjs                  # 本地与发布候选包
node rewrites/build.mjs release          # 只生成发布候选包
node rewrites/build.mjs --check-surge    # 可选：额外运行 Mac Surge CLI 检查
```

按 [模块清单](modules.mjs) 检查头部、版本和引用；优先对渲染后的 QX 片段做[离线检查](qx-check.mjs)，再运行 JS 语法、全部模块的离线测试和跨端引用检查。默认流程不启动 Surge；只有显式传入 `--check-surge` 时才要求可用的 Surge CLI（路径可用 `SURGE_CLI` 指定）。所有已选择的检查通过后才写入产物。发布以变更模块的 QX 实机验证为主，离线结果不代替实机验收。

每个模块可有一份共用 JS，配置可多次引用该文件；纯原生模块省略 JS，配置不得含脚本执行引用。新增模块须显式登记配置和相关测试。包版本 `releaseVersion` 独立于各模块文件头版本，各模块内部头部保持一致。

| 输出目录 | 脚本引用 |
| --- | --- |
| `dist-rewrites/local/` | 本地文件名，供设备测试 |
| `dist-rewrites/release/` | 同一不可变版本 URL，供发布准备 |

交付包包含清单中的共用 JS（如有）、客户端配置、登记资源（如有）、LICENSE 和 MANIFEST。MANIFEST 记录源码与产物摘要、各模块版本、脚本引用和验证范围。生成过程只处理明确列出的文件，不修改源码、设备或远程分支；远程包生成不代表已经发布。

重写暂未接入发布 CI，按 [发布步骤](../docs/rewrite-maintenance.md#4-产物准备版本与发布) 手动串行执行：先推送产物的不可变 `rewrites-v<releaseVersion>` tag，验证资源可获取及摘要，再更新 `rewrites` 稳定分支。实机接入先备份，验证范围记录在处理清单。

## 模块索引

| 模块 | 共用脚本 | 客户端配置 | 说明与状态 |
| --- | --- | --- | --- |
| GoogleCAPTCHA | [JS](js/google-captcha.js) | [Surge](configs/surge/google-captcha.sgmodule) · [QX](configs/quantumult-x/google-captcha.conf) · [Loon](configs/loon/google-captcha.plugin) | [模块说明与验收](../docs/rewrite-follow-up.md#rw-01模块说明) |
| ChinaMobileAdClean | [JS](js/china-mobile-ad-clean.js) | [Surge](configs/surge/china-mobile-ad-clean.sgmodule) · [QX](configs/quantumult-x/china-mobile-ad-clean.conf) · [Loon](configs/loon/china-mobile-ad-clean.plugin) | [模块说明与验收](../docs/rewrite-follow-up.md#rw-08模块说明中国移动免重装方案) |
| ChinaUnicomAdClean | [JS](js/china-unicom-ad-clean.js) | [Surge](configs/surge/china-unicom-ad-clean.sgmodule) · [QX](configs/quantumult-x/china-unicom-ad-clean.conf) · [Loon](configs/loon/china-unicom-ad-clean.plugin) | [模块说明与验收](../docs/rewrite-follow-up.md#rw-09模块说明中国联通深度净化与原生五栏) |
| Railway12306AdClean | [JS](js/railway-12306-ad-clean.js) | [Surge](configs/surge/railway-12306-ad-clean.sgmodule) · [QX](configs/quantumult-x/railway-12306-ad-clean.conf) · [Loon](configs/loon/railway-12306-ad-clean.plugin) | [12306 请求回包与接入检查](../docs/rewrite-follow-up.md#rw-1012306-广告列表) |
| SafariSearch | 原生 302，无 JS | [QX](configs/quantumult-x/safari-search.conf) | [搜索口令与验收](../docs/rewrite-follow-up.md#rw-06safari-超级搜索) |

## 维护文档

- [维护规范](../docs/rewrite-maintenance.md)：接管条件、框架选择、文件头及发布约定。
- [处理清单](../docs/rewrite-follow-up.md)：模块说明、待办、接入与验收记录。
