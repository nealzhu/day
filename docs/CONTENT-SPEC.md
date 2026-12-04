# 内容与发布契约

独立 Markdown 编辑器通过仓库内的文件、内容 Schema、校验命令及 GitHub PR 写入内容。客户端可独立编辑和预览，最终校验由本仓库维护。对接仅需要以下输入输出契约。

## 文件与永久 ID

每篇文章占一个 `src/content/posts/<articleId>/` 目录。正文为 `index.md`，可选图片目录为 `assets/`。创建文章时，作者工具生成一次 ID，新客户端建议用 ULID。目录名与 Frontmatter 的 `articleId` 必须一致。合法格式是 `^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$`，兼容已有 ID。编辑、变更分类及重新发布都保留原 ID。RSS 用该 ID 标识条目，Giscus 的严格映射为 `article-<articleId>`。改 ID 会丢失原关联。 [内容加载](../src/content.config.ts) · [评论映射](../src/lib/comments.ts)

## Frontmatter

| 字段 | 要求 |
| --- | --- |
| `articleId` | 必填，格式如上。仓库内跨草稿、已发布文章唯一 |
| `title`、`description` | 必填字符串，修剪空白后至少一字符。摘要用于归档、订阅及搜索 |
| `slug` | 必填，匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$`。跨状态唯一，公开地址为 `/posts/<slug>/`。发布后应保持稳定，当前构建无旧地址自动跳转 |
| `publishedAt` | 必填，建议用带引号的 ISO 日历日 `'YYYY-MM-DD'`。Schema 也会将合法 Date 归一到 UTC 日历日。归档按日期倒序，同日期按 ID 升序 |
| `category` | 可省略。使用 [categories.json](../src/lib/categories.json) 中的键，例如 `engineering`。省略时文章仍进入首页、详情、搜索、订阅和 Sitemap |
| `tags` | 可省略，默认 `[]`。每项为修剪后非空字符串，Schema 当前无数量、预设词表或去重约束 |
| `status` | 可省略，默认 `draft`，只有 `published` 生成公共页面并进入索引和订阅。生产 R2 同步只上传已发布文章媒体 |

Schema 拒绝额外字段。草稿也参加文件和媒体校验。公开仓库、分支、PR 及 Git 历史中的草稿和图片仍可读取，私密草稿及媒体保存在本地。

## 图片与封面

- 将图片转为可解码的 WebP，以字节 SHA-256 的前 12 位小写十六进制作为文件名尾缀，形如 `assets/river-<hash>.webp`。更新字节就换新文件名。资产目录中的文件都参加后缀和哈希检查。
- 正文用 `![说明](./assets/<name>-<hash>.webp)` 或 Markdown 引用式图片。文件名是单一路径段，避开 `..`、反斜杠、`?`、`#` 和 `%`。图片引用必须存在。发布地址为 `https://site-cdn.qians.day/posts/<articleId>/<URL 编码后的文件名>`。
- 构建读取图片固有宽高用于保留布局，第一张 Markdown 图片派生封面及其宽高。普通链接、代码样例和未使用的引用定义不会派生封面。无图文章在图文归档使用共享 5∶3 占位图。独占一段的图片可用可选的 Markdown title 提供图注。
- 当前文章图片没有固定像素或统一字节上限。PWA 只缓存响应体不超过 640 KiB 的合规 CDN WebP。需要离线展示时按此限制导出；更大的图片仍可在线显示。 [媒体校验](../scripts/article-files.mjs) · [构建转换](../scripts/remark-cdn-media.mjs)

## 可用接口与发布

- [articleSchema](../src/lib/content-model.ts)由 Astro 和 Node 校验器共用。在仓库根目录运行 `pnpm exec astro sync` 生成 `.astro/collections/posts.schema.json`，可供表单提示与静态约束检查。分类枚举以仓库 JSON 为准。
- 完整的目录、唯一性及媒体校验运行 `pnpm run verify:media`，非零退出表示当前变更不可发布。Node 24 工具也可调用 [verifyArticles(root)](../scripts/article-files.mjs)，传入绝对 posts 目录，成功返回包含 `data`、`directory`、`assets` 的数组，失败抛出诊断。构建再验证媒体元数据和渲染。独立应用可通过 Git 检出及命令调用这些现有接口。
- 从最新 `main` 创建分支，提交 Markdown 和对应媒体，推送后创建指向 `main` 的 PR。CI 通过后由维护者手动合并，然后由 Production Deploy 同步与发布。校验失败修正同一分支，部署失败按发布指南定位并重试。 [发布步骤](PUBLISHING.md)

## 示例

**最小合法文章**，文件在 `src/content/posts/01K00000000000000000000001/index.md`，默认草稿。

```markdown
---
articleId: '01K00000000000000000000001'
title: '一则随笔'
slug: 'first-note'
description: '清晨的一则随笔。'
publishedAt: '2026-12-04'
---

今天沿河走了一段。
```

**已发布的无分类文章**，文件在 `src/content/posts/01K00000000000000000000002/index.md`。

```markdown
---
articleId: '01K00000000000000000000002'
title: '无分类随笔'
slug: 'uncategorized-note'
description: '一条无需归入主题的记录。'
publishedAt: '2026-12-04'
status: published
tags: ['随笔']
---

## 回家途中

雨停了。
```

**图文文章**，文件在 `src/content/posts/01K00000000000000000000003/index.md`。此例使用 [现有 WebP](../src/content/posts/01K00000000000000000000000/assets/test-27e984fd8dc5.webp) 的真实哈希，复现时将相同字节放在该文章的 `assets/test-27e984fd8dc5.webp`。

```markdown
---
articleId: '01K00000000000000000000003'
title: '一次发布演练'
slug: 'publish-practice'
description: '图文文章的发布示例。'
publishedAt: '2026-12-04'
category: engineering
status: published
---

## 媒体

![部署链路示意图](./assets/test-27e984fd8dc5.webp "部署链路")
```
