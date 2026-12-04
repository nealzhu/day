# 架构

## 内容与静态构建

[Astro 配置](../astro.config.mjs)使用静态输出。Content Collections 从 `src/content/posts/*/index.md` 读取 Markdown。Schema 与文件校验器负责数据、目录和媒体约束。已发布文章共用 [publishedPosts](../src/lib/posts.ts)，生成首页、分类索引、分类归档、文章、RSS 和 Sitemap。Markdown 构建时改写媒体地址并读取宽高，Rehype 处理图片灯箱、图注和横向滚动表格。 [内容契约](CONTENT-SPEC.md)

| 模块 | 职责 |
| --- | --- |
| [站点布局](../src/layouts/Site.astro)与 [样式](../src/styles/site.css) | 页首、主题、阅读设置初始化、异步字体和页面公共结构 |
| [页面](../src/pages)与 [组件](../src/components) | 归档、文章及读者交互。归档视图和主题保存在本地，归档滚动恢复使用 History state |
| [Pagefind 构建集成](../scripts/search-index.mjs) | 在 Astro build 后索引文章正文。指针指向内容寻址的索引目录，同时保留稳定入口供跨版本兼容 |
| [搜索](../src/components/SiteSearch.astro) | 打开弹窗时加载 Pagefind，输入时请求所需词条；网络或索引不可用时在弹窗内提示 |
| [图片入口](../src/components/ImageGallery.astro)与 [灯箱](../src/lib/image-viewer.ts) | 委托图片交互，触发后加载 PhotoSwipe 核心。图文资源按正文顺序浏览 |
| [评论](../src/components/Comments.astro)与 [Giscus 映射](../src/lib/comments.ts) | 评论区接近视口约 200 px 时加载 iframe，已有讨论通过永久 ID 读取。通过消息同步当前主题，提供等待、重试与离线状态 |

## 交付与字体

`qians.day` 由 Cloudflare Pages 项目 `qians-day` 交付，`site-cdn.qians.day` 由 R2 `website` 桶交付。生产 `dist/` 含站点、搜索、离线壳及公共资源；文章图片及正式字体从 CDN 读取。

PR 运行 [PR Check](../.github/workflows/pr-check.yml)。`main` 推送或手动运行 [Production Deploy](../.github/workflows/deploy.yml) 时，先验证本地内容与字体，再同步 R2、验收 CDN，最后构建并由 Wrangler 发布 Pages。媒体通过分页清单比对和条件 PUT 补缺。字体按清单与 R2 对象状态复用已验收结果；正常发布重新检查两个 CSS 和三个 WOFF2，首次上线、完整性变化或抽验失败触发全量校验。 [部署与回滚](OPERATIONS.md)

当前正文使用霞鹜文楷 Regular `v1.530-r1` 的 575 个 WOFF2 子集。按字频和文章共现分组，使用 `unicode-range` 按需下载。站点以 `media="print"` 异步载入哈希 CSS，载入后切换适用媒体，禁用 JS 时由 `noscript` 提供同一声明。字体使用 `font-display: swap`。Giscus 通过站点自定义主题引入同修订的稳定 CSS。 [字体清单和路径](../scripts/font-assets.mjs)

## PWA

[构建集成](../scripts/pwa.mjs)通过 Workbox injectManifest 发布根作用域的 `/sw.js`。客户端在页面加载完成后注册，更新绕开 HTTP 缓存。新 Worker 等旧受控页面退出后激活，同一时刻可能有不同版本的页面打开。Pages 的哈希资产、独立搜索指针及历史 R2 对象支持跨版本复访。

[Worker](../src/pwa/sw.ts)预缓存离线页、图标及有限的哈希资源。页面走 Network First，网络慢或不可用时回退至已缓存页面，缺页返回原地址的 503 离线提示。404 与 410 清除旧页面副本。哈希 JS/CSS、WebP 和 WOFF2 使用 Cache First，字体声明用 Network First。缓存受条数、TTL、响应体上限、MIME 与 CDN CORS／缓存头约束。CDN 过期删除忽略 Vary 匹配，激活时清理已过期或失去索引的响应。Giscus 与 Pagefind 实时请求由各自功能界面处理降级。 [缓存表、升级与停用](OPERATIONS.md#pwa-更新与停用)
