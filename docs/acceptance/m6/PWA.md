# M6.4 · 骞言碎语 PWA、Service Worker 与离线阅读

基于 `main/e48e406`。站点继续使用 Astro 静态页面、Cloudflare Pages 及原来的 R2 媒体和字体。字体分包、字体 CSS 的异步加载及系统字体回退沿用 M6.3。生产构建生成根作用域的 `/sw.js` 和 `/manifest.webmanifest`。

## 技术选择

Astro 5.18.2 使用 Vite 6.4.6。集成固定在稳定的 `@vite-pwa/astro@1.2.0`，锁文件内是 `vite-plugin-pwa@1.3.0`，运行时 Workbox 模块为 7.4.1。集成 2.x 改用另一套构建和新版 Workbox 包。当前版本在 Astro 5/Vite 6 完成构建和浏览器验证。TypeScript `injectManifest` 能共用安装期与运行期的哈希缓存，并实现 WebP CORS 检查、HTTP 错误回退和字节上限。 [Astro 集成](https://github.com/vite-pwa/astro) · [injectManifest](https://vite-pwa-org.netlify.app/guide/inject-manifest) · [Workbox 缓存策略](https://developer.chrome.com/docs/workbox/caching-strategies-overview/)

## 读者体验

- 首次在线访问直接渲染原页面。客户端脚本在 `load` 后等空闲时段注册 Service Worker，首次安装只保存离线页、品牌 PNG 及当前站点少量 JS/CSS。
- 首个标签页安装完成后继续阅读当前文档。下一次普通导航进入受控页面，成功访问的公开文章才开始进入离线缓存。访问过的页面仍可能因浏览器回收、到期或容量上限而失去离线副本。
- 断网可继续阅读有副本的文章。离线缺页保留原地址并显示独立 503 页面，恢复网络后可在同一地址重试。Cache Storage 被整体清理而尚有控制器时，worker 自带同一份离线提示。控制器也被清除时，由浏览器报告网络错误。
- 已存图片可直接显示，已有尺寸和替代文字在缺图时保留，图片区域标记为占位。PhotoSwipe 代码随小型核心资源保留，已缓存图片可以放大。未加载的字体子集采用原有系统字体回退。
- 搜索和评论在浏览器报告断网时显示就地提示。网络恢复后，搜索可重新查询，评论沿用可见范围的加载机制。首页视图、历史滚动、正文目录和沉浸阅读依旧由现有界面脚本处理。
- Manifest 的 `id`、`scope`、`start_url` 都是 `/`，名称为「骞言碎语」，`lang` 为 `zh-CN`，应用窗口用 `standalone`。普通、maskable PNG 和 Apple touch icon 沿用现有「言」字书签。Chromium 提供可用的安装事件时，页脚显示「安装应用」，只有点击时打开安装窗。Apple 平台使用系统菜单与标准元数据。

## Cache Storage

Workbox 处理明确匹配的公开 GET。运行期只接收同请求 URL 的 200 响应，核对可读类型、MIME、缓存指令及解码后体积，排除重定向、opaque、Range、Authorization、查询参数和按身份变化的响应。Pagefind、Giscus、评论主题、认证回调和其他服务按网络路径处理。

| 缓存 | 策略 | 条数 × 单条解码上限 | 时限 |
| --- | --- | ---: | ---: |
| `qians-pwa-html-v1` | 首页、归档和正文 Network First，已有副本时 2.5 s 回退，冷读连接 10 s 超时 | 32 × 384 KiB | 30 天 |
| `qians-pwa-assets-v1` | 站内 Vite 哈希 JS/CSS Cache First，安装期共用此缓存 | 72 × 128 KiB | 45 天 |
| `qians-pwa-fonts-v1` | R2 哈希 WOFF2，CORS + immutable 后 Cache First | 192 × 96 KiB | 45 天 |
| `qians-pwa-images-v1` | R2 哈希 WebP，CORS + immutable 后 Cache First | 32 × 640 KiB | 30 天 |
| `qians-pwa-font-css-v1` | 版本目录内的字体 CSS，Network First，2 s 采用已有副本 | 6 × 384 KiB | 45 天 |
| Workbox `qians-pwa-shell-v1` | 带 revision 的离线页及品牌 PNG | 构建期与核心资产合计 ≤192 KiB、哈希依赖 ≤12 项 | 激活时收拢到本版 |

- 运行期条数乘单条大小约 **61.25 MiB**，实占另计缓存元数据和浏览器存储实现。Workbox 按访问顺序逐出，过期清理由访问及写入触发。配额由浏览器管理，超容量或被回收的资源可在下一次在线访问补齐。
- Cloudflare Pages 的 404/410 正常返回，并清除同地址旧 HTML。5xx 或连接失败回退到已存文章或离线提示。慢请求若最终成功，可在后台更新副本。
- R2 的普通图片请求和 WebKit 发出的 WOFF2 请求可以是 `no-cors`。worker 请求无凭据的 CORS 表示，利用正常的内容哈希和 `immutable` 确认缓存资格。旧的 HTTP 记录可能缺 CORS 头，失败时截至一次 `cache: reload` 的 CORS 重试，其后回到浏览器原始请求。云端预览域名可能缺 R2 字体授权，系统字体和原始图片路径仍可用。opaque 不进 Cache Storage，避免为每份图片付出浏览器的额外存储填充。 [Workbox runtime](https://developer.chrome.com/docs/workbox/caching-resources-during-runtime/) · [R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/)
- Install 的哈希核心覆盖此构建为站点模板生成的 CSS、JS 与一个 PhotoSwipe 动态 chunk，构建超出预算会失败。文章 HTML、Pagefind、字体和 WebP 由具体阅读或搜索触发，安装流量独立计入性能报告。Manifest 按 HTTP 重验。

## 发布、更新与回滚

- 保持 `/sw.js` 和作用域 `/`，注册使用 `updateViaCache: 'none'`。普通发布沿用浏览器的 waiting 生命周期，所有旧控制页面退出后再激活。worker 不发刷新指令，理想情况下相同 worker 字节无需重新安装。 [Service Worker 生命周期](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers)
- 哈希资源跨 worker 共享。A 的页面即使在 B 发布以后才第一次打开灯箱，也能从 A 安装时保留的 chunk 加载。B 已安装之后回滚 A 同理。供历史文档使用的运行期资源遵循条数与时间上限，普通 activate 只清理旧离线页和图标 revision。缓存结构更新时先保留前一代，等兼容窗口结束再在后续版本清理。
- 搜索打开时以 `no-store` 请求稳定的 `/pagefind/release.json`，模块、Pagefind entry、WASM 和索引片段处于一个按产物内容计算的目录。若请求报错且指针已变，当前搜索用新目录重试一次。稳定的旧 Pagefind 路径保留，回滚到 M6.3 时新页面脚本也可按 404 回退到旧入口。整个 Pagefind 均由网络和普通 HTTP 缓存提供。
- 生产发布仍走 `Production Deploy`。先看发布的唯一 URL，再在实际站点验证 `/sw.js` MIME、`no-cache, no-store, must-revalidate`、`Service-Worker-Allowed: /`、Manifest MIME 和重验头。检查首装等待、受控复访与 503，再看 R2 响应是否带生产 Origin 的 CORS。 [Pages 响应头](https://developers.cloudflare.com/pages/configuration/headers/)
- 回滚到另一份 **已有 PWA** 的生产产物时，在 Pages 的 Deployments 选择目标生产版本。保留同一 worker URL。回滚后重复多标签页、旧灯箱、线上搜索和断网恢复检查。原生回滚只对生产部署开放，预览分支用重新发布 A 的相同产物做跨版本实测。 [Pages 回滚](https://developers.cloudflare.com/pages/configuration/rollbacks/)
- 回滚到 **PWA 之前** 或主动停用时，先发布带停用脚本的兼容产物。现有工作流手动运行可选 `disable_pwa=true`。本地对照构建可用 `QIANS_PWA_DISABLE=1 pnpm run build`。此产物用同路径 `/sw.js` 提供专用 worker，HTML 停止注册及展示安装入口，worker 主动激活以移除 `qians-pwa-*` 缓存和对应 Workbox 过期索引，再注销自己。其他站点数据保留，打开的文章无需刷新。已安装的系统快捷方式可由用户卸载。保留停用版本直到留存的浏览器有机会更新，普通工作流下一次将恢复 PWA。需要同时撤回内容时，应用 M6.3 内容与停用脚本构建并发布兼容产物，仅回切至一个缺少 `/sw.js` 的部署会留下已经注册的 worker。

[离线、更新与浏览器验收](PWA-TESTS.md) · [容量与性能测量](PWA-PERFORMANCE.md)
