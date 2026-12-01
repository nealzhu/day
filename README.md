# 骞言碎语 · qians.day

Astro 静态内容站。首页和分类页默认按年份、日期展示图文卡片。页首阅读设置可切换图文卡片与标题列表、主题和文章大纲。主题默认随系统，大纲默认完整。分类、文章、RSS 和 Sitemap 共用同一份已发布文章查询。

## 本地运行

使用 Node.js 24 和项目锁定的 pnpm 10.22.0。在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

开发服务器默认从生产 CDN 读取图片，字体直接取自仓库。编辑尚未上传的图片时，可用 `MEDIA_BASE_URL=/ pnpm dev --force`。此时开发服务器从文章目录读取图片，浏览器使用与 R2 相同的 `/posts/<articleId>/<filename>` 路径。

### 用真实 Giscus 预览评论

```sh
pnpm run preview:comments /posts/m2-smoke-test/
```

命令使用临时目录构建生产版本，打开独立 Chrome 窗口。窗口中的 `qians.day` 页面和评论主题来自本地构建，真实 Giscus iframe 则按该文章的永久 ID 读取公开讨论。距离视口约 200 px 时评论自动加载，首屏已能看到评论区时也会自动加载。省略路径时从首页开始。修改主题后重新运行命令即可复验。

预览使用独立的访客会话，允许读取真实评论和表情，屏蔽 Giscus 登录和写入请求。普通本地预览继续使用原入口。 [Giscus 来源配置](giscus.json)

## Markdown 文章

每篇文章保存为 `src/content/posts/<articleId>/index.md`。客户端在创建文章时分配一次 ID，后续编辑沿用同一目录与 ID。新客户端可生成 ULID，现有 M2 ID 继续有效。标题、分类与发布日期均可独立编辑。Slug 决定公开地址 `/posts/<slug>/`，发布后应保留。RSS 以文章 ID 标识条目。

```markdown
---
articleId: '01K00000000000000000000001'
title: '一篇新文章'
slug: 'first-note'
description: '这篇文章在列表、订阅和搜索结果中使用的摘要。'
publishedAt: '2026-11-22'
category: engineering
tags: ['Astro']
status: draft
---

在这里写正文。

## 小节标题

文章目录收录二级至六级标题，常用二、三级标题组织正文。
```

- 发布时将 `status` 改为 `published`。省略状态时默认为草稿。两个状态都接受校验，只有已发布文章生成公开页面并进入 RSS 和 Sitemap。
- GitHub 仓库及 PR 公开可读，包括草稿正文和图片。私密草稿请保存在本机。
- 分类键与中文名称维护在 [categories.json](src/lib/categories.json)。[内容 Schema](src/lib/content-model.ts) 供 Astro 与命令行校验共用。运行 `pnpm exec astro sync` 会生成 `.astro/collections/posts.schema.json`，供编辑器读取。
- ID 和 Slug 在草稿及已发布文章中全局唯一。分类与标签可省略。发布日期建议使用带引号的 `YYYY-MM-DD`。

## 媒体

先生成 WebP，再取文件内容 SHA-256 的前 12 位小写十六进制字符，命名为 `assets/<name>-<hash>.webp`。修改图片时生成新文件名。纯文字文章只需 `index.md`。

正文使用 `![说明](./assets/<name>-<hash>.webp)`，也支持 Markdown 引用式图片。封面取 Markdown 语法树中按正文顺序出现的第一张图片。代码示例、普通链接和未使用的引用定义不会成为封面。缺图、非约定路径或错误哈希会导致校验失败。

Remark 在 Astro 收集静态资源前将图片地址改写为 `https://site-cdn.qians.day/posts/<articleId>/<filename>`。正文和卡片共用这个结果。预览其他 CDN 时可在构建前设置 `MEDIA_BASE_URL`。

无图文章使用共享占位图 `media/site/card-placeholder.webp`。所有图文卡片按 5∶3 展示封面，日期、标题和摘要排列在封面下方。独占一段的 Markdown 图片可用可选 title 写图注，例如 `![画面说明](./assets/<name>-<hash>.webp "摄影署名")`。

## 字体托管与构建

站点使用霞鹜文楷 Regular v1.530。当前分包修订 `v1.530-r1` 有 575 个 WOFF2，合计 11,970,376 字节。版本化的 `faces.css` 使用相对 URL、每包的 `unicode-range` 和 `font-display: swap`。原版 `v1.530/` 的 321 个 WOFF2 仍供排版实验室和回滚使用。校验器锁定样式表和 OFL 许可的 SHA-256，逐一检查分包文件签名、内容哈希和引用完整性。 [字体清单校验](scripts/font-assets.mjs) · [M6.2 实验与回滚](docs/acceptance/m6/FONT-OPTIMIZATION.md)

| 场景 | 命令 | 浏览器的字体来源 |
| --- | --- | --- |
| 本地开发 | `pnpm dev` | Vite 提供仓库内的实验室字体 |
| 本地静态预览、PR 浏览器测试、Pages 分支预览 | `pnpm run build:preview` | 将启用的字体修订复制到预览产物的 `fonts/lxgw-wenkai/v1.530-r1/`。运行 `pnpm preview` 会重新生成并启动这种预览 |
| 正式 Pages | `pnpm run build` | 正文和评论使用 CDN 上同一修订的字体 CSS，生产 `dist/` 只保存站点文件 |
| 排版实验室 | `pnpm run lab:typography` | 本机 4601 端口提供页面、4602 端口提供字体，可独立复现跨域加载 |

两种静态构建都生成 `dist/`。部署时从对应命令的全新产物上传。哈希 WOFF2 的媒体类型为 `font/woff2`，缓存为 `public, max-age=31536000, immutable`。版本化 CSS 为 `text/css`，CSS 和 OFL 均设置 `public, no-cache` 以便重新校验。

## 检查与发布

```sh
pnpm run verify:media
pnpm run check
pnpm test
pnpm run build
pnpm run preview
```

浏览器回归测试使用本机 Google Chrome 稳定版。无 Chrome 的开发机可先执行 `pnpm exec playwright-core install chrome`。测试在临时目录构造文章、构建站点并打开移动端尺寸的浏览器，结束后自动清理。

PR 的 `validate` 使用 Node.js 24 LTS 和只读仓库权限执行媒体校验、类型检查、测试与生产构建。浏览器测试使用独立预览字体，上传和 CDN 校验由生产作业执行。

正式发布在 `main` 的 `production` 环境按以下顺序执行。[部署工作流](.github/workflows/deploy.yml)

1. `verify:media` 校验文章、图片和全部字体，确认目标桶为 `website`。
2. `sync:media --verify-fonts` 按前缀分页列出 R2 对象，仅以条件写入补齐缺失资源。每个字体版本的样式表最后上传，重跑复用已成功上传的对象。
3. 首次验收、字体清单或策略变化、R2 字体对象缺失或变化、冒烟失败时，从公网 CDN 对正式站点与 Giscus 两个 Origin 分别 GET 全部 577 个字体对象，比对 SHA-256、MIME、缓存策略和 CORS。两组全量通过且 R2 字体清单在校验期间保持一致后才写入验收标记。全量校验失败会阻止发布，重跑时再次校验。
4. 验收标记匹配且 R2 字体对象完整时，按站点 Origin 校验样式表、公共汉字包、拉丁字母与标点包及一个低频包。阶段日志记录分页请求、CDN GET 尝试次数和耗时。
5. 前序步骤全部成功后，Astro 构建生产站点，Wrangler 发布到 `qians-day` 的 `main`。

在 GitHub Actions 手动运行 **Production Deploy** 时，可勾选 `full_cdn_font_check` 强制全量验收。单独运行 `pnpm run verify:cdn-fonts` 可对生产 CDN 执行全量检查。变更 CDN 校验规则或抽样规则时，更新 `scripts/verify-font-delivery.mjs` 中的 `fontVerificationPolicy`。

生产配置沿用仓库变量 `R2_BUCKET=website` 及 Actions secrets `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`。R2 凭据需能列出对象、条件创建缺失对象，以及在全量重验前删除对应清单的旧验收标记。标记位于字体版本目录的 `_cdn-acceptance/` 下。

**Cloudflare 跨域配置。** R2 的 `website` 桶为正文和 Giscus 允许 `https://qians.day` 与 `https://giscus.app`。Pages 分支预览自带字体。修改 CORS 后，如果同一对象的原始 URL 缺少授权头，而带新查询参数的请求在缓存未命中时返回正确的头，可按版本目录前缀刷新 CDN 缓存。用 `pnpm run verify:cdn-fonts` 与 `pnpm run verify:cdn-fonts --comments` 对原始 URL 分别复核两个 Origin。项目目前没有配置 CSP。若由边缘规则另行下发 CSP，有效的 `style-src`（或 `style-src-elem`）和 `font-src` 均需允许 `https://site-cdn.qians.day`。 [Cloudflare R2 CORS 文档](https://developers.cloudflare.com/r2/buckets/cors/) · [按前缀清除缓存](https://developers.cloudflare.com/cache/how-to/purge-cache/purge_by_prefix/)

## M4.1 阅读排版实验

运行 `pnpm run lab:typography`，打开 [本地随笔样稿](http://127.0.0.1:4601/essay/)。[排版规范与浏览器验收报告](docs/m4.1/README.md) 包含三类样稿、字体来源、Design Tokens、网络数据和原始截图。

## M4.2 整站视觉系统

[视觉验收记录](docs/m4.2/README.md) 包含正式首页、长文与图文样稿的真实浏览器截图、主题和断点说明。运行 `node docs/m4.2/preview.mjs` 可阅读带样稿的本地静态预览。
