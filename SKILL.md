---
name: bp-html-slides
description: 制作高信息密度、可直接放映、可导出 PDF 的 HTML slides——BP / pitch deck、投委会（IC）上会材料、路演材料、基金募集说明书（PPM）、LP 汇报，以及任何「浏览器放映、PDF 分发」的汇报 deck。只要用户提到 slides、deck、PPT、幻灯片、演示文稿、路演、上会材料、BP、融资材料、募集说明书、pitch、把 PPT 转成网页、导出 PDF、讲稿 / speaker notes、检查溢出或排版、修改已有的 HTML deck，就用这个 skill，即使用户没有说「HTML」。包含：单文件放映外壳（放映 / 总览 / 审阅编辑 / 演讲者窗口 / 打印）、Python 生成器与定稿修订脚本、Playwright 自动检查（溢出 / 压盖 / SVG / 字号 / 留白 / 讲稿泄露 / PDF 页数）与截图拼图、内容与写作规范（论点句标题、证据等级、风险四要素、语体与合规词表）、四轮真实材料的踩坑记录。
---

# BP / IC HTML slides

一个 HTML 文件就是一份 deck：每页一个 `<section class="slide">`（1280×720），讲稿写在页内 `<aside class="notes">`，浏览器打开即放映，按 `S` 弹出演讲者窗口，`@page` 固定 16:9 直接打印成 PDF。
这套做法替代 PPT 的理由：内容可以用脚本生成与核对、数字能溯源、版式问题能被程序查出来、一份文件同时是放映件和 PDF 底稿。

读者是投资决策委员会、投资人或出资人。**页面是决策文件，不是演讲逐字稿，也不是营销页。** 版式门禁全过、内容立不住，一样过不了会。

## 读哪些文件

| 时机 | 读 |
|---|---|
| 动手写页面前 | `references/best-practices.md`：文件结构、外壳按键、组件、密度档位、打印、踩坑 22 条 |
| 写内容、改文字、定标题前 | `references/content-and-writing.md`：结构、论点句标题、证据等级、数字、风险四要素、语体禁忌、讲稿、合规词表 |
| 页数多、要出多个版本、或 PPT 转 HTML | `references/generator-workflow.md`：生成器骨架、类名前缀、BUILD-STAMP、修订脚本、PPT 转制 |
| 交付前 | `references/review-checklist.md`：脚本层 / 截图三遍 / 放映 / PDF / 文件 / 交接 |
| 遇到怪现象 | `references/lessons.md`：42 条「症状 → 根因 → 做法」 |

脚本：`scripts/check-deck.js`（检查 / 截图 / PDF）、`scripts/build_deck.py`（生成器库 + 示例）、`scripts/revise_deck.py`（定稿后修订）。模板：`assets/starter.html`（唯一的外壳来源）。示例：`examples/demo-deck.html`。

## 工作流

### 0. 开工前问清（没问清就按最严的 IC 标准做）

- 材料类型与读者：IC 上会 / BP 路演 / 募集说明书 / LP 汇报；放映还是只发 PDF；页数量级。
- 底稿在哪：报告、事实库、数据表、上一版 PPT。**没有底稿的数字不要编**，材料里没有的信息就是缺口，留给用户。
- 品牌：机构色、字体、页脚措辞、logo（在 A 段 CSS 变量与 `extra_css` 里加；本 skill 不带任何机构标识）。
- 已有 deck 要改：先跑一次 `check-deck.js` 看现状，再动手；别人手改过的文件先 diff。

### 1. 选路径：手写 HTML 还是生成器（二选一，不能两边都改）

| 手写 | 生成器 |
|---|---|
| ≤ 15 页、一次性、一人改 | 页数多、数据多、要出多版本、要反复重排、PPT 转 HTML |
| 复制 `assets/starter.html`，删示例页，写自己的 `<section>` | `from build_deck import Deck, table, points, callout, stat, grid, svg, ...`；一章一个函数 |
| 审阅模式 `E` 可直接在浏览器里改文字并保存 | 改内容只改生成器；输出带 `BUILD-STAMP`，手改过的输出重跑会被拒绝覆盖 |

先跑一次示例，确认环境可用并看看成品长什么样：

```bash
python3 scripts/build_deck.py --demo /tmp/demo.html
node scripts/check-deck.js /tmp/demo.html --pdf /tmp/demo.pdf --shots /tmp/shots
```

### 2. 写页面

每页 = **一句论点标题（只占一行）+ 一张支撑力强的表格或图 + 判断框 + 讲稿**。

- 标题写「内容是什么」的判断句，不写主题词、不写动作引导。只读全部标题应能读出论证链。
- 表格是主要载体；数字写全、标口径（`[审计]` `[管理层]` `[访谈]` `[测算]` …）、标数据时点；估值写投前 / 投后。
- 项目组判断与投资人观点放判断框，与事实不混排；每个观点紧跟论证。
- 风险页每条四要素（事实依据 / 影响路径 / 缓释因素 / 监控指标），不排序不加星；未决问题单独成页。
- 讲稿（封面、分节页也写）：开场句、口径提醒、过渡句、〔若被追问 X，答 Y〕。讲稿是数字同步的第四处。
- 页面上不出现：待补 / 待核实 / TODO / 【】等状态词；「不是…而是」；以公司为叙事主体的「我们」；内部路径与同事名；通用商业英文词（里程碑不写 milestone）。
- 密度：内容多的页给 `.content` 加 `dense`，不够再 `denser`，取能装下的**最轻**档位；不写任何运行时自动缩放。放不下先调结构（栏宽、间距、拆页），最后才缩字；正文字号不低于 13px，投屏 ≥ 13.5px。
- 新样式的类名加自己的前缀，先查模板已占用的类；不用 `text-shadow` / `mix-blend-mode` / `box-shadow`（PDF 出暗块）；装饰性 SVG 加 `data-decor`；允许的小字加 `class="nofloor"`。
- 临时下线的页加 `hidden`，不要删；页码由 CSS 计数器生成，不手写；`data-deck` 全局唯一。

### 3. 检查：每次改完都跑，交付标准 0 失败

```bash
node scripts/check-deck.js deck.html --pdf deck.pdf --shots shots/ --audit
```

在打印媒体下逐页查：溢出 / 出界、文字压盖、压页脚、SVG 文字出图出框与连线穿字、卡片内文字溢出、子容器裁切、讲稿泄露、标题行数、字号下限、底部留白、孤字；导出 PDF 并核对页数 = 可见页数、尺寸 960×540 pt。
退出码 0 才算过；`!` 提示项逐条决定「改」或「接受」，不默默忽略。看不懂某一行时读 `references/review-checklist.md` §1 的对照表。

别的模板改选择器：`--slide section.slide --content .bd --title '.hd h1' --footer .ft`。

### 4. 看截图三遍

先看 `shots/sheet.png` 总览（哪页空、哪页挤、节奏），再逐页：

1. 版式：对齐、间距、表格列宽、图表标签、边框完整、没有类名撞车的怪样式。
2. 密度与层级：字号层级、同类元素一致、没有大块留白、没有「上密下空」、放大看一次改动区域。
3. 内容：只读标题是否成链；数字与底稿、讲稿一致；状态词与语体禁忌为零；来源方式全册一种。

脚本查不出「字小页空」「头重脚轻」「图表标签挤在一起」，这一步不能省。改完再跑第 3 步，直到两步都干净。

### 5. PDF 与交付

- PDF 只用 `check-deck.js --pdf`（Playwright `page.pdf()`），不用浏览器手点，不用 `chrome --print-to-pdf`；很大的 deck 加 `--chunk 8`。
- **字体差异**：Linux 容器用文泉驿，Mac 用苹方 / 宋体，同一页能差一行。容器里的检查结果是草稿，**最终检查与正式 PDF 在目标机器上跑**；向用户汇报时说明这一点。
- 交付三件：源文件 HTML（含生成器与数据）、单文件 HTML（资源内嵌）、带日期的 PDF（`<名称>-定稿-YYYYMMDD.pdf`）。PDF 清元数据。
- 汇报：产出路径、页数、检查结果、仍缺的信息、替用户定下但未确认的做法。提示用户按 `S` 看讲稿、线上会议共享「窗口」而非「屏幕」。

### 6. 定稿之后再改

不回到生成器大改，每轮写一个修订脚本（`scripts/revise_deck.py`）：锁定页数 → 指定页断言式替换（旧文必须恰好出现一次）→ `forbid` 词表 → 写到新的带日期文件。旧文件不覆盖。细节见 `references/generator-workflow.md` §4。

## 环境

| 依赖 | 用途 | 安装 |
|---|---|---|
| Node ≥ 18 + Playwright Chromium | `check-deck.js` | `npm i playwright && npx playwright install chromium`（已有 Chromium 的环境只装 `playwright` 包即可） |
| Python ≥ 3.8（仅标准库） | `build_deck.py` / `revise_deck.py` | 系统自带 |
| poppler（`pdfinfo` / `pdfunite`） | PDF 页数核对、分段合并 | 可选 |
| PyMuPDF | 清 PDF 元数据 | 可选 |

无脚本环境下，外壳退化为纵向排列的网页，内容仍可读。

## 不要做的事

- 不编数字、不虚构来源；没有的信息留空并告诉用户。
- 不把定稿页面留在「待定」状态；不把未核验内容写成已核验。
- 不手改生成器的输出；不在旧版文件上覆盖保存。
- 不写运行时自动缩放、不做点击翻页、不删外壳 CSS 段来「净化」PDF。
- 不把机构 logo、免责全文、客户名等硬编码进本 skill 的模板；它们属于项目，不属于工具。
- 不在 Windows 上导出正式 PDF；不用容器里的结果作为最终结论。

## 常见问题速查

| 现象 | 看 |
|---|---|
| 投屏时下半页消失、PDF 内容被裁 | `lessons.md` #7：`.content` 静默裁切，跑脚本到 0 px |
| PDF 多一页 / 少一页 / 每页缩到 77% / 有暗色方块 | `lessons.md` #21〜#24 |
| 讲稿被观众看见 | `lessons.md` #1：只共享放映窗口；讲稿只在 `aside.notes` |
| 改了 CSS 没反应 | `lessons.md` #8：浏览器缓存 |
| 一块内容套了莫名边框 | `lessons.md` #17：类名撞车，加前缀 |
| 修订脚本报 AssertionError | `lessons.md` #33：旧文写长到唯一 |
| Linux 上溢出、Mac 上正常 | `lessons.md` #19：目标机器复核 |
