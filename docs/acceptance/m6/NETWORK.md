# M6.5 · 真实网络与稳定性

2026-12-04 00:00–00:11（北京时间）。生产版本为 `4efdf1c46d037455c67a7aa29e965f8cdff0d1d3`，由 Production Deploy #47134105151 于 2026-12-03 23:13 完成。公网探针、当地用户设备、代理出口和浏览器限速各自有不同的证据范围。 [生产部署](https://github.com/nealzhu/day/actions/runs/47134105151) · [环境原始记录](metrics/m6-5/environment.txt)

## 公共 HTTP 探针

Globalping 使用实际地理位置和 ASN 的公开探针，以 HTTP/2 GET 访问 [四个生产资源](metrics/m6-5/targets.tsv)。每轮请求一个资源，由多个探针并行。窗口一固定初始探针组合，窗口二改用仍在线的广州移动探针，其他 ASN 延续，运营商选到的城市和节点类型可能变化。两窗及补测均在午夜附近。探针的网路标签来自供应方，深圳电信和广州移动等带 `eyeball-network`，联通多为机房探针。探针的代理、VPN、专线和本地接入方式无法独立核实。HTTP 测量能证明对应运营商探针的地理访问表现，居民宽带、手机蜂窝和当地实际浏览器的冷暖渲染仍待验证。 [Globalping 测量定义](https://api.globalping.io/v1/spec.yaml)

表内单位为 ms。DNS、TCP、TLS 为独立阶段中位数。TTFB 从 DNS 开始，累加 DNS、TCP、TLS 和握手后至首字节的等待，再取中位数。成功要求测量结果为 `finished` 且 HTTP 200。极慢成功样本保留，响应体可能由探针按上限截断。以下每个资源都给出总尝试分母，API 层未能创建任务的三次另计。

| 地区及 ASN | 资源 | 成功 / 调度 | DNS / TCP / TLS | TTFB 中位 | 成功样本总耗时最大 |
| --- | --- | ---: | ---: | ---: | ---: |
| 电信 AS4134 | HTML | 9/10 | 11 / 4 / 723 | 1,371 | 3,336 |
| 电信 AS4134 | 字体 CSS | 9/10 | 10 / 5 / 406 | 944 | 5,842 |
| 电信 AS4134 | WOFF2 | 8/10 | 10 / 107 / 538 | 1,166 | 3,568 |
| 电信 AS4134 | WebP | 7/10 | 10 / 3 / 456 | 1,120 | 4,230 |
| 移动 AS56040 · 广州 | HTML | 5/5 | 1 / 214 / 238 | 972 | 2,604 |
| 移动 AS56040 · 广州 | 字体 CSS | 6/6 | 1 / 210 / 228 | 1,054 | 1,949 |
| 移动 AS56040 · 广州 | WOFF2 | 5/5 | 1 / 176 / 231 | 873 | 1,929 |
| 移动 AS56040 · 广州 | WebP | 5/5 | 1 / 208 / 263 | 795 | 2,553 |
| 联通 AS4837 · 武汉 | HTML | 10/10 | 52 / 428 / 597 | 2,066 | 13,352 |
| 联通 AS4837 · 武汉 | 字体 CSS | 9/10 | 26 / 1,237 / 444 | 2,031 | 11,739 |
| 联通 AS4837 · 武汉 | WOFF2 | 9/10 | 48 / 485 / 759 | 2,998 | 7,402 |
| 联通 AS4837 · 武汉 | WebP | 8/10 | 2 / 383 / 1,441 | 2,760 | 10,692 |
| 香港 HKT AS4760 | HTML | 10/10 | 5 / 4 / 14 | 123 | 242 |
| 香港 HKT AS4760 | 字体 CSS | 10/10 | 4 / 4 / 15 | 60 | 111 |
| 香港 HKT AS4760 | WOFF2 | 10/10 | 8 / 4 / 12 | 64 | 2,075 |
| 香港 HKT AS4760 | WebP | 10/10 | 5 / 4 / 14 | 60 | 100 |
| 新加坡 ViewQwest AS18106 | HTML | 10/10 | 1 / 4 / 22 | 134 | 818 |
| 新加坡 ViewQwest AS18106 | 字体 CSS | 10/10 | 0 / 3 / 24 | 70 | 324 |
| 新加坡 ViewQwest AS18106 | WOFF2 | 10/10 | 1 / 4 / 22 | 66 | 386 |
| 新加坡 ViewQwest AS18106 | WebP | 10/10 | 0 / 3 / 22 | 83 | 106 |

- 移动 AS9808 台山节点最初在线，HTML 1/5、CSS 0/4、WOFF2 2/5、WebP 2/5。余下 14 次均由平台标为探针离线，无站点响应可供判断。广州节点另报。
- 电信的失败包含 DNS、TCP 和首字节超时，其中 WOFF2 首字节超时前已有 12.97 s TLS；其中一次首页收到 200 响应头，但整体在 15 s 截止，计为失败。联通有 DNS 超时，最慢成功首页 13.35 s，握手后等待首字节 10.45 s。同一次响应的 Cloudflare 计时与客户端阶段一起保留，可供复查。
- HTML 响应均为 Cloudflare `DYNAMIC`，CDN 三类静态资源的有效响应头均为 `HIT`，但联通字体 CSS `HIT` 仍达 11.74 s，含约 7.5 s TCP 和 3.38 s TLS。香港和新加坡固定探针分别落在 HKG 和 SIN。大陆节点 PoP 有 LAX、LHR、AMS、CDG、NRT 等，按每条 `cf-ray` 记录。收到协议状态行的样本为 HTTP/2，HTTP/3 未验证。
- 香港 WOFF2 有一次 DNS 约 2.03 s，传输约 2.08 s。香港、新加坡和广州移动全成功仅为这组探针的有限时间窗观测。暂不能给出地区可用率或全天达标结论。

[初始探针组合](metrics/m6-5/globalping-pilot-result.json) · [窗口一及失败](metrics/m6-5/globalping-window-1.jsonl) · [窗口二及失败](metrics/m6-5/globalping-window-2.jsonl) · [字体 CSS 补测](metrics/m6-5/globalping-font-css-retry.jsonl)

## 本机代理链路

Apple M4 Pro Mac mini，macOS 26.7（25G229）。系统 HTTP(S) 代理为 `127.0.0.1:7890`，默认路由 `utun4`。curl 使用显式代理与 `--noproxy '*'` 两组，新进程逐个 GET，请求同样的线上 URL。后者的目标仍解析到 `198.18.*` 合成地址。两组 Cloudflare trace 均为香港出口 HKG、TLS 1.3 和 HTTP/2。DNS 和 TCP 列量到本地代理或系统环境的入口。TLS 列从本地 TCP 建立起算，显式路径包含 CONNECT 及隧道等待。

| 路径 | HTML TTFB | 字体 CSS TTFB | WOFF2 TTFB | WebP TTFB | HTTP 成功 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 无显式代理 · HKG TUN | 327 [262–4,264] | 265 [214–6,158] | 264 [239–6,120] | 267 [231–818] | 39/40 |
| 显式代理 · HKG | 342 [295–6,221] | 263 [228–4,068] | 248 [219–398] | 252 [208–1,307] | 39/40 |

每路径、每资源 10 次，表内为 ms 的中位数和成功范围。显式代理的本地 DNS/TCP 中位均小于 1 ms，TLS 四类为 174/162/161/163 ms。无显式代理的 DNS 为 2/3/3/4 ms，TCP 均小于 1 ms，TLS 为 168/157/166/164 ms。两个失败均是 CDN CSS 的 TLS 阶段，一个 curl 28 超时，一个 curl 35 连接错误。受影响的慢响应阶段同样以连接或 TLS 等待为主。所有成功样本为 HKG 和 HTTP/2，HTML 为 DYNAMIC，CDN 为 HIT。 [窗口一](metrics/m6-5/curl-window-1.jsonl) · [窗口二](metrics/m6-5/curl-window-2.jsonl) · [既有网络工具补测](metrics/m6-5/resource-network.jsonl)

## 浏览器冷暖与预算

macOS Chrome 158 的本机 HKG 出口，复用 M6.1 观测工具，使用全新上下文冷访和同一上下文普通刷新。此组禁用 SW，PWA 开启时的真实字体时序另见 [兼容性报告](COMPATIBILITY.md#线上字体专项)。每行 5 次，数值为 ms 中位数，成功样本 40/40。

| 视口、条件 | HTML TTFB 冷 / 暖 | FCP 冷 / 暖 | LCP 冷 / 暖 | 最大 CLS |
| --- | ---: | ---: | ---: | ---: |
| 桌面 1440 × 900 · 本机 | 324 / 141 | 476 / 300 | 736 / 300 | 0.00052 |
| 桌面 · 模拟限速 | 316 / 151 | 544 / 384 | 860 / 384 | 0.00047 |
| 390 × 844 移动视口 · 本机 | 303 / 161 | 448 / 272 | 724 / 272 | 0.00021 |
| 390 × 844 移动视口 · 模拟限速 | 320 / 151 | 552 / 392 | 1,156 / 392 | 0.00021 |

模拟条件使用 150 ms、600 kB/s 下行、200 kB/s 上行和 CPU 4 倍节流。移动限速冷访中位通过建议预算，最大 LCP 1.972 s，冷访约 302 KiB、17 请求，暖刷约 6.8 KiB。移动视口本机冷访第 3 次的 3.716 s LCP 来自占位 WebP，浏览器先等待同一组 CDN 连接的约 3.13 s TLS。生产 Pagefind 路径修正后的独立复测中，桌面与移动视口各 5/5 找到关键词，查询就绪中位 781 ms 和 785 ms。修正前的两次真实导航失败（22 s 导航等待和 `ERR_CONNECTION_CLOSED`）保留。 [预算](PERFORMANCE-BUDGET.md) · [导航瀑布](metrics/m6-5/chrome-production-navigation.jsonl.gz) · [原交互记录](metrics/m6-5/chrome-production-interaction.jsonl.gz) · [搜索复测](metrics/m6-5/interaction-rerun/chrome-production-interaction.jsonl.gz)

## 复现

在仓库根目录执行。真实大陆用户可在关闭系统代理、TUN 和 VPN 的终端执行第一条，回传 JSONL、城市、运营商、接入类型和北京时间。浏览器请用同一网络另做五次冷暖成对访问。

```sh
evidence=docs/acceptance/m6/metrics/m6-5
python3 "$evidence/measure-http.py" curl --samples 5 > network-user.jsonl
python3 "$evidence/measure-http.py" curl --samples 5 --proxy http://127.0.0.1:7890 > network-proxy.jsonl
python3 "$evidence/measure-http.py" globalping --pin 2ILheAtgZnFqtcjVj00021cO0 > public-probes.jsonl
python3 "$evidence/measure-http.py" globalping --mobile-asn 56040 > public-probes-alternate.jsonl
node docs/acceptance/m6/tools/browser.mjs --site=production --samples=5 \
  --filter='^(desktop|mobile)/(native|shaped)/cards$' --out=/tmp/qians-network-browser
```
