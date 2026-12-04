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

## 复现旧版字体对照

排版实验室默认使用正式字体。需要复跑 M6.2 或 M6.3 旧版对照时，将 Git 快照中的 `v1.530` 恢复到测试工作目录的 `baseline/` 下。这个目录包含 321 个 WOFF2、样式表与 OFL。若浅克隆缺少该提交，先用 `git fetch origin a1ba771a9a04925145d78058df4a374745a83b49` 取回。 [固定快照](https://github.com/nealzhu/day/tree/a1ba771a9a04925145d78058df4a374745a83b49/labs/typography/fonts/v1.530)

```sh
set -o pipefail
font_work=$(mktemp -d)
mkdir "$font_work/baseline"
git archive a1ba771a9a04925145d78058df4a374745a83b49:labs/typography/fonts/v1.530 \
  | tar -xf - -C "$font_work/baseline"
```

- **M6.2 分包。** 如已按上节生成候选，将旧版解包到同一个 `font_work`。运行 `node scripts/performance/font-staging.mjs --work "$font_work" --build --variant baseline`。在另一个终端用 `browser.mjs --site=local --font-cases` 采样。将 `frequency/`、`cooccurrence/` 放在同目录后，`font-results.py "$font_work"` 可汇总三组。旧版码点核对使用 `font-cmaps.py --directory "$font_work/baseline" --expected-subsets 321`。复跑早期分包试验时，`font-pilot.py` 和 `font-pilot.mjs` 均用 `--baseline "$font_work/baseline"` 指定旧版输入。
- **M6.3 交付。** 运行 `node scripts/performance/resource-fixtures.mjs --sizes 2 --work "$font_work"` 构建临时站点，再用 `node scripts/performance/resource-browser.mjs --suite versions --work "$font_work" --port 4742 --out "$font_work/versions.jsonl"` 比较版本。其他仅测正式字体的组可直接运行。 [历史方法](https://github.com/nealzhu/day/blob/a1ba771a9a04925145d78058df4a374745a83b49/docs/acceptance/m6/RESOURCE-DELIVERY.md#复现)
