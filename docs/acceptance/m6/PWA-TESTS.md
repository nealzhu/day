# M6.4 · 离线、更新与浏览器验收

验收于 2026-12-03（北京时间）执行。ego-lite 优先验证页面和离线交互。Chrome 158 与 Playwright WebKit 27.2 使用独立浏览器上下文和两个 loopback origin，运行实际 Astro 生产产物。夹具只在测试环境切换 Pages 版本或改变 R2 响应。真实 Cloudflare Pages 分支和生产 R2 另外取证。

| 场景 | 结果 |
| --- | --- |
| 首次安装和控制 | 初始文档无 controller。安装后缓存仅有 6 份哈希 JS/CSS、离线页和 3 张图标。下一次普通导航开始缓存 HTML。 |
| 断网阅读 | Chrome、WebKit 均打开有图、无图及含 18 节正文的技术长文。已加载图能打开灯箱。未加载文末图片保留位置和替代文字。未访问文章返回独立 503，保留原地址。 |
| 离线交互 | 首页卡片和列表在断网时可切换，返回时恢复原滚动位置。沉浸阅读可用，搜索、评论以原界面内提示降级。 |
| 字体和媒体故障 | 分别断开字体 CSS、WOFF2，正文保持可读。WebKit 独立观测到 WOFF2 的 `no-cors` 请求，改用 CORS 表示后验证存储。无 CORS 的图片仍可在线显示，错误 MIME 和非 immutable 表示均未写入。 |
| 慢速和 HTTP 错误 | 有副本的文章回退约 2.55 秒，网络恢复后可读取最新文章。502 回退旧文，404 保持 404，带 Giscus 查询的导航跳过缓存。 |
| 更新 A → B | B 进入 waiting，打开 A 的标签页和新打开 B 的标签页同时工作。A 首次打开灯箱时仍能取得 A 的旧哈希 chunk，页面的 navigation time origin 保持稳定，B 搜索能找到新增文章。 |
| 回滚 B → A | B 页仍能首次打开 B 的灯箱。Pagefind 指针、模块与索引恢复到 A。B 独有文章收到线上 404 后，再离线时返回 503。 |
| 清理和停用 | 浏览器清除 Cache Storage 后先显示内置 503，再联网重新缓存。停用 worker 注销注册并清理本站缓存，独立创建的无关缓存保留。 |
| Chromium 安装 | ego-lite 收到 Chromium 的原生 `beforeinstallprompt`，页脚出现入口。安装能力无错误，另外在一次性 Chrome profile 使用 CDP 执行安装，将临时应用的用户显示模式设为 standalone，验证从 `/` 打开独立窗口且安装入口隐藏，再卸载。 |
| Apple | Playwright WebKit 验证两种归档视图、字体缓存、断网阅读和图片。Safari 系统菜单、iOS 主屏幕安装及跨会话驱逐行为留至 M6.5。 |

## Cloudflare Pages 与 R2

- 当前候选的 worker、Manifest、图标、离线页及 Pagefind 稳定入口有真实 Pages 响应头记录。生产 R2 对站点 Origin 的 WebP、两种字体资源表示返回可读 CORS、正确 MIME 与预期的 immutable。运行期浏览器面对被预览 Origin 拒绝的字体会使用系统回退。 [候选预览](https://b29b9bd3.qians-day.pages.dev) · [响应头记录](metrics/pwa/headers.txt)
- 独立分支别名完成真实部署 A→B，再重新发布原 A 的产物。Chromium 从预览站的 Cache Storage 读到离线正文，缺页返回 503。A→B 与恢复 A 都观察到 worker waiting、旧页面保留和旧灯箱 chunk 可加载。恢复 A 后，Pagefind 不再返回 B 的测试内容。逆向验证从已确认由 B 控制的独立浏览器会话启动。 [预览分支](https://m6-4-pwa-validation.qians-day.pages.dev) · [原始记录](metrics/pwa/cloudflare.jsonl)
- Pages 控制台的原生 Rollback 只适用于生产部署。此次只部署到独立预览分支，原生回滚步骤属于生产发布校验。 [Pages 回滚文档](https://developers.cloudflare.com/pages/configuration/rollbacks/)

## 截图与记录

[Chromium 独立窗口](metrics/pwa/chrome-standalone.png) · [断网文章](metrics/pwa/ego-offline-article.png) · [图片灯箱](metrics/pwa/ego-offline-gallery.png) · [断网搜索](metrics/pwa/ego-offline-search.png) · [离线缺页](metrics/pwa/ego-offline-miss.png)

[Chromium 逐项记录](metrics/pwa/chrome.jsonl.gz) · [WebKit 逐项记录](metrics/pwa/webkit.jsonl.gz) · [安装记录](metrics/pwa/chromium-install.jsonl) · [容量与性能](PWA-PERFORMANCE.md)

## 复现

在仓库根目录执行。临时目录中的基线、候选、A、B 与停用产物可以反复使用，验收服务器仅监听 loopback。

```sh
pnpm install --frozen-lockfile
pnpm run verify:media
pnpm run check
pnpm test
pnpm run build

pwa_run="$(mktemp -d)"
node docs/acceptance/m6/tools/pwa-fixtures.mjs "$pwa_run"
node docs/acceptance/m6/tools/pwa-server.mjs "$pwa_run"
```

服务器运行时，在另一个终端用相同的 `pwa_run` 路径依次运行以下命令。WebKit engine 由已安装的 Playwright 浏览器提供。

```sh
node docs/acceptance/m6/tools/pwa-browser.mjs "$pwa_run/results"
node docs/acceptance/m6/tools/pwa-browser.mjs "$pwa_run/results" webkit
node docs/acceptance/m6/tools/pwa-browser.mjs "$pwa_run/results" perf
node docs/acceptance/m6/tools/pwa-browser.mjs "$pwa_run/results" perf-wire
```
