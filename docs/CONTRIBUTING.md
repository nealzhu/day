# 贡献指南

使用 Node.js 24 LTS、pnpm 10.22.0 和锁文件安装依赖。浏览器测试使用本机 Chrome 稳定版，无 Chrome 时可用 `pnpm exec playwright-core install chrome`。日常运行及文章发布见 [README](../README.md) 和[发布指南](PUBLISHING.md)。

## 分支和验收

- 从最新 `main` 建独立分支，以一个 PR 承载同一目的的改动。保持分支可审查，并说明影响范围、验证和剩余风险。
- 单人维护时，作者检查自己的 diff、部署与回滚影响，待 `PR Check / validate` 通过后手动合并。生产发布按合并后的 SHA 独立核对。 [PR 工作流](../.github/workflows/pr-check.yml)
- 工程验证运行 `pnpm run verify:media`、`pnpm run check`、`pnpm test`、`pnpm run build`。涉及阅读体验时以桌面和移动视口复测相关交互；涉及字体、缓存或部署时用隔离配置和现有工具复现。 [运维回归](OPERATIONS.md#回归与性能)
- 内容遵循 [Schema 契约](CONTENT-SPEC.md)。组件复用现有样式 token，维护 Markdown 降级、键盘与触屏操作。脚本的真实生产写入仅走既有发布入口。生产凭据放在 Actions 环境或本地私有配置，提交和 PR 只写变量名称。
- 当前规则改变时更新对应工程规范。里程碑日志只追加日期、决策、结果、条件化指标与可追溯链接。将原始截图、日志和性能数据放入临时目录；仓库保留可复现脚本与必要夹具。

## 工具和夹具

- `tests/` 存放内容、媒体、字体、搜索和浏览器测试。独立的长文、有图、无分类、宽表格及字体语料位于 [tests/fixtures](../tests/fixtures) 与 [排版实验室](../labs/typography)。
- [scripts/performance](../scripts/performance)包含部署只读探针、浏览器与字体测量、样稿服务器和 PWA 夹具。用 `node scripts/performance/preview.mjs` 启动 4632 端口预览，或 `pnpm run lab:typography` 启动排版实验室。样稿只用于测试。 [常用命令](OPERATIONS.md#回归与性能)
- 分包生成与核验命令见 [字体维护](../scripts/performance/README.md#字体分包与覆盖校验)。正式字体先通过 [校验清单](../scripts/font-assets.mjs)，再由工作流同步。
- 检查主干提交前用 `git status --short` 核对生成物。发布构建应排除样稿、截图和本地字体副本。临时凭据和 `.env` 文件留在本机。

## 版权与第三方资产

仓库目前尚未为站点源代码指定统一许可证。作者确认后，可选择 MIT 许可覆盖自有站点代码与工程脚本。若更重视明确的专利授权条款，可选 Apache-2.0。正式许可应明确代码适用范围以及原创文章、图片和第三方素材的权利边界。 [MIT 正文](https://opensource.org/license/mit) · [Apache-2.0 正文](https://www.apache.org/licenses/LICENSE-2.0)

- 原创文章和照片的使用依作者或相应权利人的授权。媒体上传前确认发布与再分发权利。代码许可应明确排除未授权的原创内容。
- 霞鹜文楷使用 SIL Open Font License 1.1。分发子集时保留原版 OFL 和版权声明，沿用 OFL 及上游关于字体名称、Web 子集化和单独销售限制的说明。 [当前修订 OFL](../labs/typography/fonts/v1.530-r1/OFL.txt) · [旧修订 OFL](https://github.com/nealzhu/day/blob/a1ba771a9a04925145d78058df4a374745a83b49/labs/typography/fonts/v1.530/OFL.txt) · [上游 v1.530](https://github.com/lxgw/LxgwWenKai/tree/v1.530)
- GitHub Octicons 沿用仓库内的 MIT 通知。排版实验室两张 CC0 照片来自 scikit-image 0.25.2，咖啡照片作者为 Rachel Michetti，Chelsea 照片作者为 Stefan van der Walt。 [图标许可](../public/licenses/octicons.txt) · [照片来源](https://github.com/scikit-image/scikit-image/blob/v0.25.2/skimage/data/_fetchers.py)
- 直接依赖使用 MIT、Apache-2.0 或二者择一，Giscus 为外部服务。升级或独立再分发时按锁文件及发行包核对具体依赖、传递依赖和保留通知的要求。 [依赖声明](../package.json) · [锁文件](../pnpm-lock.yaml)
