# M6.2 · 字体分包首轮实验

本文保留首轮实验结果。复现使用历史提交 `f78ba6a` 的基线和工具。完整分包、覆盖及发布结论见 [M6.2 验收报告](FONT-OPTIMIZATION.md)。

三个候选都使用已发布的霞鹜文楷 Regular v1.530，从现有 WOFF2 提取样本里实际布局的字符。每个候选保留 `font-display: swap`、剩余字符的 `unicode-range` 及原版分包 URL。提取后的单包至少省 30% 才替换相应字符的声明。

- **首页拆包**使用隔离首页的 171 个码位，生成 23 个新增小包。
- **阅读拆包**使用同一首页、技术长文和图文样稿的 555 个码位，生成 25 个新增小包。
- **共享包**合并阅读拆包的 25 个新增小包，得到一个覆盖 445 个码位的 99,592 B WOFF2。其余码位继续按原来的分包下载。

## 冷读结果

同一个本地静态站点，Chrome 移动视口 390 × 844，每页新开浏览器上下文。数字为 Chrome 实际请求的 WOFF2 文件大小之和，括号内为请求数。隔离首页含 8 篇文章，正式首页当前含 2 篇。短文正文、长随笔和 Markdown 长文的正文均留作对照。首页卡片含这些文章的标题与摘要。

| 路由 | 原版 KiB | 首页拆包 KiB | 阅读拆包 KiB | 共享包 KiB | 建议目标 KiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 隔离首页 | 762（23） | 60（24） | 157（24） | 135（4） | ≤375 |
| 有图短文 | 574（19） | 362（29） | 317（24） | 319（10） | ≤375 |
| 无图短文 | 533（18） | 321（28） | 277（23） | 278（9） | ≤375 |
| 技术长文 | 857（25） | 834（41） | 155（25） | 129（3） | ≤650 |
| 图文样稿 | 833（24） | 795（41） | 147（24） | 129（3） | ≤650 |
| 留出长随笔 | 1,327（32） | 1,355（51） | 1,401（50） | 1,380（30） | ≤950 |
| 留出 Markdown 长文 | 1,100（29） | 1,064（47） | 1,128（45） | 1,109（27） | ≤650 |

共享包将隔离首页 WOFF2 体积减少 **82%**，并减少 19 个请求。字体 CSS 的本地 gzip 体积从 73,017 B 增至 73,120 B。抽查的字标和首段均由 `LXGWWenKai-Regular` 实际绘制，Chrome 报告的字形数和页面高度与原版相同。桌面 1440 × 900 的共享包对照也保留了相同的抽样字形数和页面高度。相同输入连续生成两次，候选目录逐文件一致。

按冷读请求的文件名估算，先访问隔离首页再进有图短文，原版增量约 48 KiB，共享包增量约 189 KiB；再进留出长随笔分别约 568 KiB 和 1,251 KiB。这个估算仅扣除首页已经请求的 WOFF2。共享包保留在本地实验，下一轮需重划低频分包，并验证真实缓存复用、慢网换字和 CLS。 [M6.1 基线](BASELINE.md) · [性能预算](PERFORMANCE-BUDGET.md)

## 复现

从仓库根目录运行 `node docs/m4.2/preview.mjs`，在另一个终端运行以下命令。生成的字体和测量 JSON 保存在临时目录。

```sh
font_pilot=$(mktemp -d)
node docs/acceptance/m6/tools/font-pilot.mjs > "$font_pilot/baseline.json"
uv run --no-project --with fonttools==4.68.0 --with brotli==1.2.1 \
  python docs/acceptance/m6/tools/font-pilot.py "$font_pilot/baseline.json" "$font_pilot/candidates"
for variant in home reading shared; do
  node docs/acceptance/m6/tools/font-pilot.mjs --candidate "$font_pilot/candidates/$variant" > "$font_pilot/$variant.json"
done
```

附加 `--desktop` 可用同一组候选测量桌面。浏览器对照通过路由注入候选 CSS 和新增分包。文件字节数不含 HTTP 响应头，分包版本、样本和 Chrome 启动方式保持一致。
