# M6.3 · 关键渲染路径、静态资源与 HTTP 缓存

M6.3 采用异步加载 R2 的 `v1.530-r1/faces.css`，并声明归档封面的原始宽高。移动限速隔离首页的 FCP / LCP 从 **484 / 700 ms** 降至 **376 / 560 ms**。单独延迟字体 CSS 时，正文在约 **0.4 s** 使用系统字体绘制。生产长尾仍受网络路径及连接建立影响。当前提交的性能预算以隔离构建验收，发布后再核验生产读数。

## 测量范围

- 基线为远端 `main` 的 `9b7516a`（Production Deploy #15）。生产域名和 #15 独立部署地址使用 `v1.530-r1`，#14 独立地址使用 `v1.530`。历史 M6.1 与 M6.2 生产数据的 PoP 分别为 HKG 与 PDX。任务所据生产验收中，WOFF2 从 532.5 降到 203.7 KiB，同时 FCP / LCP 从 836 / 1,332 增至 2,440 / 3,040 ms，HTML TTFB 从 331 增至 922 ms。 [M6.1 基线](BASELINE.md) · [瓶颈](BOTTLENECKS.md) · [M6.2 分包](FONT-OPTIMIZATION.md) · [Deploy #14](https://github.com/nealzhu/day/actions/runs/46180589958) · [Deploy #15](https://github.com/nealzhu/day/actions/runs/46689539779) · [预算](PERFORMANCE-BUDGET.md)
- 2026-12-02 至 2026-12-03（北京时间）在 Apple M4 Pro 上复用 M6.1 的 CDP 观测器、限速档和请求记录。Chrome 版本见各原始文件头。视口 390 × 844、DPR 1、移动触控、CPU 4×，延迟 150 ms、下行 600,000 B/s、上行 200,000 B/s。每个条件尝试五次，交替正序与倒序，每次新建浏览器 context。冷读完成后在同 context 普通刷新，缓存实验另测普通导航。系统和 CDN 的缓存自然变化。
- FCP/LCP、TTFB、CLS 使用浏览器观测。CDP 每约 125 ms 抽查文章首段或第一篇首页标题的实绘字形。首次抽到文楷是实际首次可见的上界，FOUT 用该时间减 FCP，前提是抽到过系统字。全部就绪指当次布局请求的字体触发最后一个成功的 `loadingdone`。没有文楷或字体未完成的时间留空。以下为中位数，单次异常与观测超时保留。网络等待不能从字体传输字节反推。 [逐组统计](metrics/resource-delivery/summary.json.gz) · [请求瀑布](metrics/resource-delivery/WATERFALL.md)

## 网络链路与生产长尾

当前 Mac 启用了监听 `127.0.0.1:7890` 的系统 HTTP(S) 代理，默认路由走 `utun4`，系统 DNS 为四个目标返回 `198.18.*` 合成地址。不显式指定代理的请求仍经过该系统环境。两种路径的 Cloudflare trace 均落在 HKG，TLS 1.3、HTTP/2，WARP 字段为 off。Chrome 成功导航也为 HTTP/2。HTTP/1.1 的 curl 对照并未消除超时。响应宣告 `h3`，本轮未收到 HTTP/3 样本。另用公开 DNS 返回的地址绑定 Wi-Fi 接口发请求，DNS 绕过阶段与默认路径分开记。 [curl 交替原始记录](metrics/resource-delivery/network.jsonl.gz) · [Chrome 交替原始记录](metrics/resource-delivery/browser-network.jsonl.gz) · [公开 DNS 与接口探测](metrics/resource-delivery/interface-probe.jsonl)

| 冷读目标 | curl 不显式代理 TTFB，ms | curl 显式系统代理 TTFB，ms |
| --- | ---: | ---: |
| #14 旧 Pages | 309 [288–546]，0/5 失败 | 312 [275–885]，0/5 |
| #15 新 Pages | 291 [274–317]，1/5 TLS 超时 | 371 [272–506]，0/5 |
| `qians.day` | 332 [315–337]，1/5 TLS 超时 | 362 [320–428]，0/5 |
| `qians.day` HTTP/1.1 | 332 [270–430]，1/5 TLS 超时 | 344 [341–357]，0/5 |
| R2 `faces.css` | 348 [322–5,268]，0/5 | 339 [312–390]，0/5 |

TLS 超时约 8 s，超时前没有首字节。表中 TTFB 只对已有首字节的读数取中位，失败列按全部尝试计。两种代理设置的 50 次定组请求合计 3 次传输失败，均出现在不显式指定代理的路径（3/25）。另一次资源头补测有 7 次 `SSL_ERROR_SYSCALL`，生产搜索交互的第 3 次导航为 `ERR_CONNECTION_CLOSED`，都保留。代理对尾部有影响的迹象，样本不足以判定整条链路或代理服务是唯一原因。 [资源头补测](metrics/resource-delivery/http-cache.jsonl.gz) · [生产搜索](metrics/resource-delivery/search-interaction.jsonl.gz)

绑定 Wi-Fi 接口 `en1` 并固定公开 DNS 地址的 25 次请求，PoP 变为 LAX、AMS、LHR、CDG。生产首页、旧 Pages、新 Pages、字体 CSS 的 TTFB 分别为 2,406、1,060、1,139、1,123 ms，对应失败 1/5、1/5、2/5、2/5。HTTP/1.1 组另有 0/5 失败，TTFB 中位 1,788 ms。合计 6/25 失败，包括 4 次连接超时、1 次 TLS 超时、1 次已收 4,098 B 后响应体超时。最慢成功首页 7.22 s 才收到首字节，与当轮约 6.22 s 的 TCP 建连相符。这项测试绕过了系统 DNS 合成地址与显式 HTTP 代理，实际出站位置和物理运营商路径未获独立证实。 [接口绑定交替原始记录](metrics/resource-delivery/network-interface.jsonl.gz)

| Chrome 冷读 | TTFB ms | FCP ms | LCP ms | 观测情况 |
| --- | ---: | ---: | ---: | --- |
| 生产 · 系统 | 323 [289–2,461] | 924 [844–5,120] | 1,288 [1,192–5,772] | 0/5 观测中断 |
| 生产 · 无显式代理 | 316 [293–975] | 876 [876–10,952] | 1,248 [1,236–10,952] | 1/5 观测未完成，保留已得绘制 |
| 生产 · 显式代理 | 322 [295–367] | 932 [876–1,936] | 1,284 [1,240–2,288] | 0/5 观测中断 |
| #14 → #15 · 显式代理 | 322 → 326 | 936 → 776 | 1,300 → 1,110 | #15 有 1/5 观测超时，两版均有字体 CORS 拒绝 |

- 同一生产版本的正常样本比 M6.2 的 PDX 批次快，仍出现 5.77 s 和 10.95 s 的 LCP。系统代理冷读第 2 次的 HTML 连接阶段约 2.31 s，Cloudflare 报告 `cfOrigin=47 ms`。随后 CSS 连接阶段约 2.24 s，字体 CSS 至 5.04 s 完成，5.12 s 才出现 FCP。无显式代理第 2 次的 HTML 源站计时为 66 ms，字体 CSS 在 DNS 完成与开始连接之间隔约 8.83 s。浏览器停在观测窗口末尾时，已发出的 WOFF2 和封面请求尚未完成。另有一次 #15 HTML 导航等待提交 12 秒超时，该次没有可供暖刷的页面。
- 两个 Pages 独立地址的 R2 CSS 即使响应 HTTP 200，多次仍报告 `MissingAllowOriginHeader`。独立地址与自定义域名有不同 HTML 路径、缓存头和字体可读性，不能用它们的 FCP/LCP 差作为分包收益。相同 loopback 页面、同样的阻塞 CSS，在两个版本间交替测得 WOFF2 **532.5 → 203.8 KiB**、FCP **472 → 492 ms**、LCP **688 → 708 ms**，全部字体就绪 **1,590 → 1,032 ms**。这一组隔离出字体自身的传输和渲染成本。 [同源旧版／新版](metrics/resource-delivery/versions.jsonl.gz)

## 字体 CSS 实验

保持同一字体字节、`font-display: swap` 和系统回退栈。loopback 分站点和字体两个 origin，用 HTTP/1.1 与 Brotli；预连接的真实 TLS 影响另由生产资源回放测量。同源 CSS 候选只重写声明的 WOFF2 URL，仍从另一个 origin 请求字体。

| 移动限速，每格 5 次 | 首页 FCP / LCP ms | 有图正文 FCP / LCP ms | 首页首见文楷 / 全部就绪 ms | 首页 FOUT 上界 ms |
| --- | ---: | ---: | ---: | ---: |
| R2 阻塞 | 484 / 700 | 524 / 524 | 758 / 1,022 | 286 |
| R2 异步 | 376 / 560 | 396 / 396 | 842 / 1,010 | 470 |
| R2 阻塞 + preconnect | 496 / 708 | 540 / 540 | 784 / 1,026 | 280 |
| R2 异步 + preconnect | 376 / 556 | 404 / 404 | 730 / 1,013 | 358 |
| Pages 同源声明 + R2 WOFF2 | 496 / 712 | 520 / 520 | 879 / 1,025 | 390 |

同份生产首页 HTML 在浏览器本地回放，子资源仍访问正式域名，CDP 请求拦截关闭 HTTP 缓存。阻塞、异步、阻塞加预连接、异步加预连接的 FCP / LCP 分别为 **676 / 1,020**、**400 / 796**、**678 / 1,028**、**364 / 740 ms**（各尝试 5 次，两个阻塞组各缺 1 次绘制，保留）。异步两组的最长 FCP 分别为 4,600 与 2,372 ms，也受站点 CSS 与真实网络长尾影响。预连接这组中位差为 36 / 56 ms，loopback 差为 0 / 4 ms。首屏已有 CDN 请求，在跨网络复测前，生产保留单一异步策略。此回放的 HTML TTFB 来自本地注入。 [隔离 A/B](metrics/resource-delivery/styles.jsonl.gz) · [生产资源回放](metrics/resource-delivery/live-style.jsonl.gz)

| 有图正文故障，各五次 | 阻塞 FCP/LCP ms | 异步 FCP/LCP ms | 异步字体表现 |
| --- | ---: | ---: | --- |
| CSS 连接中断 | 412 / 412 | 396 / 396 | 全程系统字体 |
| CSS 超时，4 秒主动注入 | 4,228 / 4,228 | 408 / 408 | 全程系统字体 |
| CSS 延迟 3.5 秒 | 3,856 / 3,856 | 396 / 396 | 约 4.07 s 首见，4.54 s 全部就绪 |
| WOFF2 连接中断 | 516 / 516 | 400 / 400 | 全程系统字体 |
| WOFF2 超时，4 秒主动注入 | 516 / 516 | 400 / 400 | 全程系统字体 |
| WOFF2 每请求延迟 3.5 秒 | 516 / 516 | 396 / 396 | 约 4.1 s 首见，11.16 s 全部就绪 |

慢 WOFF2 在 loopback 的 HTTP/1.1 连接池分批返回，初始 10 秒观测每组 5/5 到时仍有请求待完成，保留该组。16 秒补测两组各五次均完成。延迟会拉长系统字体可见时间。正文故障实验 CLS 最大低于 0.001；整页原始轨迹记录字体交换及布局偏移。 [故障原始记录](metrics/resource-delivery/faults.jsonl.gz) · [慢 WOFF2 完整观测](metrics/resource-delivery/faults-slow-extended.jsonl.gz)

## HTTP 缓存与压缩

| 资源 | 生产实测 | 处理 |
| --- | --- | --- |
| 首页 HTML | `DYNAMIC`，`max-age=0, must-revalidate`，该首页表示未给 ETag；gzip/br 为 6,940 / 6,933 B | 继续按当前部署更新。HTML 的长尾样本主要在首字节前。保留发布时的即时生效。 |
| `/_astro/` 哈希 CSS/JS | 站点 CSS、正文 CSS、图片委托脚本和段落分享脚本都能条件 304。通常 `REVALIDATED`，个别冷次为 `MISS`；gzip/br 已观测 | 确认可跨发布保留旧哈希后，再为精确匹配的资源开长浏览器缓存。 |
| R2 WebP、WOFF2 | `public, max-age=31536000, immutable`，HKG `HIT` 且有 Age；主动发送验证器可得 304。常规浏览器暖读字体 0 B | 继续按内容地址交付。FCP 早于部分图片时，仍保留正常布局与链接。 |
| R2 版本化 `faces.css` | `public, no-cache`、`REVALIDATED`、304。抽样 identity/gzip/br 为 222,570 / 61,600 / 62,806 B。Chrome 协商到 zstd，CSS 约 67.3 KB 实传 | 保持现行 R2 对象和验收要求。不可变候选详见下文。 |
| Pagefind | 入口、worker、稳定 manifest、WASM 以及生产实际请求的元数据、倒排、片段可 304。JS/JSON 可 gzip/br，内容索引与 WASM 抽样未套 HTTP 压缩；索引文件多为 `DYNAMIC` | 保留稳定入口及 manifest 重验，部署原子性与跨版本历史引用通过后再考虑细分。生产搜索回放从真实请求提取路径，初查误用本地索引路径的 404 保留。 |
| Giscus 主题 | 稳定 URL，`REVALIDATED`，304，gzip/br，`Access-Control-Allow-Origin: https://giscus.app`。R2 CSS 和抽查 WOFF2 对站点及 iframe Origin 均有匹配允许头 | 保留主题可更新和双 Origin 校验。 |

- 两种代理设置共核验 26 个发布资源 GET，全部 HTTP 200。生产首页、Giscus 主题、Pagefind manifest 与 #15 对应文件的 SHA-256 分别一致。#14 使用原版字体 URL，并保留不同的 Pagefind manifest。R2 两版 CSS 对站点和 Giscus Origin 的响应体都匹配各自锁定的 SHA-256。新旧指针、回滚目标及两个 Origin 的表示在同窗口可读取。 [版本交付核验](metrics/resource-delivery/release-check.jsonl.gz)
- 成功的 Chrome HKG 样本中，站点 CSS 复用 HTML 的 h2 连接，R2 的多个 WOFF2 复用字体 CSS 的连接 ID；WebP 在同一 CDN 域名也可以因请求模式使用另一连接。生产系统与显式代理暖刷组共 10/10 次 WOFF2 0 B。无显式代理路径一次冷访尚未下载完全部分包，暖刷补传约 118.7 KiB。该项计为冷访不完整后补齐资源。
- 隔离暖读的异步 CSS 从 `no-cache` 变为 `immutable` 后，普通刷新和重复导航均从 304 / 393 B 变为缓存 / 0 B，FCP 无稳定收益。现行同一 URL 字节由 manifest SHA-256 固定，上传用 `If-None-Match: *`，线上 identity 对照通过。若后续启用不可变 CSS，推荐增加同目录内容寻址别名，比如 `v1.530-r1/faces.896d015a899090f8.css`，同样用条件创建、全量校验引用的 WOFF2 和双 Origin；先发布验证再切换 HTML/主题，历史 URL 与对象都保留。下一次声明变化用新 URL。回滚通过恢复引用完成。
- 若别名后仍需要 Cloudflare 规则，审批候选是仅匹配 `http.host eq "site-cdn.qians.day"` 且 `http.request.uri.path eq "/fonts/lxgw-wenkai/v1.530-r1/faces.896d015a899090f8.css"`，对该已验证的内容寻址文件按来源 TTL 缓存，浏览器头 `public, max-age=31536000, immutable`；保留双 Origin 的 CORS 与 ETag。上线前对预发布地址测同 URL 不同 Origin 的命中、更新和回滚。旧 `faces.css` 的验收器仍要求 `no-cache`，直接覆盖其缓存头会影响后续部署。Pages 的 `/_astro/*` 可由仓库 `_headers` 设置，但需要先确认部署 B 时仍可访问部署 A 引用的资源、动态 import 和旧 Pagefind manifest。本次生产和 R2 操作为只读采样。 [Pages 缓存](https://developers.cloudflare.com/pages/configuration/serving-pages/) · [Pages 响应头](https://developers.cloudflare.com/pages/configuration/headers/) · [R2 CORS 与边缘缓存](https://developers.cloudflare.com/r2/buckets/cors/)

## 首页扩展与封面

隔离语料分别为两篇正式文章、扩充至九篇的样稿，以及加上独立生成的 30 / 100 篇。生成稿以固定中文语料构造标题与摘要。约 3/4 的生成稿使用独立 URL 的同一张 WebP，图片体积固定。参照潮流周刊，实验原型每个年份先渲染 9 篇，其余放在 inert HTML template，每批 9 篇，IntersectionObserver 在距视口 500 px 时插入。无 JS 使用完整 SSR 副本。生产仍用完整 SSR。 [潮流周刊 Feed 源码](https://github.com/tw93/Weekly/blob/main/src/components/Feed.astro) · [规模样本](metrics/resource-delivery/scaling.jsonl.gz)

| 篇数 | 视图 | 实际文章 DOM SSR → 分批 | FCP / LCP ms SSR → 分批 | WOFF2 KiB SSR → 分批 | WebP 请求 SSR → 分批 |
| ---: | --- | ---: | ---: | ---: | ---: |
| 2 | 卡片 | 2 → 2 | 376/568 → 376/556 | 203.8 → 203.8 | 2 → 2 |
| 2 | 列表 | 2 → 2 | 380/380 → 380/380 | 203.8 → 203.8 | 0 → 0 |
| 9 | 卡片 | 9 → 9 | 380/580 → 376/576 | 485.5 → 485.5 | 4 → 4 |
| 9 | 列表 | 9 → 9 | 380/380 → 376/376 | 485.5 → 485.5 | 0 → 0 |
| 30 | 卡片 | 30 → 10 | 384/580 → 376/576 | 739.2 → 546.3 | 4 → 4 |
| 30 | 列表 | 30 → 10 | 384/384 → 372/372 | 739.2 → 546.3 | 0 → 0 |
| 100 | 卡片 | 100 → 10 | 404/612 → 376/576 | 877.4 → 546.3 | 4 → 4 |
| 100 | 列表 | 100 → 10 | 396/396 → 376/376 | 877.4 → 546.3 | 0 → 0 |

分批省下的主要是离屏文字字体请求，100 篇卡片首次传输约从 1,052 降到 722 KiB。30 / 100 篇仍超 500 KiB；九篇也已超过 WOFF2 与总传输预算。原型中的尾部标题需等插入才进入活跃 DOM，在下一批激活前无法直接聚焦、页面查找或按原页面高度恢复滚动。无 JS 副本会增加压缩后 HTML，100 篇样本约 +502 B。以当前两篇正式规模、首屏时间收益与完整内容访问成本，继续服务端渲染全部标题、卡片、摘要和文章链接，保留初始 HTML 的 canonical、RSS、sitemap、视图记忆、键盘导航和历史滚动恢复。

首页上方两张封面仍用浏览器原生懒载。隔离的首张 `lazy + high`、首张 `eager + high`、原生懒载的卡片 LCP 分别为 564、560、560 ms。列表的 eager 会多发一个隐藏 WebP 请求。异步 CSS 已让浏览器更早布局并发现可见封面。封面添加实际图片尺寸，继续以原有 5:3 CSS 比例裁切；正文首图及后续图片沿用已有优先级、尺寸和懒载策略。 [图片优先级实测](metrics/resource-delivery/styles.jsonl.gz)

## 验收与回滚

| 移动两篇卡片首页 | 建议线 | M6.3 隔离产物（5 冷 + 5 暖） |
| --- | ---: | ---: |
| WOFF2 冷读 | ≤375 KiB | 203.8 KiB |
| 冷读总传输 | ≤500 KiB | 275.3 KiB |
| FCP / LCP | ≤1,100 / 1,500 ms | 372 / 564 ms |
| HTML TTFB | ≤500 ms | 151 ms（模拟延迟下的 loopback） |
| CLS | ≤0.05 | 最大约 0.0001 |
| 暖刷 WOFF2 | 0 B | 5/5 为 0 B |

发布前原生与限速数据来自本文列出的实验室路径。生产 #15 的同时段中位落在预算内，但快慢样本差异很大，存在超时与单次失败。M6.3 尚需发布后的同窗口复测，异步策略解决字体 CSS 阻塞并降低等待成本，HTML 与站点 CSS 仍受真实网络约束。字体清单与 R2、Giscus 继续使用已验收的 v1.530-r1 交付。主要取舍是较长的系统字体可见期。禁用 JS 时，仍使用 `noscript` 样式表与完整 SSR，远端 CSS 等待沿用原有浏览器行为。将来若引入 CSP，需要一并验证内联事件。回滚可恢复 #15 的 Pages 部署，或还原 `Site.astro` 的阻塞 CSS 标签及封面尺寸相关提交。两个字体前缀都可保留。

- `pnpm run verify:media` 核验 2 篇文章、1 个媒体文件与 577 个字体对象。
- `pnpm run check` 为 0 错误、0 警告，保留既有的 2 条 `keyCode` 弃用提示。
- `pnpm test` 44 项通过，覆盖字体样式延迟、禁用 JS、尺寸声明、视图记忆、滚动恢复和键盘导航。
- `pnpm run build` 生成 6 个页面、28 个文件。生产 `dist` 约 399.5 KiB，Pagefind 约 145.7 KiB，无字体副本。 [最终构建逐次采样](metrics/resource-delivery/candidate.jsonl.gz)

### 复现

在仓库根目录执行。两篇、9 篇、30 篇、100 篇的临时站点写入仓库外。 `--source` 指向基线 `9b7516a` 的 checkout，需要已安装依赖；候选构建省略 `--source`。生产网络探测走真实请求，只读且无需 Cloudflare 凭据。不同设备的连接方式以该次操作系统路由为准。

```sh
node docs/acceptance/m6/tools/resource-fixtures.mjs --source /path/to/main --work /tmp/qians-m63-base
node docs/acceptance/m6/tools/resource-fixtures.mjs --sizes 2 --work /tmp/qians-m63-candidate
node docs/acceptance/m6/tools/resource-browser.mjs --suite styles --work /tmp/qians-m63-base --out /tmp/qians-m63-styles.jsonl
node docs/acceptance/m6/tools/resource-browser.mjs --suite scaling --work /tmp/qians-m63-base --out /tmp/qians-m63-scaling.jsonl
node docs/acceptance/m6/tools/resource-browser.mjs --suite faults --work /tmp/qians-m63-base --out /tmp/qians-m63-faults.jsonl
node docs/acceptance/m6/tools/resource-browser.mjs --suite versions --work /tmp/qians-m63-base --out /tmp/qians-m63-versions.jsonl
node docs/acceptance/m6/tools/resource-browser.mjs --suite candidate --work /tmp/qians-m63-candidate --out /tmp/qians-m63-as-built.jsonl
node docs/acceptance/m6/tools/resource-browser.mjs --suite network --out /tmp/qians-m63-network.jsonl
python3 docs/acceptance/m6/tools/resource-network.py --out /tmp/qians-m63-curl.jsonl
python3 docs/acceptance/m6/tools/resource-network.py --release-check --out /tmp/qians-m63-release.jsonl
python3 docs/acceptance/m6/tools/resource-summary.py /tmp/qians-m63-*.jsonl > /tmp/qians-m63-summary.json
```
