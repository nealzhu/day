# M6.3-F · 中文字体闪变感知优化

站点正文采用楷体优先回退，并将字体声明切到 R2 的 `faces.896d015a899090f8.css`。声明内容和 575 个 v1.530-r1 WOFF2 子集沿用 M6.3。新 CSS 使用 `public, max-age=31536000, immutable`，继续通过 `media="print"` 异步加载。旧 CSS 仍供历史页面和 Giscus 使用。部署流程先条件创建别名并校验内容、缓存头和 CORS，再发布 HTML。

## 线上对照

2026-12-03，北京时间。Ego Lite Chromium 158，1280 × 860 桌面和 390 × 844 模拟移动视口各一次。B 表示 qians.day，W 表示潮流周刊。每格为 **FCP / 首见目标字体 / 首屏字体稳定 / FOUT**，单位 ms，另列观测窗口内 CDP 请求数（含缓存）。跨站数值用于解释行为，页面和网络开销各异。

| 场景 | B 桌面 / 移动 | W 桌面 / 移动 | 请求数 B / W（桌面，移动） |
| --- | --- | --- | --- |
| 首次冷缓存路径 | 248/722/722/474 · 220/446/446/226 | 328/454/704/376 · 256/388/472/216 | 15, 15 / 55, 37 |
| 普通刷新 | 240/252/252/12 · 216/307/307/91 | 128/128/128/0 · 152/152/152/0 | 16, 16 / 56, 37 |
| 强制刷新 | 236/470/470/234 · 220/445/454/234 | 160/214/284/124 · 152/216/227/75 | 16, 16 / 55, 37 |
| 站内进文章 | 264/276/346/82 · 260/260/306/46 | 184/184/184/0 · 180/180/180/0 | 27, 27 / 63, 53 |
| 浏览器返回 | BFCache 恢复 · BFCache 恢复 | BFCache 恢复 · BFCache 恢复 | 两站各 0 个字体请求 |
| 关标签页后复访 | 248/274/274/26 · 236/250/250/14 | 132/132/132/0 · 124/124/124/0 | 16, 16 / 55, 36 |

- 两站普通刷新和复访的 WOFF2 实传均为 0 B。qians.day 的 7 个首页分包已缓存，但字体 CSS 每次仍花 123–198 ms 返回 304。潮流周刊请求同源 `jinkai.css`，七天缓存，暖访 CSS 也为 0 B。其源码用 `preload as=style`、楷体回退、字体 CDN 预连接、内联站点样式和悬停预渲染。站内测量直接激活链接，未人为触发悬停。 [HeadCommon](https://github.com/tw93/Weekly/blob/main/src/components/HeadCommon.astro) · [字体分包](https://github.com/tw93/Weekly/blob/main/public/fonts/jinkai.css) · [回退栈](https://github.com/tw93/Weekly/blob/main/src/styles/theme.css) · [Vercel 配置](https://github.com/tw93/Weekly/blob/main/vercel.json) · [Astro 配置](https://github.com/tw93/Weekly/blob/main/astro.config.mjs)
- qians.day 冷读路径在 Ego Lite 对该标签页绕过缓存，CSS 和字体均实传。潮流周刊在同操作下仍命中原配置的磁盘缓存，表中冷读改用独立 Chrome 新 context 的真实网络结果，两组 CSS 均为 200 实传。返回样本的 `pageshow.persisted` 为 true，保留上一页画面，无新 FCP。非返回路径观测到最大 CLS 为 B 0.0098、W 0.00022。 [Ego Lite 瀑布](metrics/font-fout/ego.jsonl.gz) · [潮流周刊独立冷访](metrics/font-fout/weekly-fresh.jsonl.gz)

## 实现对照

以 `origin/main` 的 `5b5b420` 为基线。Chromium 使用真实构建产物和两路本地 HTTP，桌面 60 ms / 5 MB/s，移动 150 ms / 600 kB/s。另加 CSS 源站响应延迟 110 ms 的对照模拟重验证晚于 FCP。每组每视口三次，交替顺序。逐帧检查可见选区字形区间的加载状态，CDP 复核实际字体，Trace 截图复核可见切换。首次可见目标字体和稳定时间取导航起点。FOUT 从首次内容绘制至抽样首屏汉字稳定，存在约一帧误差。稳定指抽查范围内的可用目标字形到齐。

| 场景（每格 n=3，中位数 ms） | 基线 FCP / 首见 / 稳定 / FOUT | 交付版 FCP / 首见 / 稳定 / FOUT | 首帧完整文楷 基线 → 交付 |
| --- | --- | --- | --- |
| 桌面冷访 | 160 / 292 / 358 / 198 | 156 / 304 / 356 / 198 | 0/3 → 0/3 |
| 桌面暖刷 | 152 / 199 / 199 / 47 | 172 / 172 / 172 / 0 | 0/3 → 3/3 |
| 桌面关页复访 | 152 / 188 / 188 / 32 | 168 / 168 / 168 / 0 | 0/3 → 3/3 |
| 移动视口冷访 | 352 / 706 / 1,004 / 648 | 348 / 705 / 997 / 657 | 0/3 → 0/3 |
| 移动视口暖刷 | 340 / 349 / 349 / 9 | 356 / 356 / 356 / 0 | 1/3 → 3/3 |
| 移动视口关页复访 | 344 / 344 / 344 / 0 | 364 / 364 / 364 / 0 | 2/3 → 3/3 |

冷访两版首页均 14 个请求，其中 1 个声明、7 个 WOFF2，总传输约 298 KiB。暖刷和复访的 CSS 从网络 304（245 B）变为内存或磁盘命中（0 B），各省一次网络请求。首页最大 CLS 0.00021。进入需要未缓存子集的文章仍有局部换字，桌面和移动的 FOUT 中位分别为 130 与 398 ms，最大 CLS 0.0047。BFCache 返回观察到 0 个字体请求。 [实际构建对照](metrics/font-fout/builds.jsonl.gz)

- 回退栈加入 `STKaiti`、`KaiTi`，其后仍为苹方、微软雅黑和 serif。阻断 CSS 后，CDP 确认 macOS 标题及首段实绘从 `PingFangSC-Regular` 变为 `STKaiti`，两者标题一行、首段两行，封面位置相同。楷体的笔画更接近最终文楷。冷访两版首屏都最终使用 `LXGWWenKai-Regular`。 [实绘对照](metrics/font-fout/filmstrip.jpg)
- `preload as=style` 把初始优先级从 VeryLow 提到 VeryHigh，隔离组暖访问与 immutable + print 相同。真实 CDN 冷回放每组 3 次，print / preload / print + preconnect / preload + preconnect 的首次文楷为 **474 / 475 / 468 / 454 ms**，FOUT 中位为 **248 / 281 / 228 / 213 ms**。预连接样本的 CSS 请求仍列出完整建连阶段，print + preconnect 也出现 699 ms 的 FOUT 长尾。暖访问收益以消除验证请求为主，保留 print，暂不加入预连接。
- 额外测试内联前 4 条 `@font-face`，移动冷访首见文楷约 **701 → 561 ms**、稳定 **986 → 873 ms**，暖访两组均 0 ms。为保持暖访问方案简单，保留外部声明。继续用 `swap`，未以 `fallback` 或 `optional` 跳过目标字体。 [隔离策略对照](metrics/font-fout/strategies.jsonl.gz) · [真实 CDN 回放](metrics/font-fout/real.jsonl.gz)

## WebKit 与故障

- macOS Playwright WebKit 27.2 持久配置各一次。普通刷新 FOUT **116 → 0 ms**（桌面）和 **112 → 0 ms**（移动视口），首屏文楷出现在首帧。关标签复访分别 **128 → 18 ms** 和 **131 → 19 ms**，服务端记录确认 CSS 和 WOFF2 均无网络请求。转进文章为 **126 → 17 ms** 和 **125 → 13 ms**。临时配置关页后会重新请求 CSS。该引擎未提供 CLS API，真实 iOS / Android 手机未测。 [持久配置](metrics/font-fout/webkit-persistent.jsonl.gz) · [临时配置与故障](metrics/font-fout/webkit.jsonl.gz)
- 模拟移动 Chromium 的 CSS、WOFF2 分别返回 503 或延迟 2.5 秒。FCP 为 **364–380 ms**。503 时保留可见楷体回退，延迟后最终均为 **54/54** 个抽样独立汉字目标字形，最慢全部稳定为 8.17 秒，最大 CLS 0.00042。WebKit 同样通过可读和最终字体检查。禁用 JS 的 `noscript` 路径由实际生产构建浏览器测试覆盖。 [Chrome 故障](metrics/font-fout/faults.jsonl.gz)
- 本 PR 未触发生产部署。合并后由现有 CDN 验证流程发布并检查新 URL，回滚可恢复前一版 Pages 发布，两个 CSS 地址均可继续使用。
