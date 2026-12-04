# bp-html-slides

把 BP / pitch deck、投委会（IC）上会材料、路演材料、基金募集说明书做成**高信息密度、可直接放映、可导出 PDF 的 HTML slides** 的 Claude skill。
一个 HTML 文件就是一份 deck：浏览器打开即放映，按 `S` 弹出演讲者窗口看讲稿，`Ctrl/⌘+P` 直接打印成 16:9 PDF；配套脚本自动查溢出、压盖、SVG、字号、留白、讲稿泄露与 PDF 页数。

*A Claude skill for building dense, presentable, PDF-ready HTML slide decks for investor materials (BP / pitch decks, investment-committee memos, roadshow decks, fund PPMs). Single-file decks with built-in presenter window, a Playwright-based layout checker / screenshot / PDF exporter, a Python generator with assertion-based revision scripts, and the content and writing rules distilled from real committee materials. Documentation is in Chinese.*

![示例 deck 总览](docs/demo-sheet.png)

## 里面有什么

```
bp-html-slides/
├── SKILL.md                     # Claude 读的工作流：选路径 → 写页面 → 检查 → 看截图 → PDF → 定稿修订
├── assets/
│   ├── starter.html             # 可直接复制改用的 deck：主题变量 / 组件 / 放映外壳 / 打印样式
│   └── vscode/                  # VS Code settings / tasks / snippets
├── scripts/
│   ├── check-deck.js            # 检查 + 每页截图与总览拼图 + PDF 导出与页数核对（Playwright）
│   ├── build_deck.py            # Python 生成器库（含 --demo 示例）
│   └── revise_deck.py           # 定稿后的断言式修订脚本
├── references/
│   ├── best-practices.md        # 工程规范：结构、外壳、组件、密度、打印、22 条踩坑
│   ├── content-and-writing.md   # 内容规范：结构、论点句标题、证据等级、数字、风险四要素、语体、合规
│   ├── generator-workflow.md    # 生成器工作流、修订脚本、PPT 转 HTML
│   ├── review-checklist.md      # 核验与交付清单
│   └── lessons.md               # 42 条「症状 → 根因 → 做法」
├── examples/demo-deck.html      # build_deck.py --demo 的输出
└── evals/                       # 测试用例（claude plugin eval 可直接读）
```

## 安装

任选其一：

```bash
npx skills add costonevc/bp-html-slides
```

```bash
git clone https://github.com/costonevc/bp-html-slides.git .claude/skills/bp-html-slides
```

或者把整个目录复制到 `~/.claude/skills/bp-html-slides/`（全局）或项目的 `.claude/skills/bp-html-slides/`。

脚本依赖：Node ≥ 18 与 Playwright Chromium（`npm i playwright && npx playwright install chromium`）；Python 3（仅标准库）；poppler 可选。

## 快速开始

```bash
python3 scripts/build_deck.py --demo demo.html
```

```bash
node scripts/check-deck.js demo.html --pdf demo.pdf --shots shots/ --audit
```

浏览器打开 `demo.html`：`→ / ←` 翻页，`O` 总览，`E` 审阅编辑，`S` 演讲者窗口（当前页 / 下一页 / 讲稿 / 计时），`?` 帮助。

手写 deck 直接复制 `assets/starter.html`；用 Python 生成见 `references/generator-workflow.md`。

## 检查脚本看什么

| 级别 | 检查 |
|---|---|
| ✗ 失败 | 正文溢出 / 元素出界；文字压盖、压页脚；SVG 文字出图 / 出框 / 连线穿字 / 压盖；卡片内文字溢出；子容器裁切；讲稿在放映画面可见；PDF 页数 ≠ 可见页数 |
| ! 提示 | 标题多行；无讲稿；空页；字号低于下限；底部留白过大；孤字 |

交付标准：失败 0、再逐页看三遍截图。Linux 与 Mac 的中文字体度量不同，最终以目标机器上的结果为准。

## 适用的材料

投委会上会材料（六段式：概要 / 行业 / 公司 / 财务 / 方案 / 风险）、BP 与路演材料、基金募集说明书、LP 汇报。内容纪律（论点句标题、证据等级标签、风险四要素、语体禁忌、合规禁用词）见 `references/content-and-writing.md`。

模板不带任何机构标识与配色；品牌在 `starter.html` 的 A 段 CSS 变量里改，logo 与页脚措辞在项目自己的生成器里加。

## 许可

MIT，见 `LICENSE`。
