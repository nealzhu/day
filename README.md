# 骞言碎语

[骞言碎语](https://qians.day)是一个以中文阅读为中心的个人博客，用来记录生活与思考。纸墨配色、霞鹜文楷与疏朗的正文版式沿用在首页、分类和文章中。

首页默认展示图文卡片，可切换标题列表及明暗主题。文章支持目录、沉浸阅读、段落分享、图片浏览和 Giscus 评论。站点提供 Pagefind 中文全文搜索、RSS 和已访问文章的 PWA 离线阅读。

站点由 Astro 将 Markdown 构建为静态页面，Cloudflare Pages 发布站点，R2 单独交付版本化字体及图片。GitHub Actions 校验 PR，合并到 `main` 后自动同步媒体并发布。

## 开发与发布

使用 Node.js 24 LTS 和 pnpm 10.22.0，在仓库根目录运行。

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm run preview
```

`pnpm run preview` 会先构建自带预览字体的静态站点。正式构建使用 `pnpm run build`。文章放在 `src/content/posts/<articleId>/index.md`。校验内容和媒体后创建 PR，待检查通过再手动合并。日常步骤见[发布指南](docs/PUBLISHING.md)。

## 工程文档

| 文档 | 内容 |
| --- | --- |
| [架构](docs/ARCHITECTURE.md) | 构建、部署、交互模块与缓存边界 |
| [设计系统](docs/DESIGN-SYSTEM.md) | 品牌、字体、排版、主题和交互 |
| [内容规范](docs/CONTENT-SPEC.md) | Markdown、媒体和独立编辑器对接契约 |
| [发布指南](docs/PUBLISHING.md) | 本地预览、PR、日常运营 |
| [运维手册](docs/OPERATIONS.md) | CDN、回滚、PWA、测量与预算 |
| [贡献指南](docs/CONTRIBUTING.md) | 分支、测试、配置和许可 |
| [研发日志](docs/logs/M1-M3.md) | [M4](docs/logs/M4.md) · [M5](docs/logs/M5.md) · [M6 与最终验收](docs/logs/M6.md) |
| [变更记录](CHANGELOG.md) | 版本变更与 v1.0.0 Release Notes 草案 |

仓库公开可读，站点源代码的开源许可证待作者确认。原创文章和图片由其各自权利人保留权利，转载及再分发请事先取得许可。霞鹜文楷及其他第三方资产沿用各自许可，见[版权与第三方资产](docs/CONTRIBUTING.md#版权与第三方资产)。
