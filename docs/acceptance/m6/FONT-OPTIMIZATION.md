# M6.2 · 中文字体分包与首访优化

建议采用 `v1.530-r1` 的**字频与文章共现分包**。按当前正式语料构建的隔离移动首页，WOFF2 从 **532 降至 204 KiB**，总传输从 **592 降至 261 KiB**。技术长文、生活长文和无图长随笔均达到各自 WOFF2 预算，暖刷新字体传输保持 0 B。扩充至九篇文章的首页仍需 485 KiB 字体，长随笔的最后一包也晚约 0.51 s。这两项是采用新分包后的主要取舍。 [M6.1 基线](BASELINE.md) · [瓶颈](BOTTLENECKS.md) · [性能预算](PERFORMANCE-BUDGET.md)

## 分包与语料

- **对照组**沿用 M4.1 的 cn-font-split 产物和全部 321 个 WOFF2。首轮只为现有分包加装共享包时，留出长文容易同时下载新旧包，本轮重新划分全部码位。 [M4.1 字体实验室](../../m4.1/README.md) · [首轮实验](FONT-PILOT.md)
- **字频分层**把站点公共汉字与前 260 个通用高频汉字放入同一包。拉丁字母、组合音标和常见标点共用另一包。其余汉字按频率分段，每包 16–32 个；低频尾部按码位顺序每包最多 192 个。字频由 Jieba 0.42.1 词典中词频累加到每个汉字，再加入有限的本地文档频次权重。 [界面文字](font-corpus/interface.txt) · [Jieba 词典](https://github.com/fxsjy/jieba)
- **字频与共现**沿用同一字频、分段大小和共享包。在排名 261–4,700 的分段内，以最高频剩余字为种子，按训练文章集合的 Jaccard 相似度选同包字符，频率排名用于打破平局。训练数据包含 20 段独立的生活、文化及技术文本，以及 M4.2 的 `lab-code`、`lab-depth`。 [训练文本](font-corpus/training.txt) · [生成脚本](tools/font-optimize.py)
- **留出语料**包括正式两篇文章、M4.1 技术／生活／随笔样稿、M4.2 Markdown 长文，以及本阶段另写的《盐沼札记与等潮线》。留出正文、标题与摘要均未用于候选分组。《盐沼札记》含扩展区汉字、繁体、预组合与分解音标、全角字符和代码块。 [留出样稿](font-heldout/m62-estuary/index.md)

两个候选使用同一个带固定 SHA-256 的上游 TTF。FontTools 直接执行指定的 Unicode 分组，便于让两组共享同一套字形闭包和压缩设置。继续用 M4 的覆盖校验器逐包核对 CSS 声明、WOFF2 实际 cmap 和内容哈希。候选每包同时作用于所有文章，发布文章时直接复用已提交的字体。 [上游 v1.530](https://github.com/lxgw/LxgwWenKai/releases/tag/v1.530) · [覆盖校验器](../../../labs/typography/verify-fonts.py)

| 产物 | WOFF2 数 | WOFF2 总字节 | 单包 B，最小／中位／P95／最大 | CSS 原始／gzip／Brotli，B | 码位 |
| --- | ---: | ---: | --- | --- | ---: |
| 现有 | 321 | 13,333,240 | 840 / 39,836 / 88,780 / 103,692 | 218,815 / 71,771 / 43,092 | 46,926 |
| 字频分层 | 575 | 11,970,680 | 2,404 / 10,732 / 71,940 / 87,120 | 222,564 / 61,822 / 40,594 | 46,926 |
| 字频与共现 | 575 | 11,970,376 | 2,412 / 10,732 / 71,940 / 87,120 | 222,570 / 61,858 / 40,546 | 46,926 |

## 性能对照

复用 M6.1 的 Chrome CDP 与 Lighthouse。每组 5 次，固定桌面 1440 × 900 原生网络和移动 390 × 844 限速，其中限速为 150 ms、下行 600,000 B/s、上行 200,000 B/s、CPU 4×。Chrome 每对从新 context 冷访，再在同页刷新。静态站和字体分别从 loopback 的不同端口提供，使用 Brotli 和与发布规则相同的 WOFF2 缓存寿命。每个 A/B 组使用相同 HTML 内容、图片和渲染设置。当前正式语料构建只有两篇文章。扩充构建复用 M4.2 样稿及额外留出稿，共九篇。所有比较均在隔离环境，生产域名的 CDN 缓存、网络尾部和真实用户分位数仍需发布后采样。 [静态夹具](tools/font-staging.mjs) · [对照汇总](metrics/font-optimization/summary.json)

以下为移动限速的五次中位数。字节包括 CDP 记录的网络开销，括号为 WOFF2 请求数。

| 冷访场景 | 原版 WOFF2 KiB | 字频分层 KiB | 字频与共现 KiB | 参考上限 KiB |
| --- | ---: | ---: | ---: | ---: |
| 两篇文章的首页 | 532（18） | 203（7） | 204（7） | 375 |
| 扩充首页 | 948（26） | 489（41） | 485（40） | 375 |
| 工程分类 | 611（20） | 339（22） | 339（22） | — |
| 有图短文 | 581（19） | 273（15） | 273（15） | 375 |
| 无图短文 | 540（18） | 246（12） | 246（12） | 375 |
| 技术长文 | 866（25） | 560（50） | 539（47） | 650 |
| 生活长文 | 841（24） | 424（35） | 414（34） | 650 |
| 无图长随笔 | 1,339（32） | 916（99） | 890（95） | 950 |
| 留出 Markdown 长文 | 1,110（29） | 580（54） | 531（49） | 650 |
| 留出生僻字长文 | 2,353（55） | 1,170（93） | 1,160（92） | 950 |

- **页面加载。** 两篇文章的移动首页总传输 592 → 261 KiB，低于 500 KiB。CDP 的 FCP / LCP 中位数为 480 / 696 → 488 / 704 ms。独立 Lighthouse 同场景为 629 / 983 → 496 / 727 ms，两组 TBT 均为 0。以 CDP 的同条件对照作为主要判据，关键导航与搜索没有超过 15% 且超过 100 ms 的 FCP、LCP 或语义就绪回退。共现方案常规导航最大 CLS 约 0.0051。所有已测暖刷新 WOFF2 均为 0 B。 [导航与 Lighthouse 原始数据](metrics/font-optimization/)
- **长尾。** 隔离扩充首页总传输 1,106 → 641 KiB，仍超 500 KiB。无图长随笔最后一包 3.01 → 3.53 s，同组 FCP 与 LCP 496 → 528 ms。多包的请求开销与下载字节分开判定。留出生僻字文章下载量约减半，但仍超 950 KiB。当前范围保持完整字形和可访问内容。
- **命中与利用。** 取页面主区实际 DOM 文本的互异码位，与实发请求的分包 cmap 相交。技术长文的分包利用率 16.4% → 18.3%，无图长随笔 11.8% → 14.3%，留出生僻字文章 4.9% → 7.8%。DOM 口径排除主区之外的界面文字，可能计入代码块。Chrome 实绘裁决另用 CDP 字形抽样。逐包匹配中位值、命中码位数和加载范围计数保存在汇总文件中。 [汇总](metrics/font-optimization/summary.json)
- **会话复用。** 移动从生活文点击相邻长文，原版第 2 页复用 24/32 个请求，共现方案 34/65，按请求计的复用率从 75% 降至 52%。同期两页累计字体传输却从 1,296 降至 652 KiB，普通字频方案为 748 KiB。桌面从生活文到技术文，累计 927 → 637 KiB，普通字频为 651 KiB。以同会话实传字节和请求数共同判断。
- **版本升级。** 在同一站点与字体来源先访问旧首页，再切换修订，五次移动限速读数均重新下载 7 个新 URL，单次约 204 KiB，随后正常刷新为 0 B。旧缓存和新分包各自独立，回滚后旧页面仍可请求旧文件。
- **动态搜索。** 输入留出词「珪璋潮汐校记」后能够定位新内容。移动搜索弹窗可见中位数约 48 → 44 ms，首次结果约 791 → 788 ms。开弹窗至结果出现共追加字体约 64 → 28 KiB。 [交互与升级原始数据](metrics/font-optimization/)

## 加载策略独立实验

| 实验 | 五次同条件移动限速结果 | 决策 |
| --- | --- | --- |
| 公共字符包 preload 与优先级 | 共享包首次请求 CDP 记为 VeryHigh，冷读完成中位约 1,305 ms。仅 preload 一个共享包后完成约 546 ms，追加 `fetchpriority=high` 后约 548 ms，两组的初始优先级均记为 High。首页 LCP 752 → 876 / 884 ms，技术长文 560 → 700 / 684 ms。 | 保留 CSS 按需发现，省下的字体等待会与首屏关键请求竞争。 |
| CSS 声明大小 | 固定候选和 WOFF2 URL，将合并范围展开成等价的单码位声明。首页字体 CSS 实传 40,958 → 55,333 B，FCP 512 → 524 ms。 | 保留相邻码位合并和压缩。整套新 CSS 原始体积略增，Brotli 和 gzip 体积均下降。 |
| 不可见文本 | 在单独页面用「𠮷」测隐藏与离屏布局，每种情况 5 次。`display:none` 及 10,000 px 外的 `content-visibility:auto` 延至展示后才请求。单用 `visibility:hidden`、`opacity:0` 或排在视口外仍发起请求。 | 保持正常布局与可访问文本。 |
| `font-display` 及系统回退 | 人工将每个 WOFF2 延迟 4 s。原版和共现方案用 `swap`，H1 五次均先由 PingFang 绘制，之后切至 LXGWWenKai-Regular。改成 `fallback` 后五次在本次导航最终仍用 PingFang。共现 `swap` 的强制延迟 CLS 最大 0.0041。 | 保留现有回退字体栈和 `swap`。 |

[加载策略原始数据](metrics/font-optimization/raw/loading/) · [可见性探针](metrics/font-optimization/visibility.json)

## 字形和视觉回归

- 两种候选均覆盖 46,926 个码位。对每个码位核对轮廓及横、纵向度量，差异为 0。上游包含 41 个变体序列，原有发布分包和两个候选的 cmap 均不包含这些序列，普通 Unicode 布局覆盖保持相同。 [逐字形审计](metrics/font-optimization/outlines.json)
- 对首页、技术长文、留出生僻字页面和动态搜索，分别保存 390 与 1440 px、明暗主题的对照。Chrome 报告的实际 PostScript 字体与抽查字形数相同。字标、文章标题、字号、行高、选段位置、整页高度和横向溢出无差异。桌面留出稿中分解音标 `résumé` 的单行后续字符有约 0.44 CSS px 的亚像素偏移，换行与行高保持相同。 [浏览器字形与布局](metrics/font-optimization/visual/) · [桌面技术文](metrics/font-optimization/visual/desktop-dark-tech.png) · [移动留出稿](metrics/font-optimization/visual/mobile-light-rare.png) · [动态搜索](metrics/font-optimization/visual/mobile-dark-search.png)

## 工程集成、发布与回滚

- 仓库中的 `labs/typography/fonts/v1.530-r1/` 含 575 个内容寻址 WOFF2、版本化 CSS 和原 OFL。生产 HTML 和 Giscus 主题使用独立的 `fonts/lxgw-wenkai/v1.530-r1/` 前缀。正式 `dist/` 无字体副本，预览构建提供一份本地字体。
- 原版 `v1.530/` 保留。修订目录独立锁定 CSS SHA-256、包数、内容哈希和 OFL。R2 现有增量发布流程先补齐对象，最后上传 CSS。政策 v2 首次完整复核站点及 Giscus 两个 Origin，通过后才记录验收。常规文章发布继续只做四个 CDN 冒烟请求。独立 loopback 环境中，部署校验器对两个 Origin 各验证了 577 个对象。 [字体清单](../../../scripts/font-assets.mjs) · [发布门槛](../../../scripts/sync-media.mjs)
- 获确认后，沿用现有 Production Deploy，由 GitHub Actions 上传新增修订并校验再发布 Pages。正式上线后可用 `pnpm run verify:cdn-fonts` 与带 `--comments` 的同一命令复验 CDN，并在公开页面抽样验证详情和评论。
- 回滚时可恢复上一版 Pages 部署，原 R2 URL 继续有效。需要持久回滚时，将 `fontRelease` 设回同模块的 `baselineFont`，再走原有发布流程。旧网页和新网页可继续请求各自的版本。此次工作仅验证隔离环境，生产站点、生产 CORS、缓存规则和凭据均维持原状。
- 媒体与字体校验、Astro 类型检查、43 项自动化测试和生产构建均通过。两次从同一上游 TTF 生成的共现字包与 CSS 逐文件相同。

## 复现

从仓库根目录运行。首次生成约需 24 MB 临时产物，另预留上游字体、浏览器输出和临时构建空间。参数中的 Python、FontTools、Brotli 与 Jieba 版本是已复验组合。

```sh
font_work=$(mktemp -d)
curl -fL 'https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/LXGWWenKai-Regular.ttf?raw=1' -o "$font_work/upstream.ttf"
for candidate in frequency cooccurrence; do
  uv run --python 3.12 --no-project --with fonttools==4.68.0 --with brotli==1.2.1 --with jieba==0.42.1 \
    python docs/acceptance/m6/tools/font-optimize.py "$font_work/upstream.ttf" "$font_work/$candidate" \
    --strategy "$candidate" > "$font_work/$candidate.json"
  uv run --python 3.12 --no-project --with fonttools==4.68.0 --with brotli==1.2.1 \
    python labs/typography/verify-fonts.py "$font_work/upstream.ttf" "$font_work/$candidate"
done
uv run --python 3.12 --no-project --with fonttools==4.68.0 --with brotli==1.2.1 \
  python docs/acceptance/m6/tools/font-outline-audit.py "$font_work/upstream.ttf" \
  labs/typography/fonts/v1.530 "$font_work/frequency" "$font_work/cooccurrence" > "$font_work/outlines.json"
```

用 `node docs/acceptance/m6/tools/font-staging.mjs --work "$font_work" --build --port 4632` 开第一次隔离构建。用相同目录开启 `--variant frequency --port 4633` 及 `--variant cooccurrence --port 4634`。附加 `--published` 可使用两篇正式文章对应的构建，该构建首次也需传 `--build`。每个服务器均为本地 HTTP，字体由端口加 100 的来源提供。各组使用 `--local-origin http://localhost:对应端口`。

```sh
node docs/acceptance/m6/tools/browser.mjs --site local --font-cases \
  --local-origin http://localhost:4632 --out "$font_work/bench/baseline" \
  --filter '^(desktop/native|mobile/shaped)/(cards|list|category|pictured|unpictured|tech|life|essay|heldout|markdown)$'
node docs/acceptance/m6/tools/browser.mjs --site local --font-cases --suite interaction \
  --local-origin http://localhost:4632 --out "$font_work/interactions/baseline" \
  --search-query 珪璋潮汐校记 --filter '^(desktop/native|mobile/shaped)/(search|cross-article)$'
node docs/acceptance/m6/tools/font-visual.mjs --origin http://localhost:4632 --out "$font_work/visual/baseline"
uv run --python 3.12 --no-project --with brotli==1.2.1 \
  python docs/acceptance/m6/tools/font-results.py "$font_work" > "$font_work/summary.json"
```

其余候选在同一脚本中换端口与输出目录。两篇文章构建用 `published` 结果目录及 `^(desktop/native|mobile/shaped)/(cards|list)$`。Lighthouse 用 `lighthouse.mjs --local-origin` 和 `^local-mobile-shaped-cards$`。加载对照用 `--experiment preload`、`priority`、`expanded` 或 `fallback`，其它参数与控制组相同。回退注入用 `browser.mjs --suite interaction --font-delay 4000 --filter '^desktop/native/font-fallback$'`。升级成本用共现版两篇文章构建及 `--font-cases --suite interaction --filter '^(desktop/native|mobile/shaped)/font-upgrade$'`。可见性探针用 `font-visual.mjs --visibility`。 [原始记录目录](metrics/font-optimization/)
