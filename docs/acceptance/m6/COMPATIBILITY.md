# M6.5 · 浏览器与设备兼容性

验收分支 `test/m6-5-compatibility`，基线为最新 `main/4efdf1c46d037455c67a7aa29e965f8cdff0d1d3`。生产采样于 2026-12-04 北京时间进行。本轮复用了 [M6.1 性能基线](BASELINE.md)、[性能预算](PERFORMANCE-BUDGET.md)、[M6.2 字体优化](FONT-OPTIMIZATION.md)、[M6.3 资源交付](RESOURCE-DELIVERY.md)、[M6.3-F 字体闪变](FONT-FOUT.md) 及 [M6.4 PWA 设计](PWA.md) 和 [验收](PWA-TESTS.md)。生产浏览器数据对应 M6.4 部署，修复后的 SW 在隔离夹具复测。 [网络、设备和出口](NETWORK.md)

## 设备矩阵

| 设备和浏览器 | 状态 | 本轮覆盖 |
| --- | --- | --- |
| Mac mini M4 Pro、macOS 26.7、Google Chrome 158.0.8127.89 | 实测 | 生产浏览与字体、Chrome 生产构建回归、独立 Chrome 安装、离线、跨进程复访；版本切换与故障用隔离构建。 |
| macOS Ego Lite Chromium | 实测 | 生产有图文章、真实 Giscus iframe、PhotoSwipe 解码和关闭后焦点恢复、Pagefind 中文结果。 |
| macOS Playwright WebKit 27.2 | 实测引擎 | macOS 实机运行引擎，覆盖桌面及 390 × 844 触控视口、排版、搜索事件、焦点、目录以及 PWA 断网和本地缓存生命周期。 |
| macOS 原生 Safari 27.0 | 未验证 | WebDriver 返回需要开启远程自动化。原生界面两次未取得可控制窗口。Safari 系统的添加到程序坞和 Web App 存储仍需实机验收。 |
| iOS Safari / 主屏幕 Web App | 未验证 | 无可用真机，需补装到主屏幕、系统文字选择、触控、系统输入法及离线复访。 |
| Android Chrome | 未验证 | 无可用真机。Chromium 的 CDP 两指输入仅覆盖模拟视口。 |
| Windows Edge 或 Chrome | 未验证 | 无可用 Windows 实机或远程会话，系统回退字体、中文输入法与系统级安装有待补验。 |

## 功能矩阵

| 项目 | Chrome 生产与生产构建 | Playwright WebKit 夹具 |
| --- | --- | --- |
| 首页卡片 / 列表、滚动恢复 | 生产两视图通过；长归档往返与离线恢复通过 | 两视图和离线滚动恢复通过 |
| 中文字体、标题、长表格、代码和标点 | 生产实际字形通过；样稿使用同一生产构建链，移动文档无横向溢出 | 文楷字体加载、长标题折为两行、表格及代码布局通过，390 px 文档无溢出 |
| Pagefind 中文搜索和输入 | 生产中文关键词通过；组合输入自动化通过，系统输入法未验证 | 合成 `compositionstart/input/end` 及预览词条通过，系统输入法未验证 |
| PhotoSwipe 缩放与焦点 | 生产图片和键盘焦点恢复通过；390 px CDP 两指缩放实测 366 → 1,307 CSS px | 图片解码和键盘退出焦点恢复通过，多指触控未验证 |
| 段落分享与文字选择 | 自动化覆盖复制、保留选区、链接解析、回跳和歧义处理 | DOM Range 和分享控件通过，系统长按菜单未验证 |
| 移动目录、沉浸阅读 | 390 px 模拟触控打开、跳转、收起目录通过；桌面沉浸进入退出通过 | 移动视口目录、桌面沉浸进入退出通过 |
| Giscus 加载、主题、失败降级 | 真实生产 iframe 就绪；隔离回归覆盖首屏/近视口触发、浅深主题及错误重试、断网提示 | 隔离离线阅读与评论就地提示；真实第三方主题切换未验证 |
| PWA 安装、复访、独立窗口 | 生产 SW 激活、受控访问、离线阅读；隔离 Chrome 原生安装事件与独立窗口；临时配置关进程后复访 | 隔离 SW、离线、缓存清理与恢复；Apple 系统安装入口未验证 |

[样稿逐项结果](metrics/m6-5/compat-preview-repeat.jsonl) · [WebKit 移动样稿](metrics/m6-5/webkit-markdown.png) · [Chrome 模拟两指](metrics/m6-5/chrome-emulated-pinch.png) · [生产搜索截图](metrics/m6-5/ego-search.png) · [生产 PWA 冒烟](metrics/m6-5/production-smoke/browser.jsonl.gz) · [独立应用窗口](metrics/m6-5/chrome-standalone.png)

## 线上字体专项

Chrome 158、macOS、390 × 844 移动视口、HKG 显式代理。五个独立持久配置，从冷访执行到完全关闭 Chrome 进程后复访。使用逐帧可见区汉字的已加载 `unicode-range` 覆盖，CDP 实绘字体和 filmstrip 复核。冷访早期实绘为 STKaiti，最终为 LXGWWenKai-Regular。FOUT 从 FCP 到抽样汉字全稳定，存在约一帧采样误差。首页主要抽查 12 个汉字，文章 54 个。目标字体参与渲染及抽查字形全部稳定均单独记录。

| 情况，均 n=5 | 首屏第一帧文楷 | FCP / LCP | 首见文楷 / 稳定 | FOUT 中位 [范围] | CSS / WOFF2 来源 |
| --- | --- | ---: | ---: | ---: | --- |
| 首访 | 0/5，全回退 | 412 / 680 | 713 / 774 | 349 [318–362] | 网络 / 网络，无 SW |
| 普通刷新 | 4/5 全文楷 | 168 / 268 | 168 / 168 | 0 [0–10] | SW → HTTP 缓存 / SW → HTTP 缓存 |
| 站内进有图文章 | 5/5 部分文楷 | 188 / 188 | 188 / 349 | 115 [99–161] | SW → HTTP 缓存 / HTTP 缓存与新分包网络混合 |
| 关闭进程后复访 | 5/5 全文楷 | 504 / 520 | 504 / 504 | 0 [0–0] | SW → HTTP 缓存 / Cache Storage |
| 暖刷对照，绕过 SW | 5/5 全文楷 | 288 / 520 | 288 / 288 | 0 [0–0] | HTTP 磁盘 / HTTP 磁盘 |
| 清 HTTP 缓存，保留 SW 缓存 | 0/5，全回退 | 152 / 168 | 453 / 453 | 290 [277–312] | SW → 网络读取 CSS / Cache Storage |
| 断网启动，已留缓存 | 5/5 全文楷 | 40 / 60 | 40 / 40 | 0 [0–0] | SW → HTTP 磁盘 CSS / Cache Storage WOFF2 |

时间均为 ms，除注明范围外均报中位数。打开文章有局部 FOUT，原始记录显示每次约 9 个网络分包。五轮有效字体样本最大 CLS 为 0，另外 40 次导航组最大约 0.00052。Media 异步与 `font-display: swap` 下，首次内容和系统回退先显示。HTTP 清理后，CSS 的 SW 路由依设计优先走网络，观察到 worker 等待 227–268 ms。暖刷的普通 SW 和绕过 SW 每次都命中字体缓存，FCP 还受跨进程冷启动、HTML、请求调度与访问先后影响。保留了首轮的 CDP 节点变动、失去控制的刷新，以及浏览器在线标记为 true 的无效“离线”候选。表中离线重测把临时窗口的代理指向不可达端口并确认 `navigator.onLine=false`。 [实际字体 filmstrip](metrics/m6-5/font-first-visit-filmstrip.jpg) · [有效逐帧与网络数据](metrics/m6-5/font-session-repeat.jsonl.gz) · [首轮记录](metrics/m6-5/font-session.jsonl.gz)

## PWA 缓存与版本切换

- Chromium 基线复现字体缓存 203 条，Workbox 索引 192 条。11 条索引已删的响应使用带 Origin 的 Cache Storage 请求，按裸 URL 匹配不到，`ignoreVary: true` 可以匹配。修复把 CDN 缓存淘汰的删除选项改为忽略 Vary。正常读取和写入仍用其他既有校验。版本激活时补清 CDN 缓存中已过期或无索引的旧响应，保留有效缓存及其他来源数据。 [基线诊断](metrics/m6-5/pwa-retention-chrome-diagnostic.jsonl)
- 候选 Chromium 与 WebKit 的 HTML、Vite 资源、WOFF2、WebP 和字体 CSS 分别收敛到 **32 / 72 / 192 / 32 / 6**。预置的到期记录在下一次真实资源写入后从 Cache Storage 消失。关闭浏览器后离线重开，保留页 200、已淘汰页 503。清理隔离配置 Cache Storage 后 503，恢复网络并重新访问后 200 且缓存补写。 [Chromium 容量及升级](metrics/m6-5/verified/retention-chrome-retest.jsonl) · [WebKit 容量及升级](metrics/m6-5/verified/retention-webkit.jsonl)
- Chrome 隔离 A→B 时旧标签继续使用 A 灯箱，新标签读取 B 文章。关闭旧标签后正常激活，B→A 时 B 的旧灯箱仍能打开，Pagefind 切回 A 指针，B 独有文章在线 404、离线 503。专用停用 Worker 注销并保留无关缓存。隔离离线图文、Pagefind、评论、缺图和缓存恢复复测通过。浏览器全量存储回收由系统策略触发，真实系统长期闲置仍待观察。 [Chrome 生命周期](metrics/m6-5/verified/chrome.jsonl.gz) · [WebKit 生命周期](metrics/m6-5/verified/webkit.jsonl.gz)

## 工程回归

- Node.js 24.18.0、pnpm 10.22.0。媒体验证覆盖 578 个字体资源及文章媒体，类型检查 0 错误，自动化 44/44，生产构建成功。修正 Giscus 线上域名夹具被 SW 接管及搜索测速旧 WASM 路径后重跑，保留原失败日志。 [媒体](metrics/m6-5/final-verify-media.log) · [类型](metrics/m6-5/verified-type-check.log) · [测试](metrics/m6-5/final-test.log) · [构建](metrics/m6-5/final-build.log) · [原失败](metrics/m6-5/node24-test.log)
- 基线本地生产 `sw.js` 和 Manifest 的 SHA-256 与线上相同。生产 SW 允许根作用域和 `no-store`。线上与 macOS 本地 Pagefind 指针哈希各自有效，内容寻址修订字节存在差异，以实际线上指针和词条请求为准。双入口产物使本地生产 `dist` 约 586 KiB、Pagefind 约 292 KiB，超 M6.1 建议预算 460/175 KiB，来自 M6.4 已引入的兼容发布机制。 [线上报头与哈希](metrics/m6-5/production-integrity.txt) · [线上搜索](metrics/m6-5/interaction-rerun/chrome-production-interaction.jsonl.gz)
- 正式部署的 GitHub Actions 生产作业和 M6.4 PR Check 成功。生产 R2 在站点和 Giscus 两个 Origin 各抽查 5 项，全部通过字节、MIME、缓存和 CORS 校验，主站 Origin 有 4 次网络失败后重试。普通文章发布的增量路径经源码及自动化确认，已验收字体清单走轻量校验，仅同步缺失对象，异常时升级为全量。本轮无正式文章写入。 [生产作业](https://github.com/nealzhu/day/actions/runs/47134105151) · [PR Check](https://github.com/nealzhu/day/actions/runs/46956536725) · [R2 验证](metrics/m6-5/r2-font-smoke.log)

## 复现

在仓库根目录执行。预览只监听 loopback，浏览器配置均为一次性实例。PWA 两个浏览器轮流操作同一个夹具。

```sh
evidence=docs/acceptance/m6/metrics/m6-5
pnpm run verify:media
pnpm run check
pnpm test
pnpm run build

pwa_run="$(mktemp -d)"
node docs/acceptance/m6/tools/pwa-fixtures.mjs "$pwa_run"
node docs/acceptance/m6/tools/pwa-server.mjs "$pwa_run"
# 另一个终端，以相同 pwa_run 路径运行。
node "$evidence/pwa-retention.mjs" "$pwa_run" chrome --upgrade
node "$evidence/pwa-retention.mjs" "$pwa_run" webkit --upgrade
node docs/acceptance/m6/tools/pwa-browser.mjs /tmp/qians-pwa-results
node docs/acceptance/m6/tools/pwa-browser.mjs /tmp/qians-pwa-results webkit

# 样稿预览启动后另开终端运行 compat-preview。
node docs/m4.2/preview.mjs
node "$evidence/compat-preview.mjs" /tmp
QIANS_TEST_PROXY=http://127.0.0.1:7890 node "$evidence/font-session.mjs" /tmp/qians-font-session.jsonl
```

回归前的容量缺陷可以从 `4efdf1c` 构建同款 PWA 夹具，执行当前分支的容量脚本且省略 `--upgrade`。线上设备使用独立测试浏览器，保留个人浏览器的缓存与站点数据。
