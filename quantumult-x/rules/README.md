# Quantumult X 分流成品

本目录的 `.list` 为原生三列规则。客户端设置 `opt-parser=false`，通过 `force-policy` 绑定本机的策略。不要为同一策略同时订阅合集和其拆分表。

## 14 份订阅示例

| 顺序 | 订阅 | 建议策略 | 主要边界 |
| ---: | --- | --- | --- |
| 1 | [LAN](LAN.list) | 直连 | 局域网与共享地址，前置 |
| 2 | [ChinaServices](ChinaServices.list) | 直连 | 国内服务、支付、国内 AI 及误拦截例外，前置 |
| 3 | [AcademicProxy](AcademicProxy.list) | 通用 | 检索入口，先于文献表 |
| 4 | [Academic](Academic.list) | 直连 | 出版商及机构服务 |
| 5 | [AdRules](https://github.com/Cats-Team/AdRules/blob/main/qx.conf) | 拦截 | 直接跟随上游 |
| 6 | [WeChatDirect](WeChatDirect.list) | 直连 | 保留支付、客户端与服务域名 |
| 7 | [AI](AI.list) | 固定出口 | 先于 GitHub 及 Google 关键词 |
| 8 | [Residential](Residential.list) | 固定出口 | 境外支付及其他固定出口服务 |
| 9 | [GitHub](GitHub.list) | 通用 | 仓库、下载和静态内容 |
| 10 | [Streaming](Streaming.list) | 流媒体 | 媒体补充、两个指定媒体后缀、Spotify 与国际媒体 |
| 11 | [BiliBili](BiliBili.list) | 直连 | 哔哩哔哩主站和客户端接口 |
| 12 | [AppleDirect](AppleDirect.list) | 直连 | 排除流媒体表已接管的 Apple TV 主机 |
| 13 | [GlobalProxy](GlobalProxy.list) | 通用 | 排除前面专项表覆盖的域名 |
| 14 | [国内 ASN](https://github.com/VirgilClyne/GetSomeFries/blob/main/ruleset/ASN.China.list) | 直连 | 直接跟随上游，原格式需要转换 |

前两项使用 `inserted-resource=true`。保留本机的域名、地区和最终兜底。国内服务的公网 IP 例外不属于 LAN。含 IP 的表启用前检查 DNS 行为，尤其是局域网、流媒体和苹果服务。保持分流匹配优化开启，先验证缓存、日志来源及策略，再移除旧订阅。

历史地址 General、Media、Domestic、PayPal 和 Payments 保留兼容。使用 Streaming 的客户端无需再订阅 General、Media、Spotify、国际媒体。使用 ChinaServices 时不再叠加 Domestic。使用 Residential 时不再叠加 PayPal 与 Payments。

## 来源与筛选

以下版本于 2026-12-25 复核，使用 ProxyKit 统一类型，移除上游策略，筛选后按首次出现的位置去重。上游版本固定，源内容变化须重新审核和发布。客户端更新只会取到已发布的结果。

- LAN 取 [共享表](../../shared/rules/LAN.list) 与 [本端补充](../supplements/LAN.list)。共享表逐项对照桌面两端已有范围，可参考 [Rabbit-Spec LAN](https://github.com/Rabbit-Spec/Clash/blob/Master/Rules/LAN.yaml) 与 [V2Fly private](https://github.com/v2fly/domain-list-community/blob/master/data/private)。本端只加 `224.0.0.0/24`。
- ChinaServices 用 [共享国内域名](../../shared/rules/Domestic.list) 选取 [China](../../surge/rules/China.list) 中的子集，另保留豆包的一个后缀和[本端例外](../supplements/Domestic.list)。域名参考 [V2Fly 豆包](https://github.com/v2fly/domain-list-community/blob/master/data/doubao)、[DeepSeek](https://github.com/v2fly/domain-list-community/blob/master/data/deepseek) 和[银联](https://github.com/v2fly/domain-list-community/blob/master/data/unionpay)，见 [MIT 许可](../../shared/LICENSE.v2fly)。[Unbreak](https://github.com/ddgksf2013/Filter/blob/83b20e043cf662be744b8d9e1d6fc288a3801e4f/Unbreak.list) 只取得到后缀及四个腾讯视频精确主机，不放行整个腾讯广告后缀。
- Streaming 合并 [Media](../../shared/rules/Media.list)、[旧 General 的媒体后缀](../supplements/General.list)、Spotify 及 [ddgksf2013/Filter 的流媒体服务](https://github.com/ddgksf2013/Filter/blob/83b20e043cf662be744b8d9e1d6fc288a3801e4f/Streaming.list)。仅删除被 Spotify 关键词包含的两条窄关键词，保留 `muscdn.com`。BiliBili 对照 [StreamingSE](https://github.com/ddgksf2013/Filter/blob/83b20e043cf662be744b8d9e1d6fc288a3801e4f/StreamingSE.list)，保留精确主机和缓存关键词。
- GlobalProxy 参考 [ConnersHua/RuleGo](https://github.com/ConnersHua/RuleGo/blob/b45a40cac308018f2ae221d506a58f3d594d6e8a/Surge/Ruleset/Proxy.list)。过滤已由专项表接管的同键和受其后缀覆盖的域名，以及一个与广告表冲突的后缀。精确主机不会消去它的父域。
- [blackmatrix7/ios_rule_script](https://github.com/blackmatrix7/ios_rule_script/tree/0b6897dc17e0c513d25449c935a9694818e32f0c/rule/QuantumultX) 的 Apple、WeChat 和 Spotify 输入经转换后用于 AppleDirect、WeChatDirect 和 Streaming。2026-12-25 修改了策略列、重叠项和排序。AppleDirect 移除六个媒体主机。WeChatDirect 排除广告表的两条后缀，ASN 132203 交由国内 ASN 表处理。上述三个派生文本以 [GNU GPL v2](LICENSE.blackmatrix7) 提供，保留原作者署名及[上游声明](https://github.com/blackmatrix7/ios_rule_script/tree/0b6897dc17e0c513d25449c935a9694818e32f0c#特别声明)。
