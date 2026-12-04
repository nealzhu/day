# 运维手册

## 部署和 R2

Pages 项目 `qians-day` 的生产分支是 `main`，R2 桶 `website` 通过 CDN 域名交付媒体。每次发布先对照 main SHA 与 [Production Deploy](https://github.com/nealzhu/day/actions/workflows/deploy.yml)，再在正式域名检查 HTML、`/sw.js`、Manifest、一个正文 WebP 和一个 WOFF2。涉及搜索时查 Pagefind 指针指向的版本和首次词条请求。先处理失败步骤，再重跑受影响的发布。 [交付架构](ARCHITECTURE.md)

| Actions 配置项 | 用途 |
| --- | --- |
| Variable `R2_BUCKET` | 固定为 `website` |
| Secret `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 账号标识，供 Pages 与 R2 使用 |
| Secret `CLOUDFLARE_API_TOKEN` | Wrangler 的 Pages 发布凭据 |
| Secrets `R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` | R2 S3 接口凭据，允许列出对象、条件创建对象及移除失效的 CDN 验收标记 |

- **同步失败。** 核对生产环境变量、凭据范围和步骤日志中的分页请求与条件 PUT。媒体先运行 `pnpm run verify:media` 检查路径及内容哈希。字体先确认版本目录、CSS 哈希、WOFF2 签名及 OFL，再看 `_cdn-acceptance/` 标记对应的清单与策略。重跑复用已创建对象。
- **字体交付异常。** 用原始 URL 和 `Origin: https://qians.day`／`Origin: https://giscus.app` 检查字节、CORS、MIME 和缓存头。哈希 CSS、WOFF2 应为一年 immutable，稳定 CSS 和 OFL 走 `no-cache`。若确认 CDN 保留旧的 CORS 表示，先用带查询参数的请求对照缓存未命中，再按已确认的受影响前缀清除边缘缓存并复查原地址。站点若另行配置 CSP，字体及字体样式所用的 CDN 须获允许。 [R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/) · [Cloudflare 前缀清理](https://developers.cloudflare.com/cache/how-to/purge-cache/purge_by_prefix/)
- **只读全量复核。** 在仓库根目录执行 `pnpm run verify:cdn-fonts` 和 `pnpm run verify:cdn-fonts --comments`。每个 Origin 校验完整字体清单。手动发布时的 `full_cdn_font_check` 会在部署作业中强制全量复核两个 Origin。
- **字体升级与保留。** 在隔离预览生成和验证新修订，更新 [fontRelease](../scripts/font-assets.mjs)，复核正文与 Giscus，再通过现有工作流发布。保留仍服务历史版本的 R2 对象。图片字节变化也换哈希地址。字体回滚按下节选用已部署产物或从源码重发。
- **Pages 发布或回滚。** 部署失败核对 Wrangler 项目、分支、权限与 dist。记录当前和目标生产部署的 SHA 与唯一 Pages URL。目标仍提供有效根作用域 Worker 时，可在 Pages Deployments 切回已知健康的生产产物。目标早于 PWA 时按下文先退役。回滚后验证域名响应、旧页面的哈希资源、Pagefind、Worker 生命周期和复访。 [Pages 回滚](https://developers.cloudflare.com/pages/configuration/rollbacks/)

正常更新文章时，已有对象复用，文字修改预期为 0 次条件 PUT，新增图片只上传缺失键；已验收字体通常 5 次 GET。按 Actions 日志检查 R2 清单分页、对象复用、PUT、CDN 校验模式、重试次数及各阶段耗时。常态同步建议中位 ≤5 s，Pages 步骤建议中位 ≤15 s。全量独立统计。 [增量回归测试](../tests/font-sync.test.mjs)

## 旧字体源码回滚

切回已部署的健康 Pages 产物时，页面继续读取该产物引用的 R2 字体，直接验证这些 URL 即可。需要让后续从 `main` 构建的发布持续使用旧字体时，另开源码回滚 PR。下面用旧版 `v1.530` 演示。

1. 在干净工作树拉取最新 `origin/main` 后创建回滚分支。从固定提交恢复完整目录，包含 321 个 WOFF2、CSS 和 OFL。浅克隆缺少固定提交时，下面的命令会按 SHA 取回。提交恢复后的目录，确保 Actions 的新检出包含全部文件。

   ```sh
   git fetch origin main
   git switch -c revert/wenkai-v1-530 origin/main
   font_snapshot=a1ba771a9a04925145d78058df4a374745a83b49
   git cat-file -e "$font_snapshot^{commit}" 2>/dev/null || git fetch --depth=1 origin "$font_snapshot"
   git restore --source="$font_snapshot" --staged --worktree -- labs/typography/fonts/v1.530
   ```

2. 在 [font-assets.mjs](../scripts/font-assets.mjs) 把 `fontRelease` 定义换成以下内容。目录必须是此次恢复并提交的路径。站点、评论、预览和发布校验共用此配置。

   ```js
   export const fontRelease = Object.freeze({
     ...baselineFont,
     directory: 'labs/typography/fonts/v1.530',
   });
   ```

3. 运行 `pnpm run verify:media`、`pnpm run check`、`pnpm test` 和 `pnpm run build`。清单应含 324 项，正文引用 `v1.530/faces.a59f232fe7586593.css`，Giscus 主题引用 `v1.530/faces.css`。在 PR Check 通过后按正常流程审核合入。
4. 跟踪合并 SHA 的 Production Deploy。同步阶段复用历史对象，按需创建哈希 CSS 别名，待 CDN 校验通过再发布 Pages。保留两个字体前缀。部署成功后，在对应的回滚提交检出中分别运行 `pnpm run verify:cdn-fonts` 和 `pnpm run verify:cdn-fonts --comments`，再检查正文和 Giscus 实际用字。恢复 `v1.530-r1` 时通过新的 PR 恢复正式配置，并将临时恢复的旧目录移回 Git 历史。 [部署工作流](../.github/workflows/deploy.yml)

## PWA 更新与停用

启用 PWA 时，生产 `/sw.js` 应返回 JavaScript、`Service-Worker-Allowed: /` 及 `no-cache, no-store, must-revalidate`。Manifest 应返回 `application/manifest+json` 并重验。确认新 Worker 到达 waiting 后关闭旧版本受控标签页，再打开新页面确认激活。出现缓存故障时，用一次性浏览器配置记录 Worker、Cache Storage 和 Workbox 索引，并复测离线缺页与联网恢复。避免清理个人浏览数据。

| 运行时缓存 | 条数 × 单条上限 | 过期 |
| --- | --- | --- |
| HTML | 32 × 384 KiB | 30 天 |
| 站内哈希 CSS／JS | 72 × 128 KiB | 45 天 |
| CDN WOFF2 | 192 × 96 KiB | 45 天 |
| CDN WebP | 32 × 640 KiB | 30 天 |
| CDN 字体 CSS | 6 × 384 KiB | 45 天 |

表内总响应体理论上限为 61.25 MiB，另计元数据和浏览器存储开销。安装期预算为 192 KiB、最多 12 个哈希依赖。浏览器配额可提前回收内容。 [缓存规则](../src/pwa/sw.ts) · [预缓存预算](../scripts/pwa.mjs)

回滚到已有 PWA 的发布时沿用 `/sw.js`，复查多标签页切换与双方版本的旧灯箱、搜索和离线复访。

### 回滚到 PWA 之前

1. 等当前生产发布结束，在回滚窗口暂停合入会触发普通生产发布的 PR。记录当前部署、回滚目标和实际退役作业的 SHA。用 [Production Deploy](../.github/workflows/deploy.yml) 手动运行 `main`，启用 `disable_pwa`。这一步先发布当前站点内容与同地址的退役 Worker。
2. 核对生产 `/sw.js` 返回 200、JavaScript MIME、根作用域及禁缓存头，且字节与[退役 Worker](../scripts/pwa-retire.js)一致。在先前由旧 Worker 控制的隔离浏览器中触发更新，可通过 DevTools 的 Service Workers 面板选择 Update。等旧注册与 `qians-pwa-*` 缓存已清理，并检查无关缓存仍在。关闭旧标签后重开，确认无 Worker 控制、无安装入口，在线阅读可用。
3. 若还要撤回站点内容，用目标源码构建旧站点，随同目标产物继续在根路径发布退役脚本，覆盖在上一步尚未回访的浏览器。直接切回缺少 `/sw.js` 的旧 Pages 产物会令更新返回 404，旧 Worker 仍可能控制页面。

以下在仓库根目录以 Bash 或 Zsh 执行，使用 Node.js 24 及目标提交锁定的 pnpm。示例目标 `e48e406` 早于 PWA。执行时将两个 SHA 分别换成已选目标与实际成功的退役作业 SHA，并确认旧站点所引用的 R2 媒体和字体仍可读取。

```sh
set -e
target_sha=e48e406e5c9b66b7b740959d2ed13995e3d370df
retire_sha=a1ba771a9a04925145d78058df4a374745a83b49
rollback_work=$(mktemp -d)
git worktree add --detach "$rollback_work/source" "$target_sha"
pnpm --dir "$rollback_work/source" install --frozen-lockfile
pnpm --dir "$rollback_work/source" run verify:media
MEDIA_BASE_URL=https://site-cdn.qians.day pnpm --dir "$rollback_work/source" run build

dist="$rollback_work/source/dist"
test ! -e "$dist/sw.js"
test ! -e "$dist/manifest.webmanifest"
sw_headers=$(git show "$retire_sha:public/_headers" | sed -n '/^\/sw\.js$/,/^$/p')
test -n "$sw_headers"
git show "$retire_sha:scripts/pwa-retire.js" > "$dist/sw.js"
printf '\n%s\n' "$sw_headers" >> "$dist/_headers"
```

在隔离环境确认产物能显示目标内容，并验证曾由旧 Worker 控制的浏览器即使错过第一步也会收到退役脚本。验收后由维护者把这份 `dist` 发布到 `qians-day` 的生产分支，记录新 Pages URL、目标 SHA 与退役作业 SHA。 [Pages 直接上传](https://developers.cloudflare.com/pages/get-started/direct-upload/)

```sh
pnpm exec wrangler pages deploy "$dist" --project-name=qians-day --branch=main
```

上线后按第 2 步复查正式域名及缓存，另核对旧版文章、图片、搜索和评论。停用期间继续保留这个 `/sw.js` 响应。后续普通 `main` 发布会按主线重新构建并默认开启 PWA，恢复前先确认待发布版本和客户端更新路径。

## 回归与性能

从仓库根目录运行。浏览器使用临时隔离配置，测量输出写进本次运行专用目录。

```sh
pnpm run verify:media
pnpm run check
pnpm test
pnpm run build

run=$(mktemp -d)
node scripts/performance/browser.mjs --site=production --samples=5 \
  --filter='^mobile/shaped/(cards|category|pictured|unpictured)$' --out="$run"
uv run --python 3.12 --no-project --with fonttools==4.68.0 --with brotli==1.2.1 \
  python scripts/performance/font-cmaps.py --directory labs/typography/fonts/v1.530-r1 \
  --expected-subsets 575 --output "$run/font-cmaps.json"
node scripts/performance/summarize.mjs --out="$run"
node scripts/performance/lighthouse.mjs --samples=5 \
  --filter='^production-mobile-shaped-cards$' --out="$run"
python3 scripts/performance/measure-http.py curl --samples 5 > "$run/http.jsonl"
```

跨版本与容量测试需要 Chrome，WebKit 可通过 `pnpm exec playwright-core install webkit` 安装。先运行以下命令启动预览，再在另一终端用同一个 `pwa_run` 路径运行测试。两个引擎轮流操作夹具。

```sh
pwa_run=$(mktemp -d)
node scripts/performance/pwa-fixtures.mjs "$pwa_run"
node scripts/performance/pwa-server.mjs "$pwa_run"
```

```sh
node scripts/performance/pwa-browser.mjs "$pwa_run/results"
node scripts/performance/pwa-browser.mjs "$pwa_run/results" webkit
node scripts/performance/pwa-retention.mjs "$pwa_run" chrome --upgrade
node scripts/performance/pwa-retention.mjs "$pwa_run" webkit --upgrade
```

### 实验室建议预算

| 环节 | 目标 |
| --- | --- |
| 正式移动限速首屏 | 390 × 844，150 ms 延迟、下行 600,000 B/s、上行 200,000 B/s、CPU 4×。五次中位 LCP ≤1.5 s、FCP ≤1.1 s、TTFB ≤500 ms。独立 LCP >2.5 s 时复查瀑布 |
| 稳定性和主线程 | CLS ≤0.05。Lighthouse 限速加载 TBT 中位 ≤100 ms |
| 首页请求与传输 | 首屏 ≤28 请求；冷访 ≤500 KiB，总传输暖刷 ≤25 KiB，已缓存 WOFF2 实传目标 0 B。首页 gzip HTML ≤12 KiB，首屏第一方外链 JS ≤8 KiB |
| 冷访 WOFF2 | 短页 ≤375 KiB、长技术或图文 ≤650 KiB、长随笔 ≤950 KiB。抽查实绘字体和首次／暖访字形 |
| 搜索和灯箱 | 首次查询语义就绪中位 ≤1.2 s 原生、≤2.5 s 限速。Pagefind 初开 ≤110 KiB、两篇语料首次结果增量 ≤5 KiB。灯箱核心与 CSS 增量 ≤25 KiB，首开 ≤400 ms 原生、≤900 ms 限速 |
| 评论和输入 | 访客评论就绪中位 ≤4 s 原生、≤6 s 限速；输入或点击可见延迟目标 ≤100 ms。首屏按需入口依触发时间统计 |
| 固定两篇语料的 dist | 历史建议 ≤460 KiB，Pagefind ≤175 KiB。目前兼容索引双入口已超过这两项，作为已知预算差额跟踪，版本内比较采用相同语料和构建环境。 [验收实值](logs/M6.md) |

同组复测尽量固定浏览器、环境、视口、网络和内容，保留异常样本。首屏或语义就绪中位同时回退超过 15% 与 100 ms 时复查。首页约 30 篇文章，或实际资源传输持续超预算时，复测两种归档视图、字体和首屏图片，再决定是否优化。大陆运营商链路的连接失败和长尾仍待真实用户环境核验。iPhone、Android 和 Windows 的系统级兼容性以最新验收记录为准。 [M6 日志](logs/M6.md)
