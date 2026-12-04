# 性能、兼容性与交付工具

在仓库根目录执行，使用 Node.js 24、pnpm 锁定依赖以及 Chrome 稳定版。WebKit 兼容性和 PWA 回归可使用 `pnpm exec playwright-core install webkit` 安装的测试引擎。输出用 `mktemp -d` 建立独立目录，未显式指定时的浏览器测量输出位于被忽略的 `.artifacts/performance/`。 [常用回归命令](../../docs/OPERATIONS.md#回归与性能)

| 工具 | 用途 |
| --- | --- |
| `browser.mjs`、`lighthouse.mjs`、`summarize.mjs` | 冷暖导航、按需功能与字体时序，支持按场景筛选 |
| `font-session.mjs` | 用专用临时 Chrome 配置比较冷访、暖刷、跨文、浏览器重启和断网。传入 JSONL 路径，若环境需要代理可设置 `QIANS_TEST_PROXY` |
| `measure-http.py`、`resource-network.py`、`delivery.mjs` | 只读核对生产请求、CDN、构建大小和部署步骤。公共探针与本机或真实用户的网络需分别记录 |
| `preview.mjs`、`compat-preview.mjs`、`measure-typography.mjs` | 生成隔离排版预览，在 4632 端口验收。先启动预览，再用 `node scripts/performance/compat-preview.mjs "$run"` 运行 Chromium 和 WebKit 检查。视觉矩阵可从 ego-browser 调用 `audit(page, 绝对输出目录)` |
| `pwa-fixtures.mjs`、`pwa-server.mjs`、`pwa-browser.mjs`、`pwa-retention.mjs` | 本地双 Origin 验证离线、回滚、停用、容量和到期清理。按运维手册顺序运行 |
| `font-staging.mjs`、`resource-fixtures.mjs`、`resource-browser.mjs` | 用隔离构建对照字体候选与文章规模，正式部署依赖的路径保持在仓库核心脚本中 |

`browser.mjs` 的交互探针使用 `--suite=interaction`。例如 `--site=production --filter='^desktop/native/search$' --search-query=媒体同步` 执行生产中文搜索，只读访问。测量时优先显式设置 `--out`，避免多次写入同一个日志文件。

## 字体分包与覆盖校验

原版 Web 分包由 [split-fonts.mjs](../../labs/typography/split-fonts.mjs) 生成。当前的字频与文章共现修订使用 `font-optimize.py`。输入是已锁定摘要的上游 Regular TTF。示例仅在临时目录输出，形成候选版本后按运维流程验收。

```sh
font_work=$(mktemp -d)
curl -fL 'https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/LXGWWenKai-Regular.ttf?raw=1' \
  -o "$font_work/upstream.ttf"
uv run --python 3.12 --no-project --with fonttools==4.68.0 --with brotli==1.2.1 --with jieba==0.42.1 \
  python scripts/performance/font-optimize.py "$font_work/upstream.ttf" "$font_work/cooccurrence" \
  --strategy cooccurrence > "$font_work/cooccurrence.json"
uv run --python 3.12 --no-project --with fonttools==4.68.0 --with brotli==1.2.1 \
  python labs/typography/verify-fonts.py "$font_work/upstream.ttf" "$font_work/cooccurrence"
```

`font-outline-audit.py` 比较上游与分包轮廓和度量。`pnpm run verify:media` 则核对正式清单的样式、许可、子集签名和内容哈希。两者分别覆盖生成候选和已选发布版本。 [分包策略及变体](https://github.com/nealzhu/day/blob/a1ba771a9a04925145d78058df4a374745a83b49/docs/acceptance/m6/FONT-OPTIMIZATION.md) · [字体运维](../../docs/OPERATIONS.md#部署和-r2)
