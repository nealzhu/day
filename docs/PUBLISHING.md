# 文章发布指南

## 创建、预览和校验

1. 先保存本地改动，运行 `git switch main` 和 `git pull --ff-only`，再从最新主线建立文章分支。
2. 新建文章时生成永久 ID，按[内容规范](CONTENT-SPEC.md)建立目录、填写摘要与日期。编辑已有文章时沿用该目录和公开 Slug。
3. 图片先导出为 WebP，用 `shasum -a 256 图片.webp` 计算 SHA-256，再按前 12 位小写十六进制改名并写入 Markdown。正文首图也用作卡片封面。
4. `pnpm dev` 使用生产 CDN 图片及本地字体。含尚未上传的图片时运行 `MEDIA_BASE_URL=/ pnpm dev --force`，Vite 使用本地文章媒体。草稿需在本地预览工作副本临时设为 `published` 才有路由。复核后保存预期发布状态。
5. 运行 `pnpm run verify:media` 和 `pnpm run build`。对于已有正式文章，可用 `pnpm run preview:comments /posts/m2-smoke-test/` 在独立访客预览读取真实 Giscus。这个预览屏蔽评论写入。

## 提交与上线

```sh
git switch -c content/first-note
# 编辑文章和图片后执行
git add "src/content/posts/01K00000000000000000000001/"
git commit -m "content: publish first note"
git push -u origin HEAD
```

把示例 ID 换成实际文章目录名。推送后到 GitHub 打开指向 `main` 的 PR，观察 `PR Check / validate`。维护者核对文章、媒体和 CI 后手动 Merge。到 [Production Deploy](https://github.com/nealzhu/day/actions/workflows/deploy.yml) 核对合并 SHA 的运行结果，再访问[正式站点](https://qians.day)确认详情、图片、分类与搜索。

## 更新、撤稿与跨设备

- 更新文章时沿用 ID 和 Slug。替换图像同时提交新 WebP、更新 Markdown 引用，在同一 PR 移除工作树中不再使用的图像副本时保留历史 R2 对象。回滚页面可能仍引用旧图。
- 撤稿用单独 PR 将状态改为 `draft`，或经维护者确认移除文章目录。部署后确认公开页面和索引。公开 Git 历史中仍保留已有版本。再次发布使用相同 ID 与 Slug。
- 换设备时用 `git fetch origin`，检出对应远端分支，继续编辑前执行 `git pull --ff-only`。面对冲突，先保留各端修改，通过正常 merge 解决 Frontmatter、ID、路径和 Markdown，再重新校验并推送。避免为解冲突覆盖另一端提交。
- 媒体校验失败时检查报错文件、大小写、后缀和真实哈希。Schema 失败时核对字段、日期及 ID／Slug 重复。PR CI 失败在原分支修复。部署失败先看作业中的 R2／CDN 或 Pages 步骤，修复后重跑同一部署或合并修复 PR。 [故障处理](OPERATIONS.md)
