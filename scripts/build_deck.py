#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""build_deck.py · 用 Python 生成 deck 的最小骨架：内容写在生成器里，外壳与样式来自 assets/starter.html

作为库用（推荐：一个项目一个 build_<项目>.py，每章一个函数，在 main() 里拼起来）：

    import sys; sys.path.insert(0, "<skill 目录>/scripts")
    from build_deck import Deck, esc, table, points, callout, stat, grid, svg, tx, ln, rc

    d = Deck(title="示例公司 · 投资分析报告 · 2026-12", deck_id="demo-2026-12", footer="示例基金 · 仅供内部使用")
    d.cover("示例公司<br>投资分析报告", "示例基金<br>2026 年 12 月", notes="各位委员好……")
    d.divider("01", "项目概要", notes="过渡串词")
    d.page("标题是一句论点，而且只占一行", "01 · 项目概要", table(...) + callout("项目组判断", "……"),
           notes="这页先讲……\n〔若被追问 X，答 Y〕", density="dense")
    d.write("output/deck.html", extra_css=".my-class{...}", forbid=["待补", "TODO"])

看效果：python3 build_deck.py --demo output/demo.html   →   node check-deck.js output/demo.html

纪律（来自真实上会材料的复盘）：
  · 改内容只改生成器，不手改输出。输出末尾有 BUILD-STAMP，下次 write() 会发现手改并拒绝覆盖
  · 密度按页手选最轻档位（density='' / 'dense' / 'denser'），不写运行时自动缩放
  · 页码不手写（页脚 .pg 由 CSS 计数器填充）；临时下线的页传 hidden=True，不要删
  · 新样式写进 extra_css，类名加自己的前缀，不要和 starter 的类重名
"""
import hashlib, html, pathlib, re, sys

HERE = pathlib.Path(__file__).resolve().parent
STARTER = HERE.parent / "assets" / "starter.html"
STAMP_RE = re.compile(r"\n?<!-- BUILD-STAMP: ([0-9a-f]{40}) -->\n?")


def esc(s):
    """转义文本（引号不转，方便写进属性之外的位置）"""
    return html.escape(str(s), quote=False)


# ---------------------------------------------------------------- 常用组件（对应 starter.html 的 B 段类名）
def points(items):
    """要点列表：每项是字符串，或 (小标题, 正文) 元组；内容按 HTML 原样输出，需要转义的自己 esc()"""
    lis = [f"<li><b>{it[0]}</b>{it[1]}</li>" if isinstance(it, (tuple, list)) else f"<li>{it}</li>" for it in items]
    return '<ul class="points">' + "".join(lis) + "</ul>"


def table(head, rows, num_cols=(), cls="table", foot=None):
    """数据表：num_cols 是数字列的列号（0 起算），这些列右对齐、等宽数字；表内数字写全，不用 k/M 缩写"""
    def cell(tag, i, v):
        return f'<{tag} class="num">{v}</{tag}>' if i in num_cols else f"<{tag}>{v}</{tag}>"
    out = f'<table class="{cls}"><thead><tr>' + "".join(cell("th", i, h) for i, h in enumerate(head)) + "</tr></thead><tbody>"
    out += "".join("<tr>" + "".join(cell("td", i, v) for i, v in enumerate(r)) + "</tr>" for r in rows) + "</tbody>"
    if foot:
        out += "<tfoot><tr>" + "".join(cell("td", i, v) for i, v in enumerate(foot)) + "</tr></tfoot>"
    return out + "</table>"


def callout(label, body, cls="callout"):
    """判断框 / 提示框：label 是「项目组判断」「投资人观点」这类署名，body 是一两句结论"""
    return f'<div class="{cls}"><span class="label">{esc(label)}</span>{body}</div>'


def warn(body):
    return f'<div class="warn">{body}</div>'


def stat(v, k):
    """关键数字卡：v 数字（可含单位），k 说明"""
    return f'<div class="stat"><div class="v">{v}</div><div class="k">{esc(k)}</div></div>'


def grid(*cols, n=None, style=""):
    """n 栏网格（starter 自带 grid-2 / grid-3）"""
    n = n or len(cols)
    st = f' style="{style}"' if style else ""
    return f'<div class="grid-{n}"{st}>' + "".join(f"<div>{c}</div>" for c in cols) + "</div>"


# ---------------------------------------------------------------- 手绘 SVG 图表的小工具
# 折线 / 柱状 / 标注都用这几个函数拼；文字位置自己定，生成后用 check-deck.js 查「出框 / 压盖 / 连线穿字」
def svg(W, H, body, cls="chart"):
    return f'<svg class="{cls}" viewBox="0 0 {W} {H}" width="{W}" height="{H}" style="display:block;max-width:100%;font-family:inherit">{body}</svg>'


def tx(x, y, s, size=13, fill="#1b1b1b", anchor="start", weight=400):
    return f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{weight}">{esc(s)}</text>'


def ln(x1, y1, x2, y2, stroke="#d9d9d9", w=1, dash=""):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{stroke}" stroke-width="{w}"{d}/>'


def rc(x, y, w, h, fill):
    return f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{max(h, 0):.1f}" fill="{fill}"/>'


def bar_chart(labels, values, W=560, H=300, unit="", color="#2f5d8a", fmt=lambda v: f"{v:,.0f}"):
    """最简柱状图：顶部标数值、底部标类别，自动留出标签位置"""
    n = len(values); vmax = max(values) or 1
    x0, y0, y1 = 16, 28, H - 40
    bw = (W - 2 * x0) / n
    body = ln(x0, y1, W - x0, y1, "#9a9a9a", 1)
    for i, (lab, v) in enumerate(zip(labels, values)):
        h = (y1 - y0) * v / vmax
        bx = x0 + i * bw + bw * .18
        body += rc(bx, y1 - h, bw * .64, h, color)
        body += tx(bx + bw * .32, y1 - h - 8, fmt(v) + unit, 13, "#1b1b1b", "middle", 600)
        body += tx(bx + bw * .32, y1 + 22, lab, 13, "#6b6b6b", "middle")
    return svg(W, H, body)


# ---------------------------------------------------------------- Deck
class Deck:
    def __init__(self, title, deck_id, footer="", starter=STARTER):
        self.title, self.deck_id, self.footer = title, deck_id, footer
        self.starter = pathlib.Path(starter)
        self.sections = []

    def _notes(self, notes):
        """讲稿：纯文本按换行分段；已经是 HTML（以 < 开头）就原样放"""
        if not notes:
            return ""
        if not notes.lstrip().startswith("<"):
            notes = "".join(f"<p>{esc(p.strip())}</p>" for p in notes.split("\n") if p.strip())
        return f'\n  <aside class="notes">\n    {notes}\n  </aside>'

    def raw(self, section_html):
        """直接放一段写好的 <section>（例如沿用上一版的原页）"""
        self.sections.append(section_html.strip())

    def cover(self, h1, sub, notes=""):
        self.sections.append(f'<section class="slide cover">\n  <h1>{h1}</h1>\n  <div class="sub">{sub}</div>{self._notes(notes)}\n</section>')

    def divider(self, num, name, notes=""):
        self.sections.append(f'<section class="slide divider">\n  <div class="num">{esc(num)}</div>\n  <div class="name">{esc(name)}</div>{self._notes(notes)}\n</section>')

    def page(self, title, kicker, body, notes="", density="", cls="", hidden=False):
        """一页 = 一句论点标题（只占一行）+ 内容区 + 页脚（页码自动）+ 讲稿。
        density：'' / 'dense' / 'denser'，按页取能装下的最轻档位；hidden=True 临时下线（放映、PDF、页码都跳过）"""
        c = " ".join(x for x in ("content", density) if x)
        sc = " ".join(x for x in ("slide", cls) if x)
        self.sections.append(
            f'<section class="{sc}"{" hidden" if hidden else ""}>\n'
            f'  <div class="slide-header"><h2>{title}</h2><span class="kicker">{esc(kicker)}</span></div>\n'
            f'  <div class="rule"></div>\n  <div class="{c}">\n{body}\n  </div>\n'
            f'  <div class="slide-footer"><span>{esc(self.footer)}</span><span class="pg"></span></div>{self._notes(notes)}\n</section>')

    def render(self, extra_css=""):
        tpl = self.starter.read_text(encoding="utf-8")
        tpl = re.sub(r"<title>.*?</title>", f"<title>{esc(self.title)}</title>", tpl, count=1, flags=re.S)
        tpl = re.sub(r'data-deck="[^"]*"', f'data-deck="{esc(self.deck_id)}"', tpl, count=1)
        if extra_css:
            marker = "/* ---------- C. 外壳"
            if marker not in tpl:
                raise RuntimeError("starter.html 缺少 C 段标记，无法注入 extra_css")
            tpl = tpl.replace(marker, f"/* ---------- B2. 本 deck 专用样式（生成器注入） ---------- */\n{extra_css.strip()}\n\n{marker}", 1)
        m = re.search(r'(<div class="deck">\n)(.*?)(\n</div>\n<!-- =+ 正文到此结束)', tpl, flags=re.S)
        if not m:
            raise RuntimeError("starter.html 缺少 .deck 正文区标记")
        return tpl[:m.start(2)] + "\n\n".join(self.sections) + tpl[m.end(2):]

    def write(self, out, extra_css="", forbid=(), force=False):
        """写文件。forbid：不得出现在页面文字里的词（状态词、泄漏词），出现即报错。
        已存在的输出若没有 BUILD-STAMP 或 STAMP 不符（被手改过），拒绝覆盖，除非 force=True"""
        out = pathlib.Path(out)
        if out.exists() and not force:
            old = out.read_text(encoding="utf-8")
            m = STAMP_RE.search(old)
            if not m:
                raise RuntimeError(f"{out} 不是本生成器的产物（没有 BUILD-STAMP）；确认要覆盖就传 force=True")
            if hashlib.sha1(STAMP_RE.sub("", old).rstrip("\n").encode("utf-8")).hexdigest() != m.group(1):
                raise RuntimeError(f"{out} 在上次生成之后被手改过（BUILD-STAMP 不符）。先把手改合并回生成器，或传 force=True 覆盖")
        for i, sec in enumerate(self.sections, 1):
            text = html.unescape(re.sub(r"<[^>]+>", " ", sec))
            for w in forbid:
                if w in text:
                    raise RuntimeError(f"第 {i} 个 section 出现了不该出现的字样「{w}」")
        body = self.render(extra_css).rstrip("\n")
        stamp = hashlib.sha1(body.encode("utf-8")).hexdigest()
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(body + f"\n<!-- BUILD-STAMP: {stamp} -->\n", encoding="utf-8")
        hidden = sum(1 for s in self.sections if re.match(r"<section\b[^>]*\shidden[\s>]", s))
        print(f"wrote {out}  可见 {len(self.sections) - hidden} 页（另 {hidden} 页隐藏） {out.stat().st_size // 1024} KB")
        return out


# ---------------------------------------------------------------- 示例 deck（python3 build_deck.py --demo out.html）
def demo(out):
    FOOT = "示例基金 · 仅供内部使用"
    d = Deck(title="示例公司 · 投资分析报告 · 2026-12", deck_id="demo-2026-12", footer=FOOT)
    d.cover("示例公司<br>投资分析报告", "示例基金 · 投资决策委员会<br>2026 年 12 月",
            notes="各位委员好，今天汇报示例公司项目。本轮为 A 轮，项目组建议投资 3,000 万元。\n先讲结论，再讲依据，最后讲风险和未决问题。")
    d.divider("01", "项目概要", notes="第一章四页，委员只看这一章也能形成判断。")
    d.page("示例公司是细分赛道收入第二、增速第一的玩家，本轮估值隐含两年三倍收入",
           "01 · 项目概要",
           table(["项目", "内容"], [
               ["公司简介", "示例公司成立于 2023 年，做某类设备的核心模块；创始人出身头部厂商，团队 48 人，研发占 60%，已进入三家头部客户的供应体系。"],
               ["业绩与预期", "2025 年收入 4,200 万元（审计），2026 年 1〜10 月 6,800 万元（管理层）；管理层预测 2027 年 1.8 亿元，项目组调整口径 1.2 亿元。"],
               ["交易概要", "本轮投前估值 6 亿元，融资 1.2 亿元；项目组建议投资 3,000 万元，占投后 4.2%，与两家市场化机构同轮进入。"],
               ["融资概况", "累计融资 5,500 万元；上轮投后 2.4 亿元（2025 年 3 月），本轮较上轮投后 2.5 倍，期间收入增长约 3 倍。"],
               ["团队", "创始人曾任头部厂商该品类研发负责人 9 年；联合创始人负责销售，带来前两家头部客户；核心团队 6 人均来自同一体系。"],
           ]) +
           grid(stat("6.0 亿元", "本轮投前估值"), stat("3,000 万元", "项目组建议投资额"), stat("4.2%", "投后持股比例"), style="margin-top:14px") +
           callout("项目组判断", "这笔投资押的是「客户从测试采购转为批量复购」在 2027 年发生。估值不便宜但在可比区间之内，建议批准，前提是补齐第三家客户的框架协议。") +
           callout("投资人观点", "赛道属于「先有客户再有产能」的硬件品类，看重订单可见度高于技术指标；本项目符合这一框架。"),
           notes="先讲一句话定位，再讲表里四行的口径：审计数与管理层数分开说。\n〔若被追问 2026 年全年收入，答：管理层预计 8,000 万元，审计报告预计明年 3 月出〕")
    rows = [["产品成熟度", "规模化销售", "规模化销售", "已发布未售", "无"],
            ["2025 年收入", "4,200 万", "1.1 亿", "2,600 万", "—"],
            ["2026 年 1〜10 月收入", "6,800 万", "1.4 亿", "3,100 万", "—"],
            ["最新估值（投后）", "7.2 亿", "18 亿", "4.5 亿", "3.0 亿"],
            ["估值 / 2026E 收入", "9.0×", "10.7×", "11.6×", "—"],
            ["核心客户", "3 家头部", "5 家头部", "2 家", "试用中"],
            ["毛利率", "41%", "38%", "33%", "—"],
            ["研发人数 / 占比", "29 / 60%", "80 / 45%", "22 / 55%", "15 / 70%"]]
    d.page("与三家可比公司相比，示例公司收入第二、毛利率第一，估值处于中位",
           "02 · 行业分析",
           table(["维度", "示例公司", "竞对 A", "竞对 B", "竞对 C"], rows, num_cols=(1, 2, 3, 4)) +
           grid(stat("9.0×", "本轮投后估值 / 2026E 收入"), stat("第 2", "赛道收入排位（项目组独立收集）"), stat("41%", "2025 年毛利率，高于可比"), style="margin-top:14px") +
           callout("项目组判断", "行业身位「第二」有两家客户访谈与一家供应商访谈支撑；竞对 A 的收入口径来自公开报道，未独立验证。数据时点 2026 年 11 月。"),
           notes="表格逐行讲，重点是毛利率和估值倍数两行。竞对数据的时点是 2026 年 11 月。", density="dense")
    chart = bar_chart(["2023", "2024", "2025", "2026E", "2027E", "2028E"], [600, 1800, 4200, 8000, 18000, 32000], W=540, H=500)
    d.page("收入三年翻八倍的预测，前提是 2027 年两家客户进入批量采购",
           "04 · 财务分析",
           grid(chart + '<p class="small" style="margin-top:6px">单位：万元。2023〜2025 年为审计数，2026E 起为管理层预测；项目组调整口径见右侧。</p>',
                points([("关键假设：", "2027 年两家头部客户从测试采购（合计 600 台）转为批量采购（合计 4,000 台）。"),
                        ("项目组调整：", "按签约进度把 2027 年收入下调至 1.2 亿元，对应投前估值 5.0× 2027E 收入。"),
                        ("敏感性：", "业绩完成率 60% 且退出倍数 8× PS 时，IRR 约 12%；完成率 100% 且 10× PS 时约 38%。")]) +
                table(["情景", "2027E 收入", "退出估值", "IRR"], [["管理层口径", "1.8 亿", "18 亿", "38%"], ["项目组口径", "1.2 亿", "12 亿", "24%"], ["悲观", "0.7 亿", "5.6 亿", "3%"]], num_cols=(1, 2, 3), cls="table") +
                callout("项目组判断", "预测的分歧点只有一个：批量采购是否在 2027 年发生。两家客户的采购计划访谈见附录。")),
           notes="图只讲一个点：拐点在 2027 年。然后讲我们调低了多少、为什么。", density="dense")
    d.page("核心风险：每条都回答「什么情况下这笔投资会失败」",
           "06 · 风险提示",
           table(["风险", "事实依据", "影响路径", "缓释因素", "监控指标"], [
               ["客户集中", "前两大客户占 2026 年收入 71%。", "任一客户转单，2027 年收入预测下调 40% 以上。", "第三家客户送样已通过；条款上争取业绩对赌安排。", "每季度跟踪前五大客户的订单与回款。"],
               ["器件进口", "关键芯片来自单一海外供应商。", "断供导致交付延迟 6 个月以上，毛利率下降 8〜10 个百分点。", "国产替代方案已完成验证，计划 2027 年完成切换。", "每季核对安全库存与替代方案进度。"],
               ["产能爬坡", "现有产线月产 300 台，2027 年订单需月产 400 台以上。", "交付延迟触发客户罚款条款，并给竞对 A 留出替代窗口。", "新产线 2026 年 12 月投产，融资款中 4,000 万元用于设备。", "月度产量与良率。"],
               ["创始人持股", "本轮后创始人与 ESOP 合计 38%。", "后续两轮稀释后可能失去控制权，影响团队稳定。", "一致行动协议覆盖 52% 表决权；条款争取创始人回购权。", "每轮融资后复核表决权结构与一致行动协议。"],
           ]) +
           grid(stat("季度", "前五客户订单与回款"), stat("月度", "产量与良率"), stat("每轮融资后", "表决权结构与一致行动协议"), style="margin-top:14px") +
           warn("<b>未决问题</b>　① 第三家客户的采购框架尚未签署；② 2026 年审计报告未出；③ 新产线投产时间待现场验证。批准建议以补齐 ① 为前提。") +
           callout("项目组判断", "四条风险里只有第一条会让投资逻辑失效，其余三条影响的是节奏与估值。风险不排序、不加星号，每条给足四要素，委员自己判断权重。"),
           notes="风险页不排序、不加星号。每条讲四要素，最后落到未决问题和前提条件。")
    d.page("这一页被隐藏了：放映、PDF 和页码都会跳过", "附录", "<p>临时下线的页加 hidden，不要删。</p>", hidden=True)
    d.write(out, forbid=["TODO", "待补"])


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "--demo":
        demo(sys.argv[2])
    else:
        print(__doc__)
